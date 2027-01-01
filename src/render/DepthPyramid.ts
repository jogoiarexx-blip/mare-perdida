import * as THREE from 'three';

// Software Hi-Z for a few large, known opaque faces. No WebGL readback,
// previous frame or depth texture. An untouched cell always means "visible".
const W=32,H=16;
export class DepthPyramid {
  private readonly levels=[new Float32Array(W*H),new Float32Array(W*H/4),new Float32Array(W*H/16)];
  private readonly corners=Array.from({length:4},()=>new THREE.Vector3());
  private readonly view=new THREE.Matrix4();
  private readonly center=new THREE.Vector3();
  private sx=1;
  private sy=1;
  private near=.1;
  private active=false;
  private dirty=false;

  begin(camera:THREE.PerspectiveCamera){
    this.active=false;
    this.dirty=false;
    this.view.copy(camera.matrixWorldInverse);
    this.sx=camera.projectionMatrix.elements[0]*W*.5;
    this.sy=camera.projectionMatrix.elements[5]*H*.5;
    this.near=camera.near;
  }

  // Vertical rectangle from (x,z) to (endX,endZ). Reject any near-plane
  // crossing rather than approximating its clipped polygon.
  wall(x:number,z:number,endX:number,endZ:number,bottom:number,top:number){
    const p=this.corners;
    p[0].set(x,bottom,z);p[1].set(endX,bottom,endZ);
    p[2].set(endX,top,endZ);p[3].set(x,top,z);
    let minX=W,minY=H,maxX=0,maxY=0,far=0;
    for(const v of p){
      v.applyMatrix4(this.view);
      const depth=-v.z;
      if(depth<=this.near)return;
      v.x=W*.5+this.sx*v.x/depth;
      v.y=H*.5+this.sy*v.y/depth;
      far=Math.max(far,depth);
      minX=Math.min(minX,v.x);minY=Math.min(minY,v.y);
      maxX=Math.max(maxX,v.x);maxY=Math.max(maxY,v.y);
    }
    const left=Math.max(0,Math.ceil(minX)),right=Math.min(W,Math.floor(maxX));
    const low=Math.max(0,Math.ceil(minY)),high=Math.min(H,Math.floor(maxY));
    if(left>=right||low>=high)return;
    const sign=Math.sign((p[1].x-p[0].x)*(p[2].y-p[0].y)-(p[1].y-p[0].y)*(p[2].x-p[0].x));
    const base=this.levels[0];
    for(let j=low;j<high;j++)for(let i=left;i<right;i++){
      // The least-covered corner of this cell must be inside every edge.
      let inside=true;
      for(let k=0;k<4;k++){
        const a=p[k],b=p[(k+1)%4];
        const nx=(a.y-b.y)*sign,ny=(b.x-a.x)*sign;
        if(nx*(i+(nx<0?1:0)-a.x)+ny*(j+(ny<0?1:0)-a.y)<=1e-6){inside=false;break;}
      }
      if(!inside)continue;
      if(!this.active){base.fill(Infinity);this.active=true;}
      base[j*W+i]=Math.min(base[j*W+i],far+.01);
      this.dirty=true;
    }
  }

  private build(){
    for(let l=1;l<this.levels.length;l++){
      const prev=this.levels[l-1],next=this.levels[l],stride=W>>(l-1);
      for(let i=0;i<next.length;i++){
        const at=2*i+Math.floor(i/(stride/2))*stride;
        next[i]=Math.max(prev[at],prev[at+1],prev[at+stride],prev[at+stride+1]);
      }
    }
    this.dirty=false;
  }

  hidden(point:THREE.Vector3,r:number){
    if(!this.active)return false;
    const c=this.center.copy(point).applyMatrix4(this.view);
    const near=-c.z-r,far=-c.z+r;
    if(near<=this.near)return false;
    // Project a camera-aligned box enclosing the complete sphere.
    const x0=W/2+this.sx*(c.x-r)/(c.x<r?near:far);
    const y0=H/2+this.sy*(c.y-r)/(c.y<r?near:far);
    const x1=W/2+this.sx*(c.x+r)/(c.x>-r?near:far);
    const y1=H/2+this.sy*(c.y+r)/(c.y>-r?near:far);
    if(x0<0||y0<0||x1>=W||y1>=H)return false;
    const span=Math.max(x1-x0,y1-y0);
    const level=span>=4?2:span>=2?1:0;
    if(level && this.dirty)this.build();
    const cells=this.levels[level];
    for(let y=y0>>level;y<=(y1>>level);y++)for(let x=x0>>level;x<=(x1>>level);x++){
      if(cells[y*(W>>level)+x]>=near)return false;
    }
    return true;
  }
}
