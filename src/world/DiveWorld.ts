import { coastalSurface } from '../render/CoastalSurface';
import type { Visibility } from '../render/Visibility';
import * as THREE from 'three';
import {combine} from '../render/DetailGeometry';
import {diveNodes,seabedHeight,validDiveId,hasWreckRoom,wreckWall,type DiveNode} from './DiveLayout';
// The rare chest is inside the hull. Project its enclosing box onto
// the opening between the walls, leaving clearance at both entrances.
export function throughWreckPortal(eye:THREE.Vector3,wreck:{x:number;y:number;z:number}){
 const x=Math.abs(eye.x-wreck.x),y=eye.y-wreck.y,z=eye.z-wreck.z;
 if(x<=2.52 && y>=-.1 && y<=2.85)return true;
 if(Math.abs(z)<3.75)return false;
 const plane=z>0?3.75:-3.75;
 // Largest interpolation fraction towards any corner gives the smallest
 // lateral displacement from the portal and the widest possible opening.
 const t=(plane-z)/((z>0?2.4:1.6)-z);
 const minX=x*(1-t)-.5*t;
 return minX<=2.32 && y*(1-t)+.65*t<=2.65 && y*(1-t)+1.26*t>=.08;
}

interface Tile{room?:DiveNode;root:THREE.Group;floor:THREE.Mesh;nodes:DiveNode[];meshes:Map<string,THREE.Mesh>;}
export function seabedGeometry(seed:number,tx:number,tz:number,segments:number){
 const g=new THREE.PlaneGeometry(64,64,segments,segments).rotateX(-Math.PI/2).translate(32,0,32),p=g.getAttribute('position');
 for(let i=0;i<p.count;i++)p.setY(i,seabedHeight(tx*64+p.getX(i),tz*64+p.getZ(i),seed));
 p.needsUpdate=true;g.computeVertexNormals();g.computeBoundingSphere();return g;
}
export class DiveWorld{
 readonly group=new THREE.Group();
 private wet=false;
 private tiles=new Map<string,Tile>();private used=new Set<string>();
 private readonly floorMat=new THREE.MeshStandardMaterial({color:0x897f66,roughness:1});
 private readonly algae=combine(Array.from({length:5},(_,i)=>new THREE.BoxGeometry(.085,.65+i*.11,.045).rotateZ((i-2)*.17).rotateY(i*1.9).translate((i-2)*.11,.34+i*.04,0)));
 private readonly rock=new THREE.DodecahedronGeometry(.32,0);
 private readonly wreck=combine([new THREE.BoxGeometry(1.8,.16,1.2).translate(0,.08,0),...[-.8,.8].map(x=>new THREE.BoxGeometry(.13,.8,1.2).translate(x,.4,0)),...[-.51,.51].map(z=>new THREE.BoxGeometry(1.6,.6,.13).translate(0,.3,z))]);
 private readonly coral=combine([new THREE.CylinderGeometry(.07,.13,.65,5).translate(0,.32,0),...Array.from({length:4},(_,i)=>new THREE.CylinderGeometry(.04,.07,.43,5).rotateZ(.7).rotateY(i*Math.PI/2).translate(Math.cos(i*Math.PI/2)*.15,.42,Math.sin(i*Math.PI/2)*.15))]);
 private readonly mats={alga:new THREE.MeshStandardMaterial({color:0x397f65}),minerio:new THREE.MeshStandardMaterial({color:0x8ea6b3,metalness:.3}),destroco:new THREE.MeshStandardMaterial({color:0x695340})};
 private readonly hull=combine([new THREE.BoxGeometry(4.8,.18,8).translate(0,.18,0),...[-2.3,2.3].map(x=>new THREE.BoxGeometry(.22,2.5,7.6).translate(x,1.3,0)),new THREE.BoxGeometry(4.8,.18,7.6).translate(0,2.6,0),...[-2,0,2].map(z=>new THREE.BoxGeometry(4.9,.16,.24).translate(0,2.75,z))]);
 private readonly rareChest=combine([new THREE.BoxGeometry(.85,.45,.62).translate(0,.23,0),new THREE.BoxGeometry(.9,.12,.67).translate(0,.48,0),new THREE.BoxGeometry(.16,.2,.08).translate(0,.32,.35)]);
 private readonly rareMat=new THREE.MeshStandardMaterial({color:0xc2a45c,metalness:.35,roughness:.6});
 private readonly coralMat=new THREE.MeshStandardMaterial({color:0xcd846e});private readonly dummy=new THREE.Object3D();
 private readonly tide={value:0};
 constructor(private seed:number,private low:boolean,field?:THREE.DataTexture){
  this.group.visible=false;
  if(field)coastalSurface(this.floorMat,field,this.tide);
 }
 get loadedCount(){return this.tiles.size;}
 private archipelago=false;
 reset(seed:number,low:boolean,ids:readonly string[]=[],archipelago=this.archipelago){this.archipelago=archipelago;this.clear();this.seed=seed;this.low=low;this.used.clear();for(const id of ids)if(validDiveId(id))this.used.add(id);}
 serialize(){return [...this.used].sort();}
 setQuality(low:boolean){if(low!==this.low)this.reset(this.seed,low,this.serialize());}
 private remove(t:Tile){this.group.remove(t.root);t.floor.geometry.dispose();for(const o of t.root.children)if(o instanceof THREE.InstancedMesh)o.dispose();t.root.clear();}
 private clear(){for(const t of this.tiles.values())this.remove(t);this.tiles.clear();}
 update(x:number,z:number,wet:boolean,budget=1){
  this.wet=wet;this.group.visible=wet;const cx=Math.floor(x/64),cz=Math.floor(z/64);
  for(const [key,t] of this.tiles){const [tx,tz]=key.split(':').map(Number);if(Math.abs(tx-cx)>1||Math.abs(tz-cz)>1){this.remove(t);this.tiles.delete(key);}}
  if(!wet)return;
  for(const [dx,dz] of [[0,0],[-1,0],[1,0],[0,-1],[0,1],[-1,-1],[1,-1],[-1,1],[1,1]]){
   if(budget<=0)break;const tx=cx+dx,tz=cz+dz,key=tx+':'+tz;if(this.tiles.has(key))continue;
   this.tiles.set(key,this.create(tx,tz));budget--;
  }
 }
 prepareView(view:Visibility,belowSurface:boolean,time=0){
  this.tide.value=(time*.035)%2;
  // Only visibility changes. Nodes, wreck collisions and streaming remain active.
  this.group.visible=this.wet && belowSurface;
  if(!this.group.visible){
   if(this.wet)view.occluded+=this.tiles.size;
   return;
  }
  // Only nearby solid side walls participate. Open ends never write depth.
  for(const {room} of this.tiles.values()){
   if(!room || (room.x-view.eye.x)**2+(room.z-view.eye.z)**2>24**2)continue;
   for(let side=-1;side<=1;side+=2){
    const x=room.x+side*2.3;
    view.depth.wall(x,room.z-3.78,x,room.z+3.78,room.y+.07,room.y+2.53);
   }
  }
  for(const t of this.tiles.values()){
   const base=t.root.position;
   t.root.visible=view.visible(base.x+32,-10,base.z+32,48);
   if(!t.root.visible)continue;
   for(const child of t.root.children){
    if(!(child instanceof THREE.Mesh))continue;
    if(child.geometry===this.rareChest && t.room && !throughWreckPortal(view.eye,t.room)){
     child.visible=false;
     view.portalSkips++;view.occluded++;continue;
    }
    const bounds=child instanceof THREE.InstancedMesh?child:child.geometry;
    if(!bounds.boundingSphere)bounds.computeBoundingSphere();
    const b=bounds.boundingSphere!;
    child.visible=view.visible(base.x+child.position.x+b.center.x,child.position.y+b.center.y,
      base.z+child.position.z+b.center.z,b.radius,false,child.geometry===this.rock||child.geometry===this.algae);
   }
  }
 }
 private create(tx:number,tz:number):Tile{
  const root=new THREE.Group();root.position.set(tx*64,0,tz*64);
  const floor=new THREE.Mesh(seabedGeometry(this.seed,tx,tz,this.low?12:20),this.floorMat);root.add(floor);
  const nodes=diveNodes(this.seed,tx,tz,this.archipelago),meshes=new Map<string,THREE.Mesh>();
  let room:DiveNode|undefined;
  for(const n of nodes){
   if(n.kind==='destroco'&&hasWreckRoom(this.seed,n,this.archipelago)){room=n;const hull=new THREE.Mesh(this.hull,this.mats.destroco);hull.position.set(n.x-root.position.x,n.y,n.z-root.position.z);root.add(hull);}
   if(this.used.has(n.id))continue;
   const m=new THREE.Mesh(n.kind==='alga'?this.algae:n.kind==='minerio'?this.rock:n.kind==='bau_raro'?this.rareChest:this.wreck,n.kind==='bau_raro'?this.rareMat:this.mats[n.kind]);m.position.set(n.x-root.position.x,n.y+(n.kind==='minerio'?.24:0),n.z-root.position.z);root.add(m);meshes.set(n.id,m);}
  const count=this.low?8:18,corals=new THREE.InstancedMesh(this.coral,this.coralMat,count);
  for(let i=0;i<count;i++){const x=4+(i*17.73)%56,z=4+(i*23.27)%56;this.dummy.position.set(x,seabedHeight(root.position.x+x,root.position.z+z,this.seed),z);this.dummy.rotation.set(0,i*2.1,0);this.dummy.scale.setScalar(.6+i%4*.15);this.dummy.updateMatrix();corals.setMatrixAt(i,this.dummy.matrix);}
  corals.instanceMatrix.needsUpdate=true;corals.computeBoundingSphere();root.add(corals);this.group.add(root);return {room,root,floor,nodes,meshes};
 }
 blocksMovement(x:number,z:number,y:number,fromX:number,fromZ:number):boolean{
  for(const {room} of this.tiles.values())if(room&&wreckWall(x,z,y,room)&&!wreckWall(fromX,fromZ,y,room))return true;
  return false;
 }
 nearest(x:number,y:number,z:number):DiveNode|null{let best:DiveNode|null=null,dist=9;for(const t of this.tiles.values())for(const n of t.nodes){if(this.used.has(n.id))continue;const d=(x-n.x)**2+(y-n.y-.4)**2+(z-n.z)**2;if(d<dist){dist=d;best=n;}}return best;}
 collect(id:string):boolean{if(this.used.has(id))return false;for(const t of this.tiles.values())if(t.nodes.some(n=>n.id===id)){this.used.add(id);const m=t.meshes.get(id);if(m)t.root.remove(m);t.meshes.delete(id);return true;}return false;}
 inspectNodeAt(id:string,x:number,y:number,z:number):{ok:boolean;loot:ReadonlyArray<{itemId:string;count:number}>;reason?:string}{
  if(!validDiveId(id)||this.used.has(id))return {ok:false,loot:[],reason:'Recurso submerso já coletado.'};
  const parts=id.split(':');const tx=Number(parts[1]),tz=Number(parts[2]);
  const loaded=this.tiles.get(tx+':'+tz);
  const nodes=loaded?loaded.nodes:diveNodes(this.seed,tx,tz,this.archipelago);
  const node=nodes.find(n=>n.id===id);
  if(!node)return {ok:false,loot:[],reason:'Recurso submerso não encontrado.'};
  if((x-node.x)**2+(y-node.y-.4)**2+(z-node.z)**2>12)return {ok:false,loot:[],reason:'Aproxime-se do recurso submerso.'};
  return {ok:true,loot:node.loot};
 }
 markUsed(id:string):boolean{
  if(this.used.has(id))return false;
  this.used.add(id);
  for(const t of this.tiles.values()){const m=t.meshes.get(id);if(m){t.root.remove(m);t.meshes.delete(id);break;}}
  return true;
 }
 applyNetworkUsed(ids:readonly string[]):void{
  for(const id of ids){if(validDiveId(id)&&!this.used.has(id))this.markUsed(id);}
 }
 dispose(){this.clear();this.floorMat.dispose();this.algae.dispose();this.rock.dispose();this.wreck.dispose();this.coral.dispose();this.coralMat.dispose();this.hull.dispose();this.rareChest.dispose();this.rareMat.dispose();for(const m of Object.values(this.mats))m.dispose();}
}
