import { LIGHTHOUSE_QUESTS } from '../data/quests';
import type { Inventory } from '../player/Inventory';
import type { QuestEngine } from '../quests/QuestEngine';
import { chunkAt, islandBiome, islandForChunk, islandHeight, islandRim, type IslandSpec } from './ChunkLayout';
import { diveNodes, seabedHeight } from './DiveLayout';
import { resourcesForIsland } from './IslandResources';
import { bearing, cardinal } from './Navigation';

type Position = {x:number; y:number; z:number};
export interface LighthouseSite extends Position {
  id:string;
  island:string;
  label:string;
  action:string;
}

export function isLighthouseId(id:unknown):id is string {
  return LIGHTHOUSE_QUESTS.some(q=>q.objectives.some(o=>o.target===id));
}

// Preferir trajetos curtos e variar os biomas sem mudar as ilhas dos saves.
function nextIsland(seed:number, modern:boolean, visited:IslandSpec[]):IslandSpec {
  const last=visited[visited.length-1], {cx,cz}=chunkAt(last.x,last.z);
  let best:IslandSpec|null=null, score=Infinity;
  for(let radius=1;radius<=16;radius++){
    for(let dx=-radius;dx<=radius;dx++)for(let dz=-radius;dz<=radius;dz++){
      if(Math.max(Math.abs(dx),Math.abs(dz))!==radius)continue;
      const i=islandForChunk(seed,cx+dx,cz+dz,modern);
      if(!i||visited.some(v=>v.id===i.id))continue;
      const cost=Math.hypot(i.x-last.x,i.z-last.z)+(visited.some(v=>islandBiome(v)===islandBiome(i))?95:0);
      if(cost<score){best=i;score=cost;}
    }
    if(best&&radius>=3)return best;
  }
  throw new Error('Não foi possível traçar a rota do farol.');
}

function shore(i:IslandSpec,angle:number):Position {
  const nodes=resourcesForIsland(i);
  let best:Position|undefined, clearance=-Infinity;
  for(let k=0;k<24;k++){
    const a=angle+(k%2?1:-1)*Math.ceil(k/2)*.07;
    const r=islandRim(i,a,.68), x=i.x+Math.cos(a)*r, z=i.z+Math.sin(a)*r;
    const gap=Math.min(...nodes.map(n=>Math.hypot(n.x-x,n.z-z)-n.radius));
    if(gap>clearance){clearance=gap;best={x,z,y:islandHeight(i,x,z)!};}
    if(gap>1.7)break;
  }
  return best!;
}

function recorder(seed:number,modern:boolean,i:IslandSpec):Position {
  const debris=diveNodes(seed,0,-1,modern).concat(diveNodes(seed,0,-2,modern));
  for(let k=0;k<20;k++){
    const angle=1.9+k*.04, x=i.x+Math.cos(angle)*33, z=i.z+Math.sin(angle)*33;
    if(debris.every(n=>Math.hypot(n.x-x,n.z-z)>5))return {x,z,y:seabedHeight(x,z,seed)};
  }
  return {x:40,z:-34,y:seabedHeight(40,-34,seed)};
}

export function lighthouseRoute(seed:number,modern:boolean):LighthouseSite[] {
  const islands=[islandForChunk(seed,0,-1,modern)!];
  while(islands.length<4)islands.push(nextIsland(seed,modern,islands));
  const [a,b,c,d]=islands;
  return [
    {...shore(a,2.1),island:a.id,id:'farol_mala',label:'Mala de Iara',action:'Abrir a mala de Iara'},
    {...recorder(seed,modern,a),island:a.id,id:'farol_fita',label:'Fita submersa',action:'Recuperar a fita'},
    {...shore(b,0),island:b.id,id:'farol_antena',label:'Antena',action:'Reparar antena (2 sucatas)'},
    {...shore(c,0),island:c.id,id:'farol_leste',label:'Estação leste',action:'Calibrar estação leste'},
    {...shore(c,Math.PI),island:c.id,id:'farol_oeste',label:'Estação oeste',action:'Calibrar estação oeste'},
    {...shore(d,0),island:d.id,id:'farol_luz',label:'Farol de Iara',action:'Acender farol (3 pedras e 1 madeira)'}
  ];
}

export function currentSite(route:LighthouseSite[],quests:QuestEngine) {
  for(const q of LIGHTHOUSE_QUESTS){
    const state=quests.states.get(q.id);
    if(state?.status!=='ACTIVE')continue;
    const next=q.objectives.find(o=>!state.progress[o.id]);
    return route.find(site=>site.id===next?.target);
  }
}

export function withinReach(site:LighthouseSite,p:Position) {
  return Math.hypot(p.x-site.x,p.z-site.z)<=2.8 && Math.abs(site.y-p.y)<=2 &&
    (site.id!=='farol_fita'||p.y< -2);
}

export function visitSite(site:LighthouseSite|undefined,id:string,p:Position,inventory:Inventory,complete:(id:string)=>void) {
  if(!site||id!==site.id)return {ok:false,reason:'Etapa já concluída ou ainda bloqueada.'};
  if(!withinReach(site,p))return {ok:false,reason:'Aproxime-se do losango dourado.'};
  if(id==='farol_antena'&&!inventory.consumeItems([{itemId:'sucata',count:2}]))
    return {ok:false,reason:'Traga 2 sucatas. Procure em caixotes e destroços.'};
  if(id==='farol_luz'&&!inventory.consumeItems([{itemId:'pedra',count:3},{itemId:'madeira',count:1}]))
    return {ok:false,reason:'Traga 3 pedras e 1 madeira para a base do farol.'};
  complete(id);
  return {ok:true};
}

export function routeHint(site:LighthouseSite,p:Position,precise:boolean) {
  const dir=bearing(site.x-p.x,site.z-p.z), distance=Math.round(Math.hypot(site.x-p.x,site.z-p.z));
  const depth=site.y<0?' · ↓ '+Math.round(-site.y)+' m':'';
  return site.label+' · '+distance+' m '+cardinal(dir)+(precise?' '+Math.round(dir)%360+'°':'')+depth;
}
