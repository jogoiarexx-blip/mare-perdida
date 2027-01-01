import * as THREE from 'three';
import {hunter,pose} from '../render/Wildlife';
import type {WildlifeTarget} from './IslandFauna';
import {seabedHeight} from '../world/DiveLayout';
import type { PredatorSyncView } from '../net/CombatProtocol';
import { shortestAngle } from '../net/PresenceProtocol';
export type PredatorKind='tubarao'|'tubarao_martelo'|'tubarao_abissal'|'moreia'|'agua_viva';
export const PREDATORS={
 tubarao:{name:'Tubarão de recife',hp:60,damage:12,speed:3.2,reach:1.5,color:0x748f9c},
 tubarao_martelo:{name:'Tubarão-martelo',hp:75,damage:15,speed:3.5,reach:1.6,color:0x5e7180},
 tubarao_abissal:{name:'Tubarão abissal',hp:90,damage:18,speed:3.7,reach:1.7,color:0x324152},
 moreia:{name:'Moreia',hp:45,damage:9,speed:2.1,reach:1.3,color:0x7c9b49},
 agua_viva:{name:'Água-viva',hp:25,damage:6,speed:.8,reach:1.15,color:0xab91ca}
} as const;
export const predatorGeometry=(kind:PredatorKind,low=false)=>hunter(kind,low);
function swim(a:Actor,t:number){
 const rate=a.kind==='agua_viva'?3.6:a.kind==='moreia'?5.5:a.state==='chase'?8:4.3;
 pose(a.mesh,Math.sin(t*rate+a.phase)*(a.state==='warn'?.48:1));
}
interface Actor{kind:PredatorKind;mesh:THREE.Mesh;hp:number;home:THREE.Vector3;phase:number;timer:number;state:'patrol'|'chase'|'warn'|'recover'|'dead';}
export class DivePredators{
 readonly group=new THREE.Group();private actors:Actor[]=[];private readonly center=new THREE.Vector3();private active=false;private cooldown=0;private elapsed=0;
 private readonly geo=new Map<PredatorKind,THREE.BufferGeometry[]>();private readonly mats=new Map<PredatorKind,THREE.MeshStandardMaterial>();
 private readonly alert=new THREE.MeshStandardMaterial({vertexColors:true,emissive:0xa63d04});
 constructor(){for(const k of Object.keys(PREDATORS) as PredatorKind[]){this.geo.set(k,[predatorGeometry(k),predatorGeometry(k,true)]);this.mats.set(k,new THREE.MeshStandardMaterial({vertexColors:true,roughness:.64,emissive:k==='tubarao_abissal'?0x07212c:k==='agua_viva'?0x411c44:0}));}}
 reset(){this.group.clear();this.actors=[];this.active=false;this.cooldown=0;this.elapsed=0;}
 get activeCount(){return this.actors.filter(a=>a.mesh.visible).length;}
 update(dt:number,p:THREE.Vector3,wet:boolean,seed:number,low:boolean,onDamage:(n:number,name:string)=>void,ground:(x:number,z:number)=>number|null=()=>null,partner?:WildlifeTarget){
  this.cooldown=Math.max(0,this.cooldown-dt);
  if(!wet){if(this.active)this.reset();return;}
  // Não recriar inimigos ao cruzar e voltar sobre uma linha de setor.
  if(!this.active||Math.hypot(p.x-this.center.x,p.z-this.center.z)>29){
   this.reset();this.active=true;this.center.copy(p);
   const depth=seabedHeight(p.x,p.z,seed);
   const sharkSpecies:PredatorKind=depth<-11?'tubarao_abissal':depth<-8.5?'tubarao_martelo':'tubarao';
   for(const [i,k] of ([sharkSpecies,'moreia','agua_viva'] as const).entries()){
    const a=(seed%360)*Math.PI/180+i*2.1,r=7+i*2,x=p.x+Math.cos(a)*r,z=p.z+Math.sin(a)*r;
    if((ground(x,z)??-20)>-1.5)continue;
    const bed=seabedHeight(x,z,seed);
    const y=k==='moreia'?bed+.65:Math.min(-1.5,Math.max(bed+1,p.y)),home=new THREE.Vector3(x,y,z),mesh=new THREE.Mesh(this.geo.get(k)![0],this.mats.get(k)!);mesh.position.copy(home);this.group.add(mesh);
    this.actors.push({kind:k,mesh,hp:PREDATORS[k].hp,home,phase:i,timer:0,state:'patrol'});
   }
  }
  this.elapsed+=dt;
  for(const a of this.actors){
   const m=a.mesh,d=PREDATORS[a.kind];
   const guest=partner&&m.position.distanceToSquared(partner.position)<m.position.distanceToSquared(p);
   const target=guest&&partner?partner.position:p,dist=m.position.distanceTo(target);
   if(a.state==='dead'){a.timer-=dt;if(a.timer<=0)m.visible=false;continue;}
   m.visible=dist<34;if(!m.visible)continue;
   m.geometry=this.geo.get(a.kind)![low||dist>13?1:0];
   swim(a,this.elapsed);
   if(a.state==='warn'){
    a.timer-=dt;
    if(a.timer<=0){
     if(dist<d.reach+.4)(guest&&partner?partner.damage:onDamage)(d.damage,d.name);
     a.state='recover';a.timer=1.8;m.material=this.mats.get(a.kind)!;
    }
    continue;
   }
   if(a.state==='recover'){
    a.timer-=dt;
    if(a.timer<=0)a.state='patrol';
    else if(a.timer>1&&a.kind.startsWith('tubarao')){
     // Após o bote, o tubarão contorna o mergulhador antes de tentar de novo.
     m.rotation.y+=dt*2.6;
     const x=m.position.x+Math.sin(m.rotation.y)*d.speed*dt;
     const z=m.position.z+Math.cos(m.rotation.y)*d.speed*dt;
     if(Math.max(ground(x,z)??-30,seabedHeight(x,z,seed))<m.position.y-.48)m.position.set(x,m.position.y,z);
    }
    continue;
   }
   if(dist<d.reach){a.state='warn';a.timer=.85;m.material=this.alert;continue;}
   const eel=a.kind==='moreia',jelly=a.kind==='agua_viva';
   const chase=!jelly&&dist<(eel?4.8:11)&&m.position.distanceTo(a.home)<(eel?5:17);
   a.state=chase?'chase':'patrol';
   const angle=this.elapsed*.35+a.phase,r=eel?.84:2;
   const flank=chase&&!eel&&dist>4?Math.min(2.8,(dist-4)*.65):0;
   const tx=chase?target.x+(target.z-m.position.z)*flank/dist:a.home.x+Math.cos(angle)*r;
   const tz=chase?target.z-(target.x-m.position.x)*flank/dist:a.home.z+Math.sin(angle)*r;
   const ty=chase?target.y:jelly?a.home.y+Math.sin(this.elapsed*1.35)*.77:a.home.y+Math.sin(angle)*.4;
   const dx=tx-m.position.x,dy=ty-m.position.y,dz=tz-m.position.z,mag=Math.hypot(dx,dy,dz);
   if(mag<.05)continue;
   const step=Math.min(mag,d.speed*dt*(chase?1:.35)),x=m.position.x+dx/mag*step,z=m.position.z+dz/mag*step,bed=Math.max(seabedHeight(x,z,seed),ground(x,z)??-20)+.4;
   if(bed<-1){
    m.position.set(x,Math.max(bed,Math.min(-.9,m.position.y+dy/mag*step)),z);
    m.rotation.y+=shortestAngle(m.rotation.y,Math.atan2(dx,dz))*Math.min(1,dt*9);
    m.rotation.x=jelly?0:-.5*dy/mag;
    m.rotation.order='YXZ';
   }
  }
 }
 private nearest(p:THREE.Vector3,r:number){let best:Actor|undefined,d=r*r;for(const a of this.actors){const dist=a.mesh.position.distanceToSquared(p);if(a.state!=='dead'&&dist<d){d=dist;best=a;}}return best;}
 warning(p:THREE.Vector3){const a=this.nearest(p,5);return a?PREDATORS[a.kind].name+' · '+a.hp+' HP'+(a.state==='warn'?' — ataque iminente!':''):null;}
 strike(p:THREE.Vector3){const a=this.nearest(p,3.2);if(!a)return null;const name=PREDATORS[a.kind].name;if(this.cooldown>0)return {name,hp:a.hp,hit:false};this.cooldown=.55;a.hp=Math.max(0,a.hp-25);a.mesh.material=this.mats.get(a.kind)!;a.state=a.hp?'recover':'dead';a.timer=a.hp?.5:5;if(!a.hp)a.mesh.rotation.z=Math.PI/2;return {name,hp:a.hp,hit:true};}
 getNetworkSnapshot():PredatorSyncView[]{
  const r=(n:number)=>Math.round(n*100)/100;
  return this.actors.filter(a=>a.mesh.visible).map(a=>({
   kind:a.kind,x:r(a.mesh.position.x),y:r(a.mesh.position.y),z:r(a.mesh.position.z),
   yaw:Math.atan2(Math.sin(a.mesh.rotation.y),Math.cos(a.mesh.rotation.y)),hp:a.hp,state:a.state
  }));
 }
 applyNetworkSnapshot(list:readonly PredatorSyncView[],dt:number,low:boolean):void{
  this.elapsed+=dt;
  while(this.actors.length>list.length){const rem=this.actors.pop()!;this.group.remove(rem.mesh);}
  const blend=1-Math.exp(-Math.min(.1,dt)*14);
  for(let i=0;i<list.length;i++){
   const v=list[i];let a=this.actors[i];
   if(!a||a.kind!==v.kind){
    if(a)this.group.remove(a.mesh);
    const mesh=new THREE.Mesh(this.geo.get(v.kind)![low?1:0],this.mats.get(v.kind)!);
    mesh.position.set(v.x,v.y,v.z);this.group.add(mesh);
    a={kind:v.kind,mesh,hp:v.hp,home:new THREE.Vector3(v.x,v.y,v.z),phase:i,timer:0,state:v.state};
    this.actors[i]=a;
   }
   a.hp=v.hp;a.state=v.state;
   a.mesh.visible=true;
   a.mesh.geometry=this.geo.get(v.kind)![low?1:0];
   a.mesh.rotation.z=v.state==='dead'?Math.PI/2:0;
   if(v.state!=='dead')swim(a,this.elapsed);
   if(Math.hypot(a.mesh.position.x-v.x,a.mesh.position.z-v.z)>12)a.mesh.position.set(v.x,v.y,v.z);
   a.mesh.position.x+=(v.x-a.mesh.position.x)*blend;
   a.mesh.position.y+=(v.y-a.mesh.position.y)*blend;
   a.mesh.position.z+=(v.z-a.mesh.position.z)*blend;
   a.mesh.rotation.y+=shortestAngle(a.mesh.rotation.y,v.yaw)*blend;
   a.mesh.material=v.state==='warn'?this.alert:this.mats.get(v.kind)!;
  }
 }
 dispose(){this.reset();for(const gs of this.geo.values())for(const g of gs)g.dispose();for(const m of this.mats.values())m.dispose();this.alert.dispose();}
}
