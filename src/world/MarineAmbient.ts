import type { Visibility } from '../render/Visibility';
import * as THREE from 'three';
import { combine } from '../render/DetailGeometry';
import { getWaveHeight } from './Ocean';

export function ambientBudget(low: boolean) {
  return {fish:low?12:30,rain:low?72:180};
}
export function fishGeometry() {
  const tail = new THREE.ConeGeometry(.095,.19,3).rotateZ(Math.PI/2).translate(-.27,0,0);
  return combine([new THREE.SphereGeometry(1,8,5).scale(.23,.095,.065),tail]);
}
export function dolphinGeometry() {
  const body = new THREE.SphereGeometry(1, 8, 5).scale(0.24, 0.22, 0.82);
  const fin = new THREE.ConeGeometry(0.11, 0.3, 3).translate(0, 0.24, 0.05);
  const tail = new THREE.ConeGeometry(0.18, 0.35, 3).rotateX(Math.PI / 2).translate(0, 0, -0.88);
  return combine([body, fin, tail]);
}
export function turtleGeometry() {
  const shell = new THREE.SphereGeometry(1, 7, 4).scale(0.38, 0.16, 0.44);
  const head = new THREE.SphereGeometry(0.11, 5, 4).translate(0, 0.03, 0.48);
  const flipL = new THREE.BoxGeometry(0.32, 0.04, 0.14).rotateY(0.35).translate(0.36, -0.02, 0.16);
  const flipR = new THREE.BoxGeometry(0.32, 0.04, 0.14).rotateY(-0.35).translate(-0.36, -0.02, 0.16);
  return combine([shell, head, flipL, flipR]);
}
export function whaleGeometry() {
  const body = new THREE.SphereGeometry(1, 9, 5).scale(0.95, 0.72, 3.1);
  const fluke = new THREE.BoxGeometry(1.9, 0.14, 0.65).translate(0, 0.05, -3.1);
  return combine([body, fluke]);
}
/** Decoração exclusivamente visual; sem IA, colisões, loot ou alterações no save. */
export class MarineAmbient {
  private readonly fish: THREE.InstancedMesh;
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
    this.fish=new THREE.InstancedMesh(fishGeometry(),new THREE.MeshStandardMaterial({color:0x8ec7b9,roughness:.55}),this.maxFish);
    this.fish.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.fish.frustumCulled=false; this.fish.visible=false;
    scene.add(this.fish);
    this.dolphins = new THREE.InstancedMesh(dolphinGeometry(), new THREE.MeshStandardMaterial({ color: 0x5c7c91, roughness: 0.45 }), 3);
    this.dolphins.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.dolphins.frustumCulled = false;
    scene.add(this.dolphins);
    this.turtles = new THREE.InstancedMesh(turtleGeometry(), new THREE.MeshStandardMaterial({ color: 0x4f7f56, roughness: 0.8 }), 2);
    this.turtles.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.turtles.frustumCulled = false;
    scene.add(this.turtles);
    this.whale = new THREE.Mesh(whaleGeometry(), new THREE.MeshStandardMaterial({ color: 0x2f4354, roughness: 0.6 }));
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
  update(x:number,z:number,y:number,t:number,storm:number,low:boolean,view?:Visibility,particles=true) {
    const budget=ambientBudget(low);
    // A água é opaca: cardumes são úteis durante o mergulho, sem desenhar peixes ocultos acima dela.
    this.fish.position.set(x,0,z);
    this.rain.position.set(x,y,z);
    const wet=y < getWaveHeight(x,z,t,storm)+.08;
    this.fish.visible=wet;
    if(this.fish.visible){
      this.fish.count=0;
      const count=Math.min(budget.fish,this.maxFish);
      for(let i=0;i<count;i++){
        const school=Math.floor(i/6), a=t*.36+school*2.1+i*.32;
        const r=3.5+school*2+i%3*.38;
        const fx=x+Math.cos(a)*r, fz=z+Math.sin(a)*r;
        const fy=getWaveHeight(fx,fz,t,storm)-.65-school*.25-Math.sin(i)*.16;
        if(view && !view.visible(fx,fy,fz,.53,false,true))continue;
        this.dummy.position.set(fx-x,fy,fz-z);
        this.dummy.rotation.set(0,-a-Math.PI/2,0);
        this.dummy.scale.setScalar(.8+(i%4)*.12);
        this.dummy.updateMatrix(); this.fish.setMatrixAt(this.fish.count++,this.dummy.matrix);
      }
      this.fish.visible=this.fish.count>0;
      if(this.fish.visible)this.fish.instanceMatrix.needsUpdate=true;
    }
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
        if(view && !view.visible(x+dx,dy,z+dz,1.2,true,true))continue;
        this.dummy.position.set(dx,dy,dz);
        this.dummy.rotation.set(-Math.cos(t * 2.1 + i * 1.3) * 0.55, -a, 0);
        this.dummy.scale.setScalar(1);
        this.dummy.updateMatrix();
        this.dolphins.setMatrixAt(this.dolphins.count++, this.dummy.matrix);
      }
      this.dolphins.visible=this.dolphins.count>0;
      if(this.dolphins.visible)this.dolphins.instanceMatrix.needsUpdate = true;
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
        this.dummy.rotation.set(0, -a, 0);
        this.dummy.scale.setScalar(0.95 + i * 0.15);
        this.dummy.updateMatrix();
        this.turtles.setMatrixAt(this.turtles.count++, this.dummy.matrix);
      }
      this.turtles.visible=this.turtles.count>0;
      if(this.turtles.visible)this.turtles.instanceMatrix.needsUpdate = true;
    }

    const whaleCycle = (t % 42) / 42;
    this.whale.visible = !low && whaleCycle < 0.35 && storm < 0.8;
    if (this.whale.visible) {
      const wa = Math.floor(t / 42) * 1.7;
      const wx = x + Math.cos(wa) * 52;
      const wz = z + Math.sin(wa) * 52;
      const emerge = Math.sin((whaleCycle / 0.35) * Math.PI);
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
    this.scene.remove(this.fish,this.dolphins,this.turtles,this.whale,this.rain);
    this.fish.geometry.dispose(); (this.fish.material as THREE.Material).dispose();
    this.fish.dispose();
    this.dolphins.geometry.dispose(); (this.dolphins.material as THREE.Material).dispose();
    this.dolphins.dispose();
    this.turtles.geometry.dispose(); (this.turtles.material as THREE.Material).dispose();
    this.turtles.dispose();
    this.whale.geometry.dispose(); (this.whale.material as THREE.Material).dispose();
    this.rain.geometry.dispose(); (this.rain.material as THREE.Material).dispose();
  }
}
