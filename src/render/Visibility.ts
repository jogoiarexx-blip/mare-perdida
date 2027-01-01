import * as THREE from 'three';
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
  const inner=top<land.height*.15 ? .67 : top<land.height*.36 ? .52 : top<land.height*.69 ? .28 : 0;
  const margin=land.radius*inner-t*radius;
  return margin>0 && (dx-t*x)**2+(dz-t*z)**2<margin*margin;
}

/** Logical world coordinates, before RenderOrigin shifts the camera. */
export class Visibility {
  private readonly matrix=new THREE.Matrix4();
  private readonly frustum=new THREE.Frustum();
  private readonly test=new THREE.Sphere();
  private readonly eye=new THREE.Vector3();
  private readonly forward=new THREE.Vector3();
  private fogDepth=Infinity;
  land:IslandSpec|null=null;
  outside=0;
  occluded=0;

  begin(camera:THREE.PerspectiveCamera, fogDensity:number){
    camera.updateMatrixWorld();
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

  visible(x:number,y:number,z:number,radius:number,terrainTest=false):boolean{
    const s=this.test;
    s.center.set(x,y,z);
    s.radius=radius;
    const depth=(x-this.eye.x)*this.forward.x+(y-this.eye.y)*this.forward.y+(z-this.eye.z)*this.forward.z;
    if(depth-radius>this.fogDepth || !this.frustum.intersectsSphere(s)){
      this.outside++;
      return false;
    }
    if(terrainTest && this.land && behindIsland(this.eye,s.center,radius,this.land)){
      this.occluded++;
      return false;
    }
    return true;
  }
}
