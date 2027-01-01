import {describe,it,expect} from 'vitest';
import {Scene} from 'three';
import {EventBus} from '../../src/core/EventBus';
import {QuestEngine} from '../../src/quests/QuestEngine';
import {Inventory} from '../../src/player/Inventory';
import {currentSite,lighthouseRoute,visitSite,withinReach,routeHint} from '../../src/world/LighthouseRoute';
import {LighthouseView} from '../../src/world/LighthouseView';
import {Discovery,minimapSvg} from '../../src/world/Navigation';
import {ExploreQueue} from '../../src/net/ExploreQueue';
import {readExplore,type ExploreRequest,type ExploreState} from '../../src/net/ExploreProtocol';
import {readWorld,type WorldPacket} from '../../src/net/RaftProtocol';
import {PresenceSession} from '../../src/net/PresenceSession';
import type {PeerLink} from '../../src/net/PeerLink';

describe('Rota do Farol',()=>{
  it('usa quatro ilhas distintas e mantém a fita submersa nos dois mapas',()=>{
    for(const modern of [false,true])for(const seed of [1,2089,40701,999999]){
      const route=lighthouseRoute(seed,modern);
      expect(lighthouseRoute(seed,modern)).toEqual(route);
      expect(new Set(route.map(s=>s.island)).size).toBe(4);
      expect(route[3].x).toBeGreaterThan(route[4].x);
      expect(route[1].y).toBeLessThan(-3);
      expect(withinReach(route[1],{...route[1],y:0})).toBe(false);
      expect(route.filter(p=>p.y>0)).toHaveLength(5);
    }
  });

  it('migra saves, recusa saltos e grava a leitura parcial sem repetir prêmios',()=>{
    const route=lighthouseRoute(2089,true),bus=new EventBus(),q=new QuestEngine(bus,undefined,true);
    const old=q.serialize();
    for(const id of Object.keys(old.states))if(id.startsWith('F'))delete old.states[id];
    q.restore(old);q.reconcileUnlockedQuests();
    const inv=new Inventory(20);
    const use=(s:typeof route[number],p=s)=>visitSite(currentSite(route,q),s.id,p,inv,
      landmarkId=>bus.emit('landmarkReached',{landmarkId}));
    expect(use(route[2]).ok).toBe(false);
    for(const [i,site] of route.entries()){
      expect(currentSite(route,q)).toEqual(site);
      expect(use(site,{...site,x:site.x+50}).ok).toBe(false);
      if(i===2){
        inv.addItem('sucata',1);expect(use(site).ok).toBe(false);
        expect(inv.getItemCount('sucata')).toBe(1);inv.addItem('sucata',1);
      }
      if(i===5){
        inv.addItem('pedra',3);expect(use(site).ok).toBe(false);
        expect(inv.getItemCount('pedra')).toBe(3);inv.addItem('madeira',1);
      }
      expect(use(site).ok).toBe(true);
      expect(use(site).ok).toBe(false);
      const state=q.serialize();
      q.restore(JSON.parse(JSON.stringify(state)));q.reconcileUnlockedQuests();
      expect(q.serialize()).toEqual(state);
    }
    expect(currentSite(route,q)).toBeUndefined();
    expect(q.xp).toBe(375);
    expect(q.credits).toBe(145);
    expect(q.unlocks.size).toBe(5);
    expect(inv.getItemCount('sucata')+inv.getItemCount('pedra')+inv.getItemCount('madeira')).toBe(0);
  });

  it('mostra a direção, o marcador e a torre restaurada',()=>{
    const route=lighthouseRoute(2089,true),view=new LighthouseView();
    for(const site of route){
      view.update(site,false,site.x,site.z,0);
      expect(view.group.visible).toBe(true);
      expect(routeHint(site,route[0],true)).toContain('°');
    }
    const last=route[5];
    view.update(last,true,last.x,last.z,1);
    expect(view.group.children.filter(o=>o.visible)).toHaveLength(2);
    view.update(last,true,last.x+120,last.z,1);
    expect(view.group.visible).toBe(false);
    expect(minimapSvg(2089,new Discovery(),0,0,0,0,0,false,null,[],true,last)).toContain('Rota do Farol');
  });
});

function state():ExploreState{
  return {type:'exploreState',v:1,seq:1,ack:-1,ok:true,quests:new QuestEngine(new EventBus()).serialize(),
    discoveredChunks:[],depletedIsland:[],depletedDive:[],lootedPois:[],markers:[]};
}

describe('Exploração da dupla',()=>{
  it('só aceita interações conhecidas',()=>{
    const request={type:'exploreRequest',v:1,seq:1,actionId:'exp_1'};
    for(const command of [{kind:'lighthouse',siteId:'farol_luz'},{kind:'station',station:'radio'},{kind:'station',station:'motor'},{kind:'green',point:'green_stock'}])
      expect(readExplore({...request,command})).toEqual({...request,command});
    for(const command of [{kind:'lighthouse',siteId:'M01'},{kind:'station',station:'leme'},{kind:'green',point:'green_anchor'}])
      expect(readExplore({...request,command})).toBeNull();
  });
  it('reenvia sem duplicar e ignora confirmações atrasadas',()=>{
    let seq=0;
    const sent:ExploreRequest[]=[],queue=new ExploreQueue(()=>++seq,p=>{sent.push(p);return true;});
    const command={kind:'lighthouse',siteId:'farol_mala'} as const;
    queue.enqueue(command,0);queue.enqueue(command,0);queue.enqueue({kind:'setMarker',x:1,z:2},1);
    expect(sent).toHaveLength(1);expect(queue.size).toBe(2);
    queue.poll(1200,null);
    expect(sent[0].actionId).toBe(sent[1].actionId);
    const ack={...state(),actionId:sent[0].actionId,ack:sent[0].seq};
    queue.poll(1250,{...ack,ack:900,actionId:'old'});
    expect(queue.size).toBe(2);
    queue.poll(1300,ack);queue.poll(1350,ack);
    expect(queue.size).toBe(1);
    expect(sent[2].command.kind).toBe('setMarker');
    expect(queue.poll(1400,{...ack,actionId:sent[2].actionId,ok:false,reason:'Distante'})).toBe('Distante');
    expect(queue.poll(1500,ack)).toBeUndefined();
  });
  it('avisa ao esgotar tentativas e libera o próximo pedido',()=>{
    let seq=0;
    const q=new ExploreQueue(()=>++seq,()=>false);
    for(let i=0;i<8;i++)expect(q.enqueue({kind:'setMarker',x:i,z:0},0)).toBe(true);
    expect(q.enqueue({kind:'setMarker',x:10,z:0},0)).toBe(false);
    for(let i=1;i<=3;i++)q.poll(i*1200,null);
    expect(q.poll(4800,null)).toContain('Sem confirmação');
    expect(q.size).toBe(7);
  });
  it('sincroniza a primeira medição e confirma erros sem esperar o próximo envio periódico',()=>{
    const sent:ExploreState[]=[];
    const link={role:'host',presenceReady:true,onWorld(){},onPose(){},close(){},
      sendWorld(p:ExploreState){sent.push(p);return true;}} as unknown as PeerLink;
    const peer=new PresenceSession(link,new Scene()),quests=state().quests;
    quests.states.F04.status='ACTIVE';
    const send=(dt:number)=>peer.broadcastExplore(dt,[],[],[],[],[],structuredClone(quests));
    send(1);send(.3);
    expect(sent).toHaveLength(1);
    quests.states.F04.progress.east=1;
    send(.3);
    expect(sent).toHaveLength(2);
    peer.acknowledgeExplore(43,false,'Falta sucata','exp_4');
    send(.01);
    expect(sent[2]).toMatchObject({ack:43,ok:false,reason:'Falta sucata',actionId:'exp_4'});
    peer.close();
  });
});

it('liga as duas sessões pelo protocolo real e entrega dois pedidos com uma recusa única',()=>{
  const receive=new Map<string,(packet:WorldPacket)=>void>();
  function link(role:'host'|'guest'){
    return {
      role,presenceReady:true,onPose(){},close(){},
      onWorld(fn:(packet:WorldPacket)=>void){receive.set(role,fn);},
      sendWorld(packet:WorldPacket){
        const wire=readWorld(JSON.stringify(packet));
        if(!wire)return false;
        receive.get(role==='host'?'guest':'host')!(wire);
        return true;
      }
    } as unknown as PeerLink;
  }
  const host=new PresenceSession(link('host'),new Scene());
  const guest=new PresenceSession(link('guest'),new Scene());
  const bus=new EventBus(),q=new QuestEngine(bus,undefined,true);
  const broadcast=()=>host.broadcastExplore(.02,[],[],[],[],[],q.serialize(),{seed:42,islandVersion:2});
  guest.requestExplore({kind:'lighthouse',siteId:'farol_mala'});
  guest.requestExplore({kind:'station',station:'motor'});
  const [first]=host.takeExploreRequests();
  expect(first.command).toEqual({kind:'lighthouse',siteId:'farol_mala'});
  bus.emit('landmarkReached',{landmarkId:'farol_mala'});
  host.acknowledgeExplore(first.seq,true,undefined,first.actionId);
  broadcast();
  const reply=guest.takeExploreState()!;
  expect(reply.quests.states.F02.status).toBe('ACTIVE');
  expect(reply.quests.unlocks).toContain('nado_de_corrente');
  expect(reply.world).toEqual({seed:42,islandVersion:2});
  const [second]=host.takeExploreRequests();
  expect(second.command).toEqual({kind:'station',station:'motor'});
  host.acknowledgeExplore(second.seq,false,'Tanque quase cheio.',second.actionId);
  broadcast();guest.takeExploreState();
  expect(guest.takeExploreNotice()).toBe('Tanque quase cheio.');
  host.broadcastExplore(4,[],[],[],[],[],q.serialize());
  guest.takeExploreState();
  expect(guest.takeExploreNotice()).toBeUndefined();
  host.close();guest.close();
});
