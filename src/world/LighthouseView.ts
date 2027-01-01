import * as THREE from 'three';
import {combine} from '../render/DetailGeometry';
import type {LighthouseSite} from './LighthouseRoute';

// Só o alvo atual é mostrado. A torre acesa permanece no mundo ao terminar a rota.
export class LighthouseView {
  readonly group=new THREE.Group();
  private readonly marker=new THREE.Mesh(new THREE.OctahedronGeometry(.32),new THREE.MeshBasicMaterial({color:0xffdb68}));
  private readonly lamp=new THREE.Mesh(new THREE.CylinderGeometry(.48,.48,.88,10),new THREE.MeshBasicMaterial({color:0xffed9b}));
  private readonly models=new Map<string,THREE.Group>();

  constructor(){
    const dark=new THREE.MeshStandardMaterial({color:0x273f4a});
    const paint=new THREE.MeshStandardMaterial({color:0xe46328});
    const ivory=new THREE.MeshStandardMaterial({color:0xf6e4bb});
    const box=(w:number,h:number,d:number,y:number,x=0)=>new THREE.BoxGeometry(w,h,d).translate(x,y,0);
    const drum=(r:number,b:number,h:number,y:number)=>new THREE.CylinderGeometry(r,b,h,12).translate(0,y,0);
    const add=(ids:string[],...parts:THREE.Mesh[])=>{
      const group=new THREE.Group();
      group.add(...parts);
      this.group.add(group);
      for(const id of ids)this.models.set(id,group);
    };
    add(['farol_mala'],new THREE.Mesh(box(1.28,.68,.74,.32),paint),
      new THREE.Mesh(combine([box(.1,.73,.77,.32,-.44),box(.1,.73,.77,.32,.44),box(.45,.12,.2,.7)]),dark));
    add(['farol_fita'],new THREE.Mesh(combine([box(1.45,.86,.8,.37),box(.08,1.3,.08,1,-.61)]),dark),
      new THREE.Mesh(combine([drum(.21,.21,.94,0).rotateX(Math.PI/2).translate(-.29,.42,0),
        drum(.21,.21,.94,0).rotateX(Math.PI/2).translate(.29,.42,0)]),ivory));
    add(['farol_antena'],new THREE.Mesh(combine([drum(.07,.15,3.8,1.7),box(2,.09,.1,3.3),box(1.45,.09,.1,2.9)]),dark),
      new THREE.Mesh(box(.84,.96,.65,.52),paint));
    add(['farol_leste','farol_oeste'],new THREE.Mesh(combine([drum(.1,.2,1.7,.78),drum(.58,.55,.25,.12)]),dark),
      new THREE.Mesh(new THREE.TorusGeometry(.55,.09,6,18).translate(0,1.8,0),paint));
    add(['farol_luz'],new THREE.Mesh(combine([drum(.98,1.55,5.6,2.4),drum(1.38,1.25,.32,5.2)]),ivory),
      new THREE.Mesh(combine([drum(1.15,1.3,1.36,3.1),drum(.09,1.22,.94,6.7)]),paint),
      new THREE.Mesh(combine([drum(1.1,1.1,.2,5.44),drum(1,1,.16,6.28),box(.1,.85,.1,5.86,-.72),box(.1,.85,.1,5.86,.72)]),dark));
    this.lamp.position.y=5.87;
    this.group.add(this.marker,this.lamp);
    this.group.visible=false;
  }

  update(site:LighthouseSite|undefined,finished:boolean,x:number,z:number,time:number){
    this.group.visible=!!site&&Math.hypot(site.x-x,site.z-z)<105;
    if(!site||!this.group.visible)return;
    this.group.position.set(site.x,site.y,site.z);
    for(const m of this.models.values())m.visible=m===this.models.get(site.id);
    this.lamp.visible=finished;
    this.marker.visible=!finished;
    this.marker.rotation.y=time*1.7;
    const height=site.id==='farol_luz'?8:site.id==='farol_antena'?4.35:3;
    this.marker.position.y=height+Math.sin(time*2.6)*.17;
  }
}
