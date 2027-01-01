import { coastalSurface } from '../render/CoastalSurface';
import type { Visibility } from '../render/Visibility';
import * as THREE from 'three';
import { chunkAt,chunkKey,chunkRadius,desiredChunks,islandForChunk,islandHeight,islandBiome,type IslandSpec } from './ChunkLayout';
import { coastalBush,salvageCrate,islandTrunk,grottoWall,grottoGeometry,palmCrown,ruinGeometry,vegetationLod,coastalRock } from './IslandGeometry';
import {validResourceId,blocksResourceMovement,resourcesForIsland,type IslandResource,type ResourceKind} from './IslandResources';

import {prepareChunk,terrainFromPayload,type ChunkPayload,type ChunkResponse} from './ChunkPayload';
import type {ChunkCoord} from './ChunkLayout';
interface PendingChunk {id:number;cx:number;cz:number;spec:IslandSpec;sentAt:number;payload?:ChunkPayload;}
interface LoadedChunk {cx:number;cz:number;island: IslandView|null;}
interface IslandView {spec:IslandSpec;root:THREE.Group;terrain:THREE.Mesh;near:THREE.BufferGeometry;far:THREE.BufferGeometry;decor:THREE.Group;detailed:boolean;vegetationLevel:0|1|2;ruin:THREE.Mesh;resources:IslandResource[];batches:Map<ResourceKind,THREE.InstancedMesh[]>;}
/** Streaming incremental; ilhas vazias não criam objetos de renderização. */
export class ChunkManager {
  readonly group=new THREE.Group();
  private readonly chunks=new Map<string,LoadedChunk>();
  private seed:number;
  private archipelago=false;
  viewDistance=105;
  canopyDistance=1;
  private worker:Worker|null=null;
  private readonly pending=new Map<string,PendingChunk>();
  private serial=0;
  private queue:ChunkCoord[]=[];
  private queueCenter='';
  private lastQueueX=Infinity;
  private lastQueueZ=Infinity;
  private readonly depleted=new Set<string>();
  private readonly bushGeo=coastalBush();
  private readonly bushMat=new THREE.MeshStandardMaterial({vertexColors:true,roughness:1});
  private readonly chestGeo=salvageCrate();
  private readonly chestMat=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.78});
  private low:boolean;
  private readonly terrainMat=new THREE.MeshStandardMaterial({vertexColors:true,roughness:1});
  private readonly trunkGeo=islandTrunk();
  private readonly crownGeo=palmCrown();
  private readonly simpleCrownGeo=palmCrown(3);
  private readonly simpleTrunkGeo=new THREE.CylinderGeometry(.085,.18,2.8,4);
  private readonly simpleRockGeo=new THREE.IcosahedronGeometry(.7,0);
  private readonly grottoGeo=grottoGeometry();
  private readonly ruinGeo=ruinGeometry();
  private readonly ruinMat=new THREE.MeshStandardMaterial({color:0x88857a,roughness:1});
  private readonly tint=new THREE.Color();
  private readonly rockGeo=coastalRock();
  private readonly detailedTrunkMat=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.96});
  private readonly trunkMat=new THREE.MeshStandardMaterial({color:0x9f7144,roughness:.95});
  private readonly crownMat=new THREE.MeshStandardMaterial({color:0x69a449,roughness:.9,side:THREE.DoubleSide});
  private readonly rockMat=new THREE.MeshStandardMaterial({color:0x827b6d,roughness:1});
  private readonly dummy=new THREE.Object3D();
  constructor(seed:number,low:boolean,useWorker=false,field?:THREE.DataTexture){this.seed=seed;this.low=low;
    if(field)coastalSurface(this.terrainMat,field);
    if(useWorker&&typeof Worker!=='undefined')try{
      this.worker=new Worker(new URL('./chunk.worker.ts',import.meta.url),{type:'module'});
      this.worker.onmessage=({data}:MessageEvent<ChunkResponse>)=>{
        for(const p of this.pending.values())if(p.id===data.id){if(data.payload)p.payload=data.payload;else this.disableWorker();break;}
      };
      this.worker.onerror=()=>this.disableWorker();
    }catch{this.disableWorker();}
  }
  private disableWorker(){this.worker?.terminate();this.worker=null;this.pending.clear();}
  get pendingCount(){return this.pending.size;}
  get workerActive(){return this.worker!==null;}
  get visibleIslandCount(){let n=0;for(const c of this.chunks.values())if(c.island?.root.visible)n++;return n;}
  get loadedCount(){return this.chunks.size;}
  get islandCount(){let n=0;for(const c of this.chunks.values())if(c.island)n++;return n;}
  reset(seed:number,low=this.low,depleted:readonly string[]=[],archipelago=this.archipelago){this.archipelago=archipelago;for(const c of this.chunks.values())this.unload(c);this.chunks.clear();this.pending.clear();this.queueCenter='';this.seed=seed;this.low=low;this.depleted.clear();for(const id of depleted)if(validResourceId(id))this.depleted.add(id);}
  serializeResources():string[]{return [...this.depleted].sort();}
  setQuality(low:boolean){if(this.low!==low)this.reset(this.seed,low,this.serializeResources());}
  update(x:number,z:number,budget=1){
    const center=chunkAt(x,z),radius=chunkRadius(this.low);
    for(const [key,c] of this.chunks){
      if(Math.max(Math.abs(c.cx-center.cx),Math.abs(c.cz-center.cz))>radius+1){this.unload(c);this.chunks.delete(key);}
    }
    const centerKey=chunkKey(center.cx,center.cz);
    if(this.queueCenter!==centerKey||Math.abs(x-this.lastQueueX)>16||Math.abs(z-this.lastQueueZ)>16){
      this.queue=desiredChunks(x,z,radius);this.queueCenter=centerKey;this.lastQueueX=x;this.lastQueueZ=z;
    }
    const now=performance.now();
    for(const [key,p] of this.pending){
      if(Math.max(Math.abs(p.cx-center.cx),Math.abs(p.cz-center.cz))>radius){this.pending.delete(key);continue;}
      if(!p.payload&&now-p.sentAt>5000){this.disableWorker();break;}
      if(p.payload&&budget>0){this.chunks.set(key,{cx:p.cx,cz:p.cz,island:this.createIsland(p.spec,p.payload)});this.pending.delete(key);budget--;}
    }
    for(const target of this.queue){
      if(budget<=0)break;
      const key=chunkKey(target.cx,target.cz);
      if(this.chunks.has(key)||this.pending.has(key))continue;
      const spec=islandForChunk(this.seed,target.cx,target.cz,this.archipelago);
      if(!spec){this.chunks.set(key,{...target,island:null});budget--;continue;}
      // O setor sob os pés deve estar disponível imediatamente, inclusive após carregar um save.
      if(this.worker&&key!==centerKey){
        if(this.pending.size>=2)continue;
        const p:PendingChunk={...target,id:++this.serial,spec,sentAt:now};
        this.pending.set(key,p);
        try{this.worker.postMessage({id:p.id,spec,low:this.low});}catch{this.disableWorker();}
        budget--;
      }else{
        this.chunks.set(key,{...target,island:this.createIsland(spec,prepareChunk(spec,this.low))});budget--;
      }
    }
    for(const c of this.chunks.values()){
      const v=c.island;if(!v)continue;
      const dist=Math.hypot(v.spec.x-x,v.spec.z-z)-v.spec.radius;
      v.root.visible=dist<this.viewDistance;
      const detailed=dist<(v.detailed?58:48);
      if(detailed!==v.detailed){
        v.detailed=detailed;v.terrain.geometry=detailed?v.near:v.far;
      }
      const level=vegetationLod(dist/this.canopyDistance,v.vegetationLevel);
      if(level!==v.vegetationLevel)this.setVegetationLod(v,level);
      v.ruin.visible=v.spec.size!=='pequena'&&dist<82;
      // Solo distante não participa da passagem de sombras.
      v.terrain.receiveShadow=detailed;
    }
  }
  // Independent from the streaming queue. Keep close shadow casters even
  // when the camera is facing away from them.
  prepareView(view:Visibility,eye:THREE.Vector3,shadows:boolean):IslandSpec|null{
    let closest:IslandSpec|null=null, best=Infinity;
    for(const chunk of this.chunks.values()){
      const v=chunk.island;
      if(!v)continue;
      const s=v.spec, d2=(eye.x-s.x)**2+(eye.z-s.z)**2;
      v.root.visible=d2<(this.viewDistance+s.radius)**2 && (
        (shadows && d2<(s.radius+28)**2) || view.visible(s.x,3,s.z,s.radius+5)
      );
      if(v.root.visible && d2<best){best=d2;closest=s;}
    }
    return closest;
  }
  /** Broadphase conservadora: ignora testes individuais quando a jangada está em mar aberto. */
  hasLandNear(x:number,z:number,radius:number):boolean{
    const min=chunkAt(x-radius,z-radius),max=chunkAt(x+radius,z+radius);
    for(let cz=min.cz;cz<=max.cz;cz++)for(let cx=min.cx;cx<=max.cx;cx++){
      const loaded=this.chunks.get(chunkKey(cx,cz));
      const spec=loaded?loaded.island?.spec??null:islandForChunk(this.seed,cx,cz,this.archipelago);
      if(spec&&(spec.x-x)**2+(spec.z-z)**2<=(spec.radius+radius)**2)return true;
    }
    return false;
  }
  /** Colisão usa layout determinístico, não depende da fila gráfica. */
  groundHeight(x:number,z:number):number|null{
    const {cx,cz}=chunkAt(x,z);
    const key=chunkKey(cx,cz);
    const loaded=this.chunks.get(key);
    const spec=loaded?loaded.island?.spec??null:islandForChunk(this.seed,cx,cz,this.archipelago);
    return spec?islandHeight(spec,x,z):null;
  }
  /** Bloqueio inicial do centro da jangada em terra; casco completo será etapa posterior. */
  blocksRaft(x:number,z:number):boolean{
    const h=this.groundHeight(x,z);return h!==null&&h>.35;
  }
  nearestIsland(x:number,z:number):IslandSpec|null{
    let best:IslandSpec|null=null,dist=Infinity;
    for(const c of this.chunks.values())if(c.island){
      const v=c.island.spec,d=(v.x-x)**2+(v.z-z)**2;
      if(d<dist){dist=d;best=v;}
    }
    return best;
  }
  nearestResource(x:number,z:number,y:number,reach=2.2):IslandResource|null{
    const {cx,cz}=chunkAt(x,z);const v=this.chunks.get(chunkKey(cx,cz))?.island;
    if(!v)return null;
    let best:IslandResource|null=null,dist=reach*reach;
    for(const n of v.resources){
      if(this.depleted.has(n.id)||Math.abs(n.y-y)>1.9)continue;
      const d=(n.x-x)**2+(n.z-z)**2;if(d<dist){best=n;dist=d;}
    }
    return best;
  }
  harvest(id:string):boolean{
    if(this.depleted.has(id))return false;
    for(const c of this.chunks.values()){
      const v=c.island;if(v?.resources.some(n=>n.id===id)){
        this.depleted.add(id);this.refreshResources(v);return true;
      }
    }
    return false;
  }
  harvestResourceById(
    id: string,
    x: number,
    z: number,
    y: number,
    hasAxe: boolean
  ): { ok: boolean; loot: ReadonlyArray<{ itemId: string; count: number }>; usesAxe: boolean; reason?: string } {
    if (!validResourceId(id) || this.depleted.has(id)) {
      return { ok: false, loot: [], usesAxe: false, reason: 'Recurso já coletado.' };
    }
    const parts = id.split(':');
    const cx = Number(parts[1]), cz = Number(parts[2]);
    const loaded = this.chunks.get(chunkKey(cx, cz))?.island;
    const resources = loaded?.resources ?? (() => {
      const spec = islandForChunk(this.seed, cx, cz,this.archipelago);
      return spec ? resourcesForIsland(spec) : [];
    })();
    const node = resources.find((n) => n.id === id);
    if (!node) return { ok: false, loot: [], usesAxe: false, reason: 'Recurso não encontrado.' };
    if (Math.hypot(node.x - x, node.z - z) > 3.0 || Math.abs(node.y - y) > 2.4) {
      return { ok: false, loot: [], usesAxe: false, reason: 'Aproxime-se do recurso.' };
    }
    const usesAxe = node.kind === 'palm';
    if (usesAxe && !hasAxe) {
      return { ok: false, loot: [], usesAxe: false, reason: 'Requer Machado de pedra.' };
    }
    return { ok: true, loot: node.loot, usesAxe };
  }
  markDepleted(id: string): boolean {
    if (this.depleted.has(id)) return false;
    this.depleted.add(id);
    for (const c of this.chunks.values()) {
      const v = c.island;
      if (v?.resources.some((n) => n.id === id)) {
        this.refreshResources(v);
        break;
      }
    }
    return true;
  }
  applyNetworkDepleted(ids: readonly string[]): void {
    let changed = false;
    for (const id of ids) {
      if (validResourceId(id) && !this.depleted.has(id)) {
        this.depleted.add(id);
        changed = true;
      }
    }
    if (changed) {
      for (const c of this.chunks.values()) {
        if (c.island) this.refreshResources(c.island);
      }
    }
  }
  blocksMovement(x:number,z:number,y:number,fromX:number,fromZ:number):boolean{
    const {cx,cz}=chunkAt(x,z);const v=this.chunks.get(chunkKey(cx,cz))?.island;
    if(v && grottoWall(v.spec,x,z) && !grottoWall(v.spec,fromX,fromZ))return true;
    return v?blocksResourceMovement(v.resources,this.depleted,x,z,y,fromX,fromZ):false;
  }
  private setVegetationLod(v:IslandView,level:0|1|2):void{
    v.vegetationLevel=level;v.decor.visible=level!==2;
    const palms=v.batches.get('palm')!,rocks=v.batches.get('rock')!;
    palms[0].geometry=level===0&&!this.low?this.trunkGeo:this.simpleTrunkGeo;
    palms[0].material=level===0&&!this.low?this.detailedTrunkMat:this.trunkMat;
    palms[1].geometry=level===0&&!this.low?this.crownGeo:this.simpleCrownGeo;
    rocks[0].geometry=level===0&&!this.low?this.rockGeo:this.simpleRockGeo;
    for(const m of palms)m.castShadow=level===0&&!this.low;
    rocks[0].castShadow=level===0&&!this.low;
    v.ruin.castShadow=level===0&&!this.low;
    for(const kind of ['bush','chest'] as const)for(const m of v.batches.get(kind)!)m.visible=level===0&&m.count>0;
  }
  private refreshResources(v:IslandView):void{
    for(const [kind,batches] of v.batches){
      let i=0;
      for(const p of v.resources){
        if(p.kind!==kind||this.depleted.has(p.id))continue;
        const x=p.x-v.spec.x,z=p.z-v.spec.z;
        this.dummy.rotation.set(0,p.angle,0);this.dummy.scale.setScalar(p.scale);
        if(kind==='palm'){
          this.dummy.position.set(x,p.y+1.32*p.scale,z);this.dummy.updateMatrix();batches[0].setMatrixAt(i,this.dummy.matrix);
          this.dummy.position.y=p.y+2.7*p.scale;this.dummy.updateMatrix();batches[1].setMatrixAt(i,this.dummy.matrix);
        }else{
          this.dummy.position.set(x,p.y+(kind==='chest'?.315:.2)*p.scale,z);
          if(kind==='rock')this.dummy.scale.set(p.scale,p.scale*.65,p.scale);
          if(kind==='bush'){
            this.dummy.scale.set(p.scale,p.scale*.7,p.scale);
            batches[0].setColorAt(i,this.tint.setHex(p.loot[0].itemId==='cogumelo'?0xffc574:0xffffff));
          }
          this.dummy.updateMatrix();batches[0].setMatrixAt(i,this.dummy.matrix);
        }
        i++;
      }
      for(const mesh of batches){mesh.count=i;mesh.visible=i>0;mesh.instanceMatrix.needsUpdate=true;if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;mesh.computeBoundingSphere();}
      if(kind==='bush'||kind==='chest')for(const mesh of batches)mesh.visible=i>0&&v.vegetationLevel===0;
    }
  }
  private createIsland(spec:IslandSpec,payload:ChunkPayload):IslandView{
    const root=new THREE.Group();root.position.set(spec.x,0,spec.z);
    const near=terrainFromPayload(payload.near),far=terrainFromPayload(payload.far);
    const terrain=new THREE.Mesh(far,this.terrainMat);root.add(terrain);
    const decor=new THREE.Group();decor.visible=false;root.add(decor);
    const resources=payload.resources;
    const batches=new Map<ResourceKind,THREE.InstancedMesh[]>();
    const add=(kind:ResourceKind,geometry:THREE.BufferGeometry,material:THREE.Material)=>{
      const mesh=new THREE.InstancedMesh(geometry,material,resources.filter(r=>r.kind===kind).length);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      const list=batches.get(kind)??[];list.push(mesh);batches.set(kind,list);decor.add(mesh);
    };
    add('palm',this.trunkGeo,this.trunkMat);add('palm',this.crownGeo,this.crownMat);
    add('rock',this.rockGeo,this.rockMat);add('bush',this.bushGeo,this.bushMat);add('chest',this.chestGeo,this.chestMat);
    const biome=islandBiome(spec);
    const crownTint={tropical:0xffffff,rochoso:0xb6bd93,verde:0x93df9e,arenoso:0xd8cf8e}[biome];
    const crowns=batches.get('palm')![1];
    for(let i=0;i<crowns.count;i++)crowns.setColorAt(i,this.tint.setHex(crownTint).multiplyScalar(.86+.14*Math.sin(i*2.4+spec.seed)**2));
    if(crowns.instanceColor)crowns.instanceColor.needsUpdate=true;
    const ruin=new THREE.Mesh(spec.size==='grande'?this.grottoGeo:this.ruinGeo,this.ruinMat);
    const chest=resources.find(n=>n.kind==='chest')!;
    // Pedras baixas junto ao caixote; centro aberto e acessível.
    ruin.position.set(chest.x-spec.x,chest.y-.02,chest.z-spec.z);ruin.rotation.y=spec.size==='grande'?0:chest.angle;
    if(spec.size==='pequena')ruin.visible=false;
    root.add(ruin);this.group.add(root);
    const view:IslandView={spec,root,terrain,near,far,decor,detailed:false,vegetationLevel:2,ruin,resources,batches};
    this.refreshResources(view);this.setVegetationLod(view,2);return view;
  }
  private unload(c:LoadedChunk){
    const v=c.island;if(!v)return;
    this.group.remove(v.root);v.near.dispose();v.far.dispose();
    for(const obj of v.decor.children)if(obj instanceof THREE.InstancedMesh)obj.dispose();
    v.root.clear();
  }
  dispose(){this.disableWorker();this.reset(this.seed);this.terrainMat.dispose();this.trunkGeo.dispose();this.crownGeo.dispose();this.rockGeo.dispose();this.trunkMat.dispose();this.detailedTrunkMat.dispose();this.crownMat.dispose();this.rockMat.dispose();this.bushGeo.dispose();this.bushMat.dispose();this.chestGeo.dispose();this.chestMat.dispose();this.simpleCrownGeo.dispose();this.simpleTrunkGeo.dispose();this.simpleRockGeo.dispose();this.grottoGeo.dispose();this.ruinGeo.dispose();this.ruinMat.dispose();}
}
