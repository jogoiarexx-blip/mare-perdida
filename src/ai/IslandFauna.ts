import * as THREE from 'three';
import {SeededRng} from '../core/SeededRng';
import {resourcesForIsland} from '../world/IslandResources';
import {islandBiome,islandHeight,type IslandSpec} from '../world/ChunkLayout';
import {pose,shoreAnimal} from '../render/Wildlife';
import type { FaunaSyncView } from '../net/CombatProtocol';
import { shortestAngle } from '../net/PresenceProtocol';

export type AnimalKind='caranguejo'|'javali'|'tartaruga';
export type AnimalState='patrulha'|'foge'|'persegue'|'prepara'|'recupera'|'retorna'|'morto';
export interface AnimalDef {id:string;kind:AnimalKind;x:number;y:number;z:number;}
export interface AnimalDelta {id:string;x:number;z:number;claimed:boolean;}
export const ANIMALS={
  tartaruga:{name:'Tartaruga',hp:50,damage:0,speed:1.65,alert:6,reach:0,meat:1},
  caranguejo:{name:'Caranguejo',hp:35,damage:7,speed:1.35,alert:5,reach:1.25,meat:1},
  javali:{name:'Javali',hp:80,damage:16,speed:3.2,alert:10,reach:1.65,meat:3}
} as const;
export function islandAnimals(spec:IslandSpec):AnimalDef[]{
  const rng=new SeededRng(spec.seed+':fauna:v1');
  if(spec.size){
    const biome=islandBiome(spec);
    const count=spec.size==='pequena'?rng.int(0,2):spec.size==='grande'?rng.int(4,6):rng.int(2,4);
    const animals:AnimalDef[]=[],resources=resourcesForIsland(spec);
    const pool:AnimalKind[]=biome==='arenoso'?['tartaruga','caranguejo']:
      biome==='verde'?['javali','javali','caranguejo']:biome==='rochoso'?['caranguejo','javali']:['caranguejo','tartaruga','javali'];
    for(let i=0;i<count;i++){
      const kind=spec.size==='pequena'?rng.pick(['caranguejo','tartaruga'] as const):rng.pick(pool);
      for(let n=0;n<20;n++){
        const a=rng.range(0,Math.PI*2),r=spec.radius*(kind==='javali'?rng.range(.25,.52):rng.range(.54,.73));
        const x=spec.x+Math.cos(a)*r,z=spec.z+Math.sin(a)*r,y=islandHeight(spec,x,z);
        if(y===null||y<.52||r<4.6||resources.some(p=>Math.hypot(p.x-x,p.z-z)<p.radius+.85)||
          animals.some(p=>Math.hypot(p.x-x,p.z-z)<1.5))continue;
        animals.push({id:spec.id+':animal:'+i,kind,x,y,z});break;
      }
    }
    return animals;
  }
  return Array.from({length:3},(_,i)=>{
    const kind:AnimalKind=i===2?'javali':'caranguejo';
    const angle=rng.range(0,Math.PI*2),r=spec.radius*rng.range(kind==='javali'?.22:.55,kind==='javali'?.47:.72);
    const x=spec.x+Math.cos(angle)*r,z=spec.z+Math.sin(angle)*r;
    return {id:spec.id+':animal:'+i,kind,x,z,y:islandHeight(spec,x,z)!};
  });
}
export function validAnimalDelta(v:unknown):v is AnimalDelta{
  if(!v||typeof v!=='object')return false;
  const a=v as Partial<AnimalDelta>;
  return typeof a.id==='string'&&/^island:-?\d{1,9}:-?\d{1,9}:animal:[0-5]$/.test(a.id)&&typeof a.x==='number'&&Number.isFinite(a.x)&&typeof a.z==='number'&&Number.isFinite(a.z)&&typeof a.claimed==='boolean';
}
export const animalGeometry=shoreAnimal;

export interface WildlifeTarget {
  position:THREE.Vector3;
  damage:(amount:number,name:string)=>void;
}
interface Actor {def:AnimalDef;mesh:THREE.Mesh;hp:number;state:AnimalState;timer:number;angle:number;stride:number;bag:THREE.Mesh;}
/** Só uma ilha ativa; a simulação distante é suspensa. Mortes e loot são deltas persistentes. */
export class IslandFauna {
  readonly group=new THREE.Group();
  private readonly dead=new Map<string,AnimalDelta>();
  private readonly actors:Actor[]=[];
  private island:IslandSpec|null=null;
  private readonly turtleGeo=animalGeometry('tartaruga');
  private geometry(kind:AnimalKind){return kind==='tartaruga'?this.turtleGeo:kind==='javali'?this.boarGeo:this.crabGeo;}
  private readonly crabGeo=animalGeometry('caranguejo');
  private readonly boarGeo=animalGeometry('javali');
  private readonly bagGeo=new THREE.BoxGeometry(.35,.24,.35);
  private readonly bagMat=new THREE.MeshStandardMaterial({color:0xd7b06f,roughness:1});
  private readonly normal={tartaruga:new THREE.MeshStandardMaterial({vertexColors:true,roughness:.88}),caranguejo:new THREE.MeshStandardMaterial({vertexColors:true,roughness:.84}),javali:new THREE.MeshStandardMaterial({vertexColors:true,roughness:1})};
  private readonly alertMat=new THREE.MeshStandardMaterial({vertexColors:true,emissive:0xac460b,roughness:.8});
  private attackCooldown=0;
  get activeCount(){return this.actors.filter(a=>a.state!=='morto').length;}
  reset(deltas:readonly AnimalDelta[]=[]){this.clear();this.dead.clear();for(const d of deltas)if(validAnimalDelta(d))this.dead.set(d.id,{...d});this.attackCooldown=0;}
  serialize():AnimalDelta[]{return [...this.dead.values()].map(d=>({...d}));}
  private clear(){this.group.clear();this.actors.length=0;this.island=null;}
  private activate(spec:IslandSpec){
    this.clear();this.island=spec;
    for(const def of islandAnimals(spec)){
      const d=this.dead.get(def.id);
      if(d?.claimed)continue;
      const mesh=new THREE.Mesh(this.geometry(def.kind),this.normal[def.kind]);
      const bag=new THREE.Mesh(this.bagGeo,this.bagMat);bag.visible=Boolean(d);
      mesh.position.set(def.x,def.y,def.z);mesh.visible=!d;
      if(d){const height=islandHeight(spec,d.x,d.z);bag.position.set(height===null?def.x:d.x,(height??def.y)+.12,height===null?def.z:d.z);}
      this.group.add(mesh,bag);
      this.actors.push({def,mesh,bag,hp:d?0:ANIMALS[def.kind].hp,state:d?'morto':'patrulha',timer:0,angle:0,stride:0});
    }
  }
  update(dt:number,spec:IslandSpec|null,player:THREE.Vector3,playerOnLand:boolean,damage:(amount:number,name:string)=>void,blocked:(x:number,z:number,y:number,fromX:number,fromZ:number)=>boolean=()=>false,partner?:WildlifeTarget){
    this.attackCooldown=Math.max(0,this.attackCooldown-dt);
    if(!spec||Math.hypot(player.x-spec.x,player.z-spec.z)>spec.radius+24){if(this.island)this.clear();return;}
    if(this.island?.id!==spec.id)this.activate(spec);
    for(const a of this.actors){
      if(a.state==='morto'){
        if(a.timer>0){a.timer=Math.max(0,a.timer-dt);if(a.timer===0){a.mesh.visible=false;a.bag.visible=!this.dead.get(a.def.id)?.claimed;}}
        continue;
      }
      const p=a.mesh.position,d=ANIMALS[a.def.kind];
      const guest=partner&&(!playerOnLand||partner.position.distanceToSquared(p)<player.distanceToSquared(p));
      const target=guest&&partner?partner.position:player;
      const dist=Math.hypot(target.x-p.x,target.z-p.z);
      const onLand=playerOnLand||!!guest;
      const homeDist=Math.hypot(p.x-a.def.x,p.z-a.def.z);
      if(a.state==='prepara'){
        a.timer-=dt;
        const windup=Math.sin(Math.PI*Math.max(0,a.timer)/.75);
        a.mesh.rotation.x=(a.def.kind==='javali'?.24:-.26)*windup;
        pose(a.mesh,windup);
        if(a.timer<=0){
          a.mesh.rotation.x=0;
          if(onLand&&dist<=d.reach+.2&&Math.abs(target.y-p.y)<1.5&&!blocked(target.x,target.z,target.y,p.x,p.z)){
            (guest&&partner?partner.damage:damage)(d.damage,d.name);
          }
          a.state='recupera';a.timer=1.4;a.mesh.material=this.normal[a.def.kind];
        }
        continue;
      }
      if(a.state==='recupera'){a.mesh.rotation.x=0;pose(a.mesh,0);a.timer-=dt;if(a.timer<=0)a.state='patrulha';continue;}
      if(dist>24&&homeDist<1)continue;
      const chase=onLand&&dist<d.alert&&homeDist<12&&Math.abs(target.y-p.y)<3;
      if(chase&&d.damage>0&&dist<d.reach){if(dist>.05)a.mesh.rotation.y=Math.atan2(target.x-p.x,target.z-p.z);
        a.state='prepara';a.timer=.75;a.mesh.material=this.alertMat;continue;}
      let tx:number,tz:number,speed:number;
      if(chase&&d.damage===0){
        a.state='foge';tx=p.x+(p.x-target.x);tz=p.z+(p.z-target.z);speed=d.speed;
        if(dist<.01){tx=a.def.x+1;tz=a.def.z;}
      }else if(chase){a.state='persegue';tx=target.x;tz=target.z;speed=d.speed;}
      else if(homeDist>5){a.state='retorna';tx=a.def.x;tz=a.def.z;speed=d.speed*.7;}
      else{a.state='patrulha';a.angle+=dt*.45;tx=a.def.x+Math.cos(a.angle)*2;tz=a.def.z+Math.sin(a.angle)*2;speed=d.speed*.42;}
      const dx=tx-p.x,dz=tz-p.z,mag=Math.hypot(dx,dz);
      if(mag<.04)continue;
      const step=Math.min(mag,speed*dt),nx=p.x+dx/mag*step,nz=p.z+dz/mag*step;
      // Desviar pela tangente quando a direção direta cruza uma rocha ou a praia.
      const yaw=Math.atan2(dx,dz);
      for(let k=0;k<3;k++){
        const heading=yaw+(k===0?0:k===1?1.38:-1.38);
        const x=k? p.x+Math.sin(heading)*step:nx,z=k?p.z+Math.cos(heading)*step:nz;
        const y=islandHeight(spec,x,z);
        if(y===null||y<=.45||blocked(x,z,y,p.x,p.z))continue;
        if(this.actors.some(b=>b!==a&&b.state!=='morto'&&
          (x-b.mesh.position.x)**2+(z-b.mesh.position.z)**2<.85**2&&
          (x-b.mesh.position.x)**2+(z-b.mesh.position.z)**2<(p.x-b.mesh.position.x)**2+(p.z-b.mesh.position.z)**2))continue;
        p.set(x,y,z);
        const face=heading+(a.def.kind==='caranguejo'&&!chase?Math.PI/2:0);
        a.mesh.rotation.y+=shortestAngle(a.mesh.rotation.y,face)*Math.min(1,dt*10);
        a.stride+=step*(a.def.kind==='javali'?5:9);
        pose(a.mesh,Math.sin(a.stride));
        a.mesh.rotation.z=.047*Math.sin(a.stride);
        break;
      }
    }
  }
  nearestThreat(p:THREE.Vector3,range=3,hostileOnly=false):Actor|null{
    let best:Actor|null=null,dist=range*range;
    for(const a of this.actors){if(a.state==='morto'||(hostileOnly&&ANIMALS[a.def.kind].damage===0)||Math.abs(a.mesh.position.y-p.y)>2)continue;
      const d=(a.mesh.position.x-p.x)**2+(a.mesh.position.z-p.z)**2;if(d<dist){dist=d;best=a;}}
    return best;
  }
  warning(p:THREE.Vector3):string|null{
    const a=this.nearestThreat(p,5,true);
    if(!a)return null;

    return ANIMALS[a.def.kind].name+' · '+a.hp+' HP'+(a.state==='prepara'?' — ataque iminente!':'');
  }
  strike(p:THREE.Vector3):{name:string;hp:number;killed:boolean;hit:boolean}|null{
    const a=this.nearestThreat(p,3.2,true)??this.nearestThreat(p,3.2);if(!a)return null;
    const name=ANIMALS[a.def.kind].name;
    if(this.attackCooldown>0)return {name,hp:a.hp,killed:false,hit:false};
    this.attackCooldown=.55;a.hp=Math.max(0,a.hp-25);
    if(a.hp===0){
      const pos=a.mesh.position;a.state='morto';a.timer=5;a.mesh.material=this.normal[a.def.kind];a.mesh.rotation.z=Math.PI/2;
      this.dead.set(a.def.id,{id:a.def.id,x:pos.x,z:pos.z,claimed:false});
      a.bag.position.set(pos.x,pos.y+.12,pos.z);
    }else{a.state='recupera';a.timer=.45;a.mesh.material=this.normal[a.def.kind];}
    return {name,hp:a.hp,killed:a.hp===0,hit:true};
  }
  nearestLoot(p:THREE.Vector3):{id:string;count:number}|null{
    for(const a of this.actors)if(a.bag.visible&&a.bag.position.distanceToSquared(p)<2.5**2)return {id:a.def.id,count:ANIMALS[a.def.kind].meat};
    return null;
  }
  claim(id:string):boolean{
    const d=this.dead.get(id),a=this.actors.find(v=>v.def.id===id);
    if(!d||d.claimed||!a?.bag.visible)return false;
    d.claimed=true;a.bag.visible=false;return true;
  }
  getNetworkSnapshot(): FaunaSyncView[] {
    const r = (n: number) => Math.round(n * 100) / 100;
    return this.actors.filter(a=>!this.dead.get(a.def.id)?.claimed).map((a) => ({
      id: a.def.id,
      kind: a.def.kind,
      x: r(a.mesh.position.x),
      y: r(a.mesh.position.y),
      z: r(a.mesh.position.z),
      yaw: Math.atan2(Math.sin(a.mesh.rotation.y), Math.cos(a.mesh.rotation.y)),
      hp: a.hp,
      state: a.state,
      bagVisible: a.bag.visible,
    }));
  }
  applyNetworkSnapshot(list: readonly FaunaSyncView[], dt: number): void {
    const ids = new Set(list.map((v) => v.id));
    for (let i = this.actors.length - 1; i >= 0; i--) {
      if (!ids.has(this.actors[i].def.id)) {
        this.group.remove(this.actors[i].mesh, this.actors[i].bag);
        this.actors.splice(i, 1);
      }
    }
    const blend = 1 - Math.exp(-Math.min(0.1, dt) * 14);
    for (const v of list) {
      let a = this.actors.find((x) => x.def.id === v.id);
      if (!a) {
        const mesh = new THREE.Mesh(this.geometry(v.kind), this.normal[v.kind]);
        const bag = new THREE.Mesh(this.bagGeo, this.bagMat);
        mesh.position.set(v.x, v.y, v.z);
        bag.position.set(v.x, v.y + 0.12, v.z);
        this.group.add(mesh, bag);
        a = { def: { id: v.id, kind: v.kind, x: v.x, y: v.y, z: v.z }, mesh, bag, hp: v.hp, state: v.state, timer: 0, angle: 0,stride:0 };
        this.actors.push(a);
      }
      a.hp = v.hp;
      a.state = v.state;
      const travel=Math.hypot(v.x-a.mesh.position.x,v.z-a.mesh.position.z)*blend;
      a.stride+=travel*(v.kind==='javali'?5:9);
      pose(a.mesh,v.state==='prepara'?1:Math.sin(a.stride));
      a.mesh.rotation.x=v.state==='prepara'?(v.kind==='javali'?.22:-.25):0;
      a.mesh.position.x += (v.x - a.mesh.position.x) * blend;
      a.mesh.position.y += (v.y - a.mesh.position.y) * blend;
      a.mesh.position.z += (v.z - a.mesh.position.z) * blend;
      a.mesh.rotation.y += shortestAngle(a.mesh.rotation.y, v.yaw) * blend;
      a.mesh.rotation.z = v.state === 'morto' ? Math.PI / 2 : .047*Math.sin(a.stride);
      a.mesh.material = v.state === 'prepara' ? this.alertMat : this.normal[v.kind];
      a.mesh.visible = v.state !== 'morto' || !v.bagVisible;
      a.bag.visible = v.bagVisible;
      a.bag.position.set(v.x, v.y + 0.12, v.z);
    }
  }
  dispose(){this.clear();this.turtleGeo.dispose();this.normal.tartaruga.dispose();this.crabGeo.dispose();this.boarGeo.dispose();this.bagGeo.dispose();this.bagMat.dispose();this.normal.caranguejo.dispose();this.normal.javali.dispose();this.alertMat.dispose();}
}
