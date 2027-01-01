import {it,expect} from 'vitest';
import * as THREE from 'three';
import {SharkBoss} from '../../src/ai/SharkBoss';
import {DivePredators,PREDATORS,predatorGeometry,type PredatorKind} from '../../src/ai/DivePredators';
import {IslandFauna,animalGeometry,islandAnimals} from '../../src/ai/IslandFauna';
import {EventBus} from '../../src/core/EventBus';
import {RaftGrid} from '../../src/raft/Grid';
import {RaftRenderer} from '../../src/raft/RaftRenderer';
import {readCombat} from '../../src/net/CombatProtocol';
import {readExplore} from '../../src/net/ExploreProtocol';
import {executeExploreAction,type ExploreWorldContext} from '../../src/net/ExploreAuthority';
import {Inventory} from '../../src/player/Inventory';
import {islandForChunk} from '../../src/world/ChunkLayout';
import {MarineAmbient,fishGeometry} from '../../src/world/MarineAmbient';
import {findSchools} from '../../src/world/Shoals';

function encounter(){
  const shark=new SharkBoss(new THREE.Scene(),new EventBus());
  const raft=new RaftRenderer(),grid=new RaftGrid(),player=new THREE.Vector3(14,-.3,13);
  let time=0;
  const result={damage:0,warnings:0,step:0};
  const advance=(frames:number,wet=true)=>{
    for(let i=0;i<frames;i++){
      const before=shark.getPosition().clone();
      time+=.05;
      shark.update(.05,grid,raft,player,wet,time,0,n=>result.damage+=n,()=>result.warnings++);
      result.step=Math.max(result.step,before.distanceTo(shark.getPosition()));
    }
  };
  return {shark,player,grid,result,advance};
}

it('sinaliza o bote antes de causar dano e permite esquiva e contra-ataque',()=>{
  for(const choice of ['esquiva','lança','parado']){
    const {shark,player,result,advance}=encounter();
    advance(1);
    expect(shark.targetingSwimmer&&shark.warningRing.visible).toBe(true);
    expect(result.damage).toBe(0);
    if(choice==='esquiva')player.x+=5;
    if(choice==='lança')shark.takeDamage(25);
    advance(45);
    expect(result.damage).toBe(choice==='parado'?18:0);
    expect(result.warnings).toBe(1);
    expect(result.step).toBeLessThan(.51);
    expect(shark.warningRing.visible).toBe(false);
  }
});

it('mantém ataque estrutural e preserva a retirada ao carregar a jangada distante',()=>{
  const {shark,grid,advance}=encounter();
  advance(666,false);
  expect([...grid.foundations.values()].some(c=>c.hp<100)).toBe(true);
  shark.takeDamage(200);advance(120,false);
  const save=shark.serialize();
  expect(save.retreatSeconds).toBeLessThan(70);
  shark.restore(save,{x:1234,z:-402},x=>x>1234?3:null);
  expect(shark.getPosition().x<=1234).toBe(true);
  expect(shark.getPosition().z< -380).toBe(true);
  shark.throwBait(new THREE.Vector3());
  expect(shark.state).toBe('REPELLED');
});

it('transmite ponto e tipo do bote para a segunda tela',()=>{
  const {shark,advance}=encounter();advance(2);
  const packet=readCombat({v:1,type:'combatState',seq:2,ack:-1,ok:true,shark:shark.getNetworkSnapshot(),
    fauna:[],predators:[],hostDowned:false,guestDowned:false,guestHp:100});
  if(packet?.type!=='combatState')throw Error('Estado rejeitado');
  const guest=encounter().shark;
  guest.applyNetworkSnapshot(packet.shark,.05,.1);
  expect(guest.targetingSwimmer&&guest.warningRing.visible).toBe(true);
  expect(guest.warningRing.position.distanceTo(shark.warningRing.position)).toBeLessThan(.01);
});

it('mantém cores e animação no LOD leve, com orçamentos por espécie',()=>{
  const check=(g:THREE.BufferGeometry,max:number)=>{
    const n=g.getAttribute('position').count;
    expect(n/3).toBeLessThan(max);
    expect(g.getAttribute('color').count).toBe(n);
    expect(g.morphAttributes.position![0].count).toBe(n);
    expect(Number.isFinite(g.boundingSphere?.radius)).toBe(true);
    g.dispose();
  };
  for(const kind of Object.keys(PREDATORS) as PredatorKind[]){
    const full=predatorGeometry(kind),low=predatorGeometry(kind,true);
    expect(low.getAttribute('position').count).toBeLessThan(full.getAttribute('position').count);
    check(full,350);check(low,350);
  }
  for(const kind of ['tartaruga','javali','caranguejo'] as const)check(animalGeometry(kind),600);
  for(let i=0;i<3;i++)check(fishGeometry(i),120);
});

it('mantém os cardumes no mundo e respeita limites na água, na costa e na superfície',()=>{
  const scene=new THREE.Scene(),ambient=new MarineAmbient(scene,false);
  const first=findSchools(42,1,3,7,()=>null)[0];
  const second=findSchools(42,1.2,3,7,()=>null).find(s=>s.x===first.x);
  expect(second?.z).toBe(first.z);
  const count=()=>scene.children.slice(0,3).reduce((n,m)=>n+(m.visible?(m as THREE.InstancedMesh).count:0),0);
  ambient.update(1,3,-3,7,0,false);
  expect(count()).toBe(30);
  ambient.update(1,3,-3,7,0,true);
  expect(count()).toBe(12);
  ambient.update(1,3,-3,7,0,false,undefined,true,42,()=>3);
  expect(count()).toBe(0);
  ambient.update(1,3,4,7,0,false);
  expect(count()).toBe(0);
  ambient.dispose();expect(scene.children.length).toBe(0);
});

it('permite pesca dupla no P2P e preserva a vara sem espaço de coleta',()=>{
  const spot=findSchools(2089,0,0,3,()=>null)[0];
  const position={x:spot.x,y:.4,z:spot.z};
  let caught=0;
  const world={chunks:{groundHeight:()=>null},fishing:{seed:2089,time:3,
    lastCast:{guest:-Infinity,host:-Infinity},caught:(_owner:string,n:number)=>caught+=n}} as unknown as ExploreWorldContext;
  const wire=readExplore({v:1,type:'exploreRequest',actionId:'exp_4',seq:4,command:{kind:'fish',count:999}});
  if(wire?.type!=='exploreRequest')throw Error('Pedido rejeitado');
  const cast=(inventory:Inventory,owner:'host'|'guest')=>executeExploreAction(world,{inventory,position,owner},wire.command);
  const bag=new Inventory(3),full=new Inventory(1);
  expect(cast(bag,'guest').ok).toBe(false);
  full.addItem('vara_pesca',1,5);bag.addItem('vara_pesca',1,5);
  expect(cast(full,'host').ok).toBe(false);
  expect(full.slots[0]?.durability).toBe(5);
  expect(cast(bag,'guest').ok).toBe(true);
  expect(cast(bag,'guest').ok).toBe(false);
  expect(bag.slots[0]?.durability).toBe(4);
  expect(caught).toBe(2);expect(bag.getItemCount('peixe_cru')).toBe(2);
});

it('direciona ataques ao convidado e não recria predadores nas fronteiras',()=>{
  const d=new DivePredators(),p=new THREE.Vector3(.01,-3,0);
  let guestHits=0;
  const guest={position:new THREE.Vector3(),damage:()=>guestHits++};
  d.update(.05,p,true,7,false,()=>{});
  const shark=d.getNetworkSnapshot()[0];
  guest.position.set(shark.x,shark.y,shark.z);
  p.x=-.01;
  for(let i=0;i<20;i++)d.update(.05,p,true,7,false,()=>{},()=>null,guest);
  expect(guestHits).toBe(1);
  expect(d.getNetworkSnapshot()[0].state).toBe('recover');
  d.dispose();
});

it('o convidado atrai os animais e a bolsa recolhida desaparece nas duas telas',()=>{
  const spec=islandForChunk(7,0,-1)!,a=islandAnimals(spec)[0];
  const f=new IslandFauna(),p=new THREE.Vector3(a.x,a.y,a.z),host=new THREE.Vector3(spec.x,5,spec.z);
  let hits=0;
  for(let i=0;i<18;i++)f.update(.05,spec,host,true,()=>{},()=>false,{position:p,damage:()=>hits++});
  expect(hits).toBe(1);
  f.strike(p);f.update(.6,spec,p,false,()=>{});f.strike(p);f.update(5,spec,p,false,()=>{});
  const id=f.nearestLoot(p)!.id;
  expect(f.claim(id)).toBe(true);
  expect(f.getNetworkSnapshot().some(v=>v.id===id)).toBe(false);
  f.dispose();
});
