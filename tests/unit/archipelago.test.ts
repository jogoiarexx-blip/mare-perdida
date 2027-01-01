import {describe,expect,it} from 'vitest';
import {Vector3} from 'three';
import {EventBus} from '../../src/core/EventBus';
import {QuestEngine} from '../../src/quests/QuestEngine';
import {chunkAt,islandForChunk,islandHeight,type IslandSpec} from '../../src/world/ChunkLayout';
import {grottoWall} from '../../src/world/IslandGeometry';
import {resourcesForIsland,validResourceId} from '../../src/world/IslandResources';
import {ChunkManager} from '../../src/world/ChunkManager';
import {IslandFauna,islandAnimals,validAnimalDelta} from '../../src/ai/IslandFauna';
import {ITEMS} from '../../src/data/items';
import {readExplore} from '../../src/net/ExploreProtocol';
import {paddleStep,radarIsland} from '../../src/world/Navigation';

function sample(seed:number,modern=true){
  const islands:IslandSpec[]=[];
  for(let x=-20;x<=20;x++)for(let z=-20;z<=20;z++){
    const i=islandForChunk(seed,x,z,modern);
    if(i)islands.push(i);
  }
  return islands;
}
const chart=sample(2089);
const peak=chart.find(i=>i.size==='grande')!;

describe('Arquipélago e compatibilidade',()=>{
  it('mantém a ilha da campanha e distancia as costas mesmo nas fronteiras',()=>{
    let min=Infinity;
    for(const seed of [1,2089,499999,999999]){
      const all=sample(seed);
      expect(islandForChunk(seed,0,-1,true)).toEqual(islandForChunk(seed,0,-1));
      for(const [j,a] of all.entries()){
        for(let k=0;k<j;k++){
          const b=all[k];
          min=Math.min(min,Math.hypot(a.x-b.x,a.z-b.z)-a.radius-b.radius);
        }
      }
    }
    expect(min).toBeGreaterThanOrEqual(150);
    expect(min/Math.abs(paddleStep(0,0,1,false,1,1).dz)).toBeGreaterThan(85);
    console.log('2089 | 41×41 setores | anterior',sample(2089,false).length,'novo',chart.length,
      ['pequena','média','grande'].map(size=>chart.filter(i=>i.size===size).length),'mínimo das quatro sementes',min);
  });
  it('gera recursos acessíveis e não desloca o inventário após trocar o LOD',()=>{
    const foods=new Set<string>(),animals=new Set<string>();
    for(const i of chart){
      const resources=resourcesForIsland(i);
      const ok=resources.every(n=>validResourceId(n.id)&&islandHeight(i,n.x,n.z)===n.y&&n.loot.every(l=>!!ITEMS[l.itemId]));
      expect(ok).toBe(true);
      for(const n of resources)for(const loot of n.loot)foods.add(loot.itemId);
      for(const a of islandAnimals(i)){
        animals.add(a.kind);
        expect(validAnimalDelta({...a,claimed:true})).toBe(true);
        if(i.size)expect(a.y).toBeGreaterThan(.45);
      }
    }
    expect(foods.has('coco')&&foods.has('cogumelo')&&foods.has('registro_atlas')).toBe(true);
    expect(animals.size).toBe(3);
    const c=new ChunkManager(2089,false);
    c.reset(2089,false,[],true);c.update(peak.x,peak.z,25);
    const box=c.nearestResource(peak.x,peak.z,peak.height)!;
    expect(box.loot.some(l=>l.itemId==='registro_atlas')).toBe(true);
    expect(c.harvest(box.id)).toBe(true);
    c.update(0,0,25);c.setQuality(true);c.update(peak.x,peak.z,9);
    expect(c.harvest(box.id)).toBe(false);
    expect(c.groundHeight(peak.x,peak.z)).toBe(peak.height);
    expect(grottoWall(peak,peak.x,peak.z+2)).toBe(true);
    for(let x=-4;x<=4;x+=.2)expect(c.blocksMovement(peak.x+x,peak.z,peak.height,peak.x+x-.2,peak.z)).toBe(false);
    expect(radarIsland(2089,peak.x,peak.z,192,true)).toEqual(peak);
    c.dispose();
  });
  it('mantém mapa e deltas v1 no modo antigo',()=>{
    const i=sample(2089,false)[0],{cx,cz}=chunkAt(i.x,i.z);
    expect(islandForChunk(2089,cx,cz,false)).toEqual(i);
    const c=new ChunkManager(2089,true);
    const node=resourcesForIsland(i)[0];
    c.reset(2089,true,[node.id],false);c.update(i.x,i.z,9);
    expect(c.groundHeight(i.x,i.z)).toBe(i.height);
    expect(c.harvest(node.id)).toBe(false);c.dispose();
  });
  it('tartarugas fogem sem atacar e permanecem em terra',()=>{
    const i=chart.find(i=>islandAnimals(i).some(a=>a.kind==='tartaruga'))!;
    const a=islandAnimals(i).find(n=>n.kind==='tartaruga')!,f=new IslandFauna();
    const player=new Vector3(a.x+.3,a.y,a.z);let hit=false;
    for(let n=0;n<50;n++)f.update(.04,i,player,true,(_,name)=>{if(name==='Tartaruga')hit=true;});
    const turtle=f.getNetworkSnapshot().find(v=>v.id===a.id)!;
    expect(hit).toBe(false);expect(Math.hypot(turtle.x-a.x,turtle.z-a.z)).toBeGreaterThan(.05);
    expect(islandHeight(i,turtle.x,turtle.z)).toBeGreaterThan(.4);f.dispose();
  });
  it('transmite versão e seed do host após reconexão, aceita o formato anterior',()=>{
    const packet={v:1,type:'exploreState',seq:1,ack:-1,ok:true,discoveredChunks:[],depletedIsland:[],depletedDive:[],lootedPois:[],markers:[],quests:new QuestEngine(new EventBus()).serialize()};
    expect(readExplore(packet)).toEqual(packet);
    const world={seed:2089,islandVersion:2};
    expect(readExplore({...packet,world})).toMatchObject({world});
  });
});

describe('Diário',()=>{
  it('reconhece peças de rádio consumidas e o chefe repelido antecipadamente',()=>{
    const bus=new EventBus(),q=new QuestEngine(bus);
    q.setStateSnapshotProvider(()=>({repelled:true,inventoryCounts:{madeira:8,plastico:4,gancho:1,lanca:1},foundationCount:9,placedModuleKinds:new Set(['radio','cama','purificador'])}));
    q.syncExistingProgress();bus.emit('waterPurified',{count:3});bus.emit('radioTuned',{frequency:'lia_ch1'});
    expect(q.getActiveMainQuest()?.def.id).toBe('M06');
  });
  it('conclui as 22 missões por eventos, restaurando a cada missão sem repetir prêmios',()=>{
    const bus=new EventBus();let q=new QuestEngine(bus,undefined,true);
    expect(q.getAllQuests()).toHaveLength(22);
    for(const {def} of q.getAllQuests()){
      expect(q.states.get(def.id)?.status,def.id).not.toBe('LOCKED');
      for(const {kind,target,count} of def.objectives){
        switch(kind){
          case 'collect':bus.emit('itemCollected',{itemId:target,count,source:'test'});break;
          case 'craft':for(let j=0;j<count;j++)bus.emit('crafted',{recipeId:target,itemId:target,count:1});break;
          case 'place':bus.emit('structurePlaced',{kind:target,gx:0,gz:1});break;
          case 'landmark':bus.emit('landmarkReached',{landmarkId:target});break;
          case 'bossResolve':bus.emit('bossResolved',{bossId:target,outcome:'repelled'});break;
          case 'purifyWater':bus.emit('waterPurified',{count});break;
          case 'rest':bus.emit('playerRested',{source:'cama'});break;
          case 'foundationCount':q.syncFoundationCount(count);break;
          case 'harvestCrop':bus.emit('cropHarvested',{cropId:target,count});break;
          case 'radioTune':bus.emit('radioTuned',{frequency:target});break;
          case 'catchFish':bus.emit('fishCaught',{count});break;
          case 'inspectBuoy':bus.emit('wreckLooted',{wreckId:target,itemId:'sucata'});break;
        }
      }
      expect(q.states.get(def.id)?.status,def.id).toBe('COMPLETED');
      const save=q.serialize();q.dispose();q=new QuestEngine(bus,undefined,true);
      q.restore(JSON.parse(JSON.stringify(save)));q.reconcileUnlockedQuests();expect(q.serialize()).toEqual(save);
    }
    expect(q.xp).toBe(q.getAllQuests().reduce((sum,q)=>sum+(q.def.rewards.xp??0),0));
  });
});
