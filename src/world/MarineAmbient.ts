import type { Visibility } from '../render/Visibility';
import * as THREE from 'three';
import { cetacean,pose,seaTurtle,shoalFish } from '../render/Wildlife';
import {findSchools,type OceanGround} from './Shoals';
import {seabedHeight} from './DiveLayout';
import { getWaveHeight } from './Ocean';

export function ambientBudget(low: boolean) {
  return {fish:low?12:30,rain:low?72:180};
}
export const fishGeometry=shoalFish;
export const dolphinGeometry=()=>cetacean(false);
export const turtleGeometry=seaTurtle;
export const whaleGeometry=()=>cetacean(true);

// A textura dos movimentos é alocada com a capacidade total antes do primeiro descarte de instâncias.
function swimmers(geometry:THREE.BufferGeometry,count:number){
  const material=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.53});
  const mesh=new THREE.InstancedMesh(geometry,material,count);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled=false;
  const sample=new THREE.Mesh(geometry,material);
  mesh.setMorphAt(0,sample);
  return {mesh,sample};
}
function animate(group:ReturnType<typeof swimmers>,index:number,weight:number){
  pose(group.sample,weight);
  group.mesh.setMorphAt(index,group.sample);
}
function upload(mesh:THREE.InstancedMesh){
  mesh.visible=mesh.count>0;
  if(mesh.visible){
    mesh.instanceMatrix.needsUpdate=true;
    if(mesh.morphTexture)mesh.morphTexture.needsUpdate=true;
  }
}
export class MarineAmbient {
  private readonly fish:ReturnType<typeof swimmers>[];
  private readonly pod=swimmers(dolphinGeometry(),3);
  private readonly herd=swimmers(turtleGeometry(),2);
  private readonly dolphins: THREE.InstancedMesh;
  private readonly turtles: THREE.InstancedMesh;
  private readonly whale: THREE.Mesh;
  private readonly rain: THREE.LineSegments;
  private readonly rainPositions: Float32Array;
  private readonly dummy = new THREE.Object3D();
  private readonly maxRain: number;
  private readonly maxFish: number;
  private readonly rainSeed: Float32Array;
  constructor(private readonly scene: THREE.Scene, low:boolean) {
    const budget = ambientBudget(low);
    this.maxFish=budget.fish; this.maxRain=budget.rain;
    this.fish=[0,1,2].map(kind=>swimmers(fishGeometry(kind),budget.fish));
    this.dolphins=this.pod.mesh;this.turtles=this.herd.mesh;
    scene.add(...this.fish.map(f=>f.mesh),this.dolphins,this.turtles);
    this.whale=new THREE.Mesh(whaleGeometry(),new THREE.MeshStandardMaterial({vertexColors:true,roughness:.54}));
    this.whale.visible = false;
    scene.add(this.whale);
    this.rainPositions=new Float32Array(this.maxRain*6);
    this.rainSeed=new Float32Array(this.maxRain*3);
    for(let i=0;i<this.rainSeed.length;i++) this.rainSeed[i]=(Math.sin(i*127.1+311.7)*43758.5453)%1+1;
    const rainGeo=new THREE.BufferGeometry();
    rainGeo.setAttribute('position',new THREE.BufferAttribute(this.rainPositions,3).setUsage(THREE.DynamicDrawUsage));
    this.rain=new THREE.LineSegments(rainGeo,new THREE.LineBasicMaterial({color:0xa9d0e3,transparent:true,opacity:.32,depthWrite:false}));
    this.rain.frustumCulled=false; this.rain.visible=false; scene.add(this.rain);
  }
  update(x:number,z:number,y:number,t:number,storm:number,low:boolean,view?:Visibility,particles=true,
    seed=1,ground:OceanGround=()=>null,diver?:THREE.Vector3,shark?:THREE.Vector3) {
    const budget=ambientBudget(low);
    this.rain.position.set(x,y,z);
    const wet=y < getWaveHeight(x,z,t,storm)+.08;
    for(const {mesh} of this.fish){mesh.position.set(x,0,z);mesh.count=0;}
    if(wet){
      const schools=findSchools(seed,x,z,t,ground);
      const perSchool=Math.min(budget.fish,this.maxFish)/3;
      for(const school of schools){
        const group=this.fish[school.kind],mesh=group.mesh;
        const a=school.phase,cos=Math.cos(a),sin=Math.sin(a);
        for(let i=0;i<perSchool;i++){
          const phase=t*2.2+i*2.37,side=(i%3-1)*.64+.22*Math.sin(phase*.6);
          const rear=(Math.floor(i/3)-1)*.74+.16*Math.sin(phase);
          let fx=school.x+cos*side+sin*rear,fz=school.z+sin*side-cos*rear;
          const fy=school.y+.29*Math.sin(i*4.12+phase*.47);
          let vx=-sin,vz=cos,panic=0;
          for(const threat of [diver,shark]){
            if(!threat)continue;
            const dx=fx-threat.x,dz=fz-threat.z,d=Math.hypot(dx,dz,fy-threat.y);
            if(d>3.8)continue;
            const evade=(1-d/3.8)**2;
            const push=evade*2.9/Math.max(.15,d);
            fx+=dx*push;fz+=dz*push;vx+=dx*push;vz+=dz*push;
            panic=Math.max(panic,evade);
          }
          if(view&&!view.visible(fx,fy,fz,.56,false,true))continue;
          if(fy<Math.max(ground(fx,fz)??-30,seabedHeight(fx,fz,seed))+.38)continue;
          const beat=Math.sin(t*8.5+i*2.7);
          this.dummy.position.set(fx-x,fy,fz-z);
          this.dummy.rotation.set(.07*Math.cos(phase),Math.atan2(vx,vz)+beat*.065,.08*Math.sin(phase),'YXZ');
          this.dummy.scale.setScalar(.77+(i%4)*.12);
          this.dummy.updateMatrix();
          animate(group,mesh.count,beat*(.67+panic*.33));
          mesh.setMatrixAt(mesh.count++,this.dummy.matrix);
        }
      }
    }
    for(const {mesh} of this.fish)upload(mesh);
    // Fauna decorativa de superfície: golfinhos saltando e tartarugas próximas (sem simular entidades distantes)
    this.dolphins.visible = !low && !wet && storm < 0.7;
    if (this.dolphins.visible) {
      this.dolphins.position.set(x, 0, z);
      this.dolphins.count=0;
      for (let i = 0; i < 3; i++) {
        const a = t * 0.22 + i * 0.45;
        const r = 24 + i * 2.5;
        const dx = Math.cos(a) * r;
        const dz = Math.sin(a) * r;
        const arc = Math.sin(t * 2.1 + i * 1.3);
        const dy=getWaveHeight(x + dx, z + dz, t, storm) + (arc > 0 ? arc * 1.15 : -0.35);
        if(view && !view.visible(x+dx,dy,z+dz,1.3,true,true))continue;
        if(ground(x+dx,z+dz)!==null)continue;
        this.dummy.position.set(dx,dy,dz);
        this.dummy.rotation.set(-Math.cos(t*2.1+i*1.3)*.55,-a,0,'YXZ');
        animate(this.pod,this.dolphins.count,Math.sin(t*5+i));
        this.dummy.scale.setScalar(1);
        this.dummy.updateMatrix();
        this.dolphins.setMatrixAt(this.dolphins.count++, this.dummy.matrix);
      }
      upload(this.dolphins);
    }

    this.turtles.visible = wet || storm < 0.45;
    if (this.turtles.visible) {
      this.turtles.position.set(x, 0, z);
      this.turtles.count=0;
      for (let i = 0; i < 2; i++) {
        const a = -t * 0.14 + i * 2.6;
        const r = 11 + i * 5;
        const tx = Math.cos(a) * r;
        const tz = Math.sin(a) * r;
        const ty=getWaveHeight(x+tx,z+tz,t,storm)-(wet?1.1:.12);
        if(view && !view.visible(x+tx,ty,z+tz,.66,true,true))continue;
        this.dummy.position.set(tx,ty,tz);
        if(ground(x+tx,z+tz)!==null)continue;
        this.dummy.rotation.set(0, Math.PI-a, 0,'YXZ');
        animate(this.herd,this.turtles.count,Math.sin(t*2.5+i));
        this.dummy.scale.setScalar(0.95 + i * 0.15);
        this.dummy.updateMatrix();
        this.turtles.setMatrixAt(this.turtles.count++, this.dummy.matrix);
      }
      upload(this.turtles);
    }

    const whaleCycle = (t % 42) / 42;
    this.whale.visible = !low && whaleCycle < 0.35 && storm < 0.8;
    if (this.whale.visible) {
      const wa = Math.floor(t / 42) * 1.7;
      const wx = x + Math.cos(wa) * 52;
      const wz = z + Math.sin(wa) * 52;
      const emerge = Math.sin((whaleCycle / 0.35) * Math.PI);
      this.whale.visible=ground(wx,wz)===null&&ground(wx+4,wz)===null&&ground(wx-4,wz)===null&&ground(wx,wz+4)===null&&ground(wx,wz-4)===null;
      pose(this.whale,Math.sin(t*1.6));
      this.whale.position.set(wx, getWaveHeight(wx, wz, t, storm) - 0.8 + emerge * 1.3, wz);
      this.whale.rotation.set(-Math.cos((whaleCycle / 0.35) * Math.PI) * 0.25, wa + Math.PI / 2, 0);
    }

    this.rain.visible=particles&&storm>.04&&!wet;
    if(this.rain.visible){
      const count=Math.min(budget.rain,this.maxRain,Math.ceil(this.maxRain*Math.min(1,storm/.45)));
      this.rain.geometry.setDrawRange(0,count*2);
      for(let i=0;i<count;i++){
        const s=i*3,p=i*6;
        const px=(this.rainSeed[s]-.95)*22;
        const pz=(this.rainSeed[s+1]-.95)*22;
        const height=((this.rainSeed[s+2]*11-t*13)%11+11)%11;
        const py=-2+height;
        this.rainPositions[p]=px; this.rainPositions[p+1]=py; this.rainPositions[p+2]=pz;
        this.rainPositions[p+3]=px+.08+storm*(.16+.07*Math.sin(t*.73)); this.rainPositions[p+4]=py+.68; this.rainPositions[p+5]=pz+.05;
      }
      this.rain.geometry.getAttribute('position').needsUpdate=true;
    }
  }
  dispose(){
    this.scene.remove(this.dolphins,this.turtles,this.whale,this.rain);
    for(const {mesh} of this.fish){
      this.scene.remove(mesh);mesh.geometry.dispose();(mesh.material as THREE.Material).dispose();mesh.dispose();
    }
    this.dolphins.geometry.dispose(); (this.dolphins.material as THREE.Material).dispose();
    this.dolphins.dispose();
    this.turtles.geometry.dispose(); (this.turtles.material as THREE.Material).dispose();
    this.turtles.dispose();
    this.whale.geometry.dispose(); (this.whale.material as THREE.Material).dispose();
    this.rain.geometry.dispose(); (this.rain.material as THREE.Material).dispose();
  }
}
