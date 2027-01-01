import * as THREE from 'three';
import {DepthPyramid} from './DepthPyramid';
import type { IslandSpec } from '../world/ChunkLayout';

// At fraction t along the sight line, all rays to the bounding sphere fit
// into a ball of radius t*r. Test against inscribed terrain rings, never
// against the island's outer bounding box. Accounts for the 12-sided LOD.
export function behindIsland(eye:THREE.Vector3, point:THREE.Vector3, radius:number, land:IslandSpec):boolean {
  const x=point.x-eye.x, z=point.z-eye.z;
  const dx=land.x-eye.x, dz=land.z-eye.z;
  const lengthSq=x*x+z*z;
  if(lengthSq<9 || eye.y<0 || dx*dx+dz*dz<=land.radius**2)return false;
  const t=(dx*x+dz*z)/lengthSq;
  if(t<=0 || t>=1)return false;
  const top=eye.y+(point.y-eye.y+radius)*t;
  // Minimum biome heights at r=.30, .55, .72 respectively.
  const inner=land.size?(top<land.height*.11?.55:top<land.height*.33?.44:top<land.height*.68?.24:0):
    top<land.height*.15 ? .67 : top<land.height*.36 ? .52 : top<land.height*.69 ? .28 : 0;
  const margin=land.radius*inner-t*radius;
  return margin>0 && (dx-t*x)**2+(dz-t*z)**2<margin*margin;
}

/** Logical world coordinates, before RenderOrigin shifts the camera. */
export class Visibility {
  private readonly matrix=new THREE.Matrix4();
  private readonly frustum=new THREE.Frustum();
  private readonly test=new THREE.Sphere();
  readonly depth=new DepthPyramid();
  private pixels=0;
  private smallLimit=0;
  readonly eye=new THREE.Vector3();
  private readonly forward=new THREE.Vector3();
  private fogDepth=Infinity;
  land:IslandSpec|null=null;
  outside=0;
  occluded=0;

  small=0;
  shadowSkips=0;
  portalSkips=0;
  depthSkips=0;
  begin(camera:THREE.PerspectiveCamera, fogDensity:number,bufferHeight=0,low=false){
    camera.updateMatrixWorld();
    this.depth.begin(camera);
    this.pixels=bufferHeight*camera.projectionMatrix.elements[5];
    this.smallLimit=low?3:1.5;
    this.small=this.shadowSkips=this.portalSkips=this.depthSkips=0;
    this.eye.copy(camera.position);
    camera.getWorldDirection(this.forward);
    this.matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.matrix);
    // FogExp2 uses view depth. Less than 0.1% contribution beyond this plane.
    this.fogDepth=fogDensity>0 ? 2.64/fogDensity : Infinity;
    this.land=null;
    this.outside=0;
    this.occluded=0;
  }

  addIsland(land:IslandSpec){
    this.land=land;
    const dx=land.x-this.eye.x,dz=land.z-this.eye.z;
    const distance=Math.hypot(dx,dz);
    if(distance<=land.radius || this.eye.y<0 || distance>land.radius*4)return;
    // An inscribed section, entirely below the lowest biome profile.
    const scale=(land.size?.44:.52)*land.radius/distance;
    const x=dz*scale,z=-dx*scale;
    this.depth.wall(land.x-x,land.z-z,land.x+x,land.z+z,-1.3,land.height*(land.size?.32:.35));
  }

  // Use a swept sphere for the caster and the part of its shadow that
  // can touch the waves. A caster outside the camera can still contribute.
  private readonly sunSlope=new THREE.Vector2();
  private shadowRange=28;
  setShadowLight(light:THREE.DirectionalLight,low:boolean){
    const p=light.position, t=light.target.position;
    const h=Math.max(1,p.y-t.y);
    this.sunSlope.set((t.x-p.x)/h,(t.z-p.z)/h);
    this.shadowRange=low?16:28;
  }

  castsOnSea(p:THREE.Vector3,r:number){
    if(this.eye.distanceToSquared(p)>(this.shadowRange+r)**2){this.shadowSkips++;return false;}
    const half=Math.max(0,p.y+r+1.2)*.5;
    const dx=this.sunSlope.x*half,dz=this.sunSlope.y*half;
    const s=this.test;
    s.center.set(p.x+dx,p.y-half,p.z+dz);
    s.radius=r+Math.sqrt(dx*dx+dz*dz+half*half);
    if(this.frustum.intersectsSphere(s))return true;
    this.shadowSkips++;
    return false;
  }

  // Diameter in physical pixels, conservative at the near edge of the sphere.
  tiny(depth:number,radius:number){
    return this.pixels>0 && depth>8 && this.pixels*radius<this.smallLimit*(depth-radius);
  }

  visible(x:number,y:number,z:number,radius:number,terrainTest=false,detail=false):boolean{
    const s=this.test;
    s.center.set(x,y,z);
    s.radius=radius;
    const depth=(x-this.eye.x)*this.forward.x+(y-this.eye.y)*this.forward.y+(z-this.eye.z)*this.forward.z;
    if(depth-radius>this.fogDepth || !this.frustum.intersectsSphere(s)){
      this.outside++;
      return false;
    }
    if(detail && this.tiny(depth,radius)){this.small++;return false;}
    if(this.depth.hidden(s.center,radius)){
      this.depthSkips++;this.occluded++;return false;
    }
    if(terrainTest && this.land && behindIsland(this.eye,s.center,radius,this.land)){
      this.occluded++;
      return false;
    }
    return true;
  }
}
