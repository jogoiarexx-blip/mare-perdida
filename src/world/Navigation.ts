import {chunkAt,chunkKey,CHUNK_SIZE,islandForChunk,islandRim,islandBiome} from './ChunkLayout';
export const cardinal=(degrees:number)=>['N','NE','L','SE','S','SO','O','NO'][Math.round(((degrees%360+360)%360)/45)%8];
export function bearing(dx:number,dz:number):number{return (Math.atan2(dx,-dz)*180/Math.PI+360)%360;}
export function headingDegrees(heading:number):number{return (-heading*180/Math.PI%360+360)%360;}
export function helmStep(heading:number,turn:number,throttle:number,sail:boolean,anchored:boolean,dt:number,massMultiplier:number){
  if(anchored)return {heading,dx:0,dz:0};
  const next=heading-Math.max(-1,Math.min(1,turn))*.65*dt;
  const t=Math.max(-1,Math.min(1,throttle));
  const speed=(t<0?.55:sail?2.1:.85)*t*massMultiplier;
  return {heading:next,dx:-Math.sin(next)*speed*dt,dz:-Math.cos(next)*speed*dt};
}
/** Remo portátil: navegação manual independente de vela ou leme. */
export function paddleStep(heading:number,turn:number,throttle:number,anchored:boolean,dt:number,massMultiplier:number){
  if(anchored)return {heading,dx:0,dz:0};
  const next=heading-Math.max(-1,Math.min(1,turn))*.85*dt;
  const t=Math.max(-1,Math.min(1,throttle)),speed=(t<0?1.05:1.75)*t*massMultiplier;
  return {heading:next,dx:-Math.sin(next)*speed*dt,dz:-Math.cos(next)*speed*dt};
}
export function deckDistance(x:number,z:number,cells:Iterable<{gx:number;gz:number}>):number{
  let best=Infinity;
  for(const c of cells){const dx=Math.max(0,Math.abs(x-c.gx)-.5),dz=Math.max(0,Math.abs(z-c.gz)-.5);best=Math.min(best,dx*dx+dz*dz);}
  return Math.sqrt(best);
}
export const MOTOR_CAPACITY=180;
export const FUEL_SECONDS=60;
export function motorStep(heading:number,turn:number,throttle:number,anchored:boolean,dt:number,massMultiplier:number,fuel:number){
 if(anchored||fuel<=0)return {heading,dx:0,dz:0,used:0};
 const t=Math.max(-1,Math.min(1,throttle)),r=Math.max(-1,Math.min(1,turn)),load=Math.max(Math.abs(t),Math.abs(r)*.35);
 const time=load>0?Math.min(dt,fuel/load):dt;
 const next=heading-r*.7*time,speed=(t<0?1.8:4.2)*t*massMultiplier;
 return {heading:next,dx:-Math.sin(next)*speed*time,dz:-Math.cos(next)*speed*time,used:load*time};
}
export function radarIsland(seed:number,x:number,z:number,range=192,archipelago=false){
 const {cx,cz}=chunkAt(x,z),r=Math.ceil(range/CHUNK_SIZE);let nearest:ReturnType<typeof islandForChunk>=null,best=range;
 for(let dz=-r;dz<=r;dz++)for(let dx=-r;dx<=r;dx++){
  const i=islandForChunk(seed,cx+dx,cz+dz,archipelago);if(!i)continue;
  const dist=Math.max(0,Math.hypot(i.x-x,i.z-z)-i.radius);if(dist<best){nearest=i;best=dist;}
 }return nearest;
}
export function validDiscoveredChunk(id:unknown):id is string{return typeof id==='string'&&/^-?\d{1,9}:-?\d{1,9}$/.test(id);}
export class Discovery {
  private readonly seen=new Set<string>();
  reset(ids:readonly string[]=[]){this.seen.clear();for(const id of ids)if(validDiscoveredChunk(id))this.seen.add(id);}
  visit(x:number,z:number){const {cx,cz}=chunkAt(x,z);this.seen.add(chunkKey(cx,cz));}
  serialize(){return [...this.seen].sort();}
  has(cx:number,cz:number){return this.seen.has(chunkKey(cx,cz));}
  get count(){return this.seen.size;}
}
/** Mapa norte para cima; só desenha ilhas dos setores visitados. */
export function minimapSvg(
  seed:number,
  discovery:Discovery,
  x:number,
  z:number,
  raftX:number,
  raftZ:number,
  yaw:number,
  radar=false,
  partner?:{x:number;z:number}|null,
  markers:ReadonlyArray<{owner:'host'|'guest';x:number;z:number}>=[],archipelago=false,
  site?:{x:number;z:number}
):string{
  const {cx,cz}=chunkAt(x,z),size=40;
  const originX=(cx-1)*CHUNK_SIZE,originZ=(cz-1)*CHUNK_SIZE;
  const px=(wx:number)=>(wx-originX)/CHUNK_SIZE*size;
  const py=(wz:number)=>(wz-originZ)/CHUNK_SIZE*size;
  let content='';
  for(let j=0;j<3;j++)for(let i=0;i<3;i++){
    const sx=cx+i-1,sz=cz+j-1,seen=discovery.has(sx,sz);
    content+='<rect x="'+(i*size)+'" y="'+(j*size)+'" width="40" height="40" fill="'+(seen?'#174e67':'#0a2536')+'" stroke="#42647b" stroke-width=".5"/>';
    const island=seen||radar?islandForChunk(seed,sx,sz,archipelago):null;
    if(island){
      const points=[];for(let k=0;k<16;k++){const a=k*Math.PI/8,r=islandRim(island,a,.86);points.push(px(island.x+Math.cos(a)*r).toFixed(1)+','+py(island.z+Math.sin(a)*r).toFixed(1));}
      const fill={tropical:'#92b97a',rochoso:'#969b95',verde:'#57986a',arenoso:'#dfc58b'}[islandBiome(island)];
      content+='<polygon points="'+points.join(' ')+'" fill="'+fill+'" stroke="#e0cd90" stroke-width="1"/>';
      if(island.size==='grande')content+='<path d="M-4 3 0 -4 4 3Z" fill="#364c53" stroke="#ffe5a5" stroke-width=".8" transform="translate('+px(island.x).toFixed(1)+' '+py(island.z).toFixed(1)+')"/>';
    }
  }
  const rx=px(raftX),rz=py(raftZ);
  if(rx>=0&&rx<=120&&rz>=0&&rz<=120)content+='<rect x="'+(rx-2).toFixed(1)+'" y="'+(rz-2).toFixed(1)+'" width="4" height="4" fill="#d8a15c"/>';
  for(const mk of markers){
    const mx=px(mk.x),my=py(mk.z);
    if(mx>=0&&mx<=120&&my>=0&&my<=120){
      const col=mk.owner==='host'?'#ffd166':'#7ef29a';
      content+='<circle cx="'+mx.toFixed(1)+'" cy="'+my.toFixed(1)+'" r="2.6" fill="none" stroke="'+col+'" stroke-width="1.2"/>';
    }
  }
  if(partner){
    const ppx=px(partner.x),ppy=py(partner.z);
    if(ppx>=0&&ppx<=120&&ppy>=0&&ppy<=120)content+='<circle cx="'+ppx.toFixed(1)+'" cy="'+ppy.toFixed(1)+'" r="2.8" fill="#61e8ff" stroke="#102534" stroke-width=".7"/>';
  }
  if(site){
    // Interseção do raio jogador → destino com a borda interna do minimapa.
    const x0=px(x),z0=py(z),dx=px(site.x)-x0,dz=py(site.z)-z0;
    const t=Math.min(1,dx?(dx>0?114-x0:6-x0)/dx:1,dz?(dz>0?114-z0:6-z0)/dz:1);
    content+='<path d="M0 -5 4 0 0 5 -4 0Z" fill="#ffdb68" stroke="#472e17" stroke-width="1.2" transform="translate('+(x0+t*dx).toFixed(1)+' '+(z0+t*dz).toFixed(1)+')"><title>Rota do Farol</title></path>';
  }
  content+='<path d="M0 -5 3 4 0 2 -3 4Z" fill="#f2faff" stroke="#122d3b" stroke-width=".6" transform="translate('+px(x).toFixed(1)+' '+py(z).toFixed(1)+') rotate('+headingDegrees(yaw).toFixed(0)+')"/>';
  return '<svg viewBox="0 0 120 120" role="img" aria-label="Minimapa dos setores explorados">'+content+'<text x="112" y="10" fill="#fff" font-size="8" text-anchor="middle">N</text></svg><small>'+discovery.count+' setores descobertos</small>';
}
