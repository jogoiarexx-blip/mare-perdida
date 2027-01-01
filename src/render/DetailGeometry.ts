import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Uma única geometria por material: mais detalhe sem multiplicar chamadas de desenho.
export function combine(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const compatible = parts.map(p => p.index ? p.toNonIndexed() : p);
  const result = mergeGeometries(compatible);
  for (const p of new Set([...parts, ...compatible])) p.dispose();
  if (!result) throw new Error('Geometrias incompatíveis');
  result.computeBoundingSphere();
  return result;
}
function box(w: number, h: number, d: number, x: number, y: number, z: number) {
  return new THREE.BoxGeometry(w,h,d).translate(x,y,z);
}
function oval(rx: number, ry: number, rz: number, x: number, y: number, z: number, segments = 12) {
  return new THREE.SphereGeometry(1,segments,8).scale(rx,ry,rz).translate(x,y,z);
}
function fin(points: number[][], thickness: number, angle: number, x: number, y: number, z: number) {
  const shape = new THREE.Shape();
  shape.moveTo(points[0][0],points[0][1]);
  for (const p of points.slice(1)) shape.lineTo(p[0],p[1]);
  shape.closePath();
  return new THREE.ExtrudeGeometry(shape,{depth:thickness,bevelEnabled:false,steps:1})
    .translate(0,0,-thickness/2).rotateY(angle).translate(x,y,z);
}
export function sharkBody(): THREE.BufferGeometry {
  const profile = [[0,-1.52],[.16,-1.42],[.33,-1.05],[.47,-.45],[.47,.15],[.37,.65],[.19,1.2],[.09,1.48],[0,1.57]]
    .map(([r,y])=>new THREE.Vector2(r,y));
  const body = new THREE.LatheGeometry(profile,16).rotateX(Math.PI/2).scale(1,.72,1).translate(0,-.12,0);
  const g=combine([body,
    fin([[-.42,0],[.27,.83],[.37,0]],.10,-Math.PI/2,0,.12,.02),
    fin([[0,0],[.73,-.22],[.35,.09]],.07,0,.25,-.24,.18),
    fin([[0,0],[-.73,-.22],[-.35,.09]],.07,0,-.25,-.24,.18)]);
  const p=g.getAttribute('position'),data=new Float32Array(p.count*3);
  const steel=new THREE.Color(0x557488),back=new THREE.Color(0x203644),belly=new THREE.Color(0xd3e3df);
  for(let i=0;i<p.count;i++){
    const y=p.getY(i),z=p.getZ(i);
    const c=steel.clone().lerp(back,Math.min(1,Math.max(0,y+.22)*2.1));
    c.lerp(belly,THREE.MathUtils.clamp((-.19-y+.032*Math.sin(z*8))*9,0,1));
    c.toArray(data,i*3);
  }
  g.setAttribute('color',new THREE.BufferAttribute(data,3));
  return g;
}
export function sharkTail(): THREE.BufferGeometry {
  return combine([fin([[-.2,0],[.45,.73],[.24,.09]],.075,-Math.PI/2,0,0,0),
    fin([[-.18,.035],[.2,.092],[.42,-.48]],.07,-Math.PI/2,0,0,0)]);
}
export function sharkBelly(): THREE.BufferGeometry {
  return oval(.35,.12,1.15,0,-.36,-.1,16);
}
export function sharkEyes(): THREE.BufferGeometry {
  return combine([oval(.06,.055,.06,-.33,-.07,-.95,8),oval(.06,.055,.06,.33,-.07,-.95,8)]);
}
/** Madeira com cinco tons individuais, ainda agrupada em uma única geometria. */
export function plankDeck(): THREE.BufferGeometry {
  const pieces: THREE.BufferGeometry[]=[];
  const shades=[.87,1,.94,.79,.96];
  const tint=(g:THREE.BufferGeometry,shade:number)=>{
    const count=g.getAttribute('position').count;
    const colors=new Float32Array(count*3);
    colors.fill(shade);
    g.setAttribute('color',new THREE.BufferAttribute(colors,3));
    return g;
  };
  for(let i=0;i<5;i++) pieces.push(tint(box(.182,.15,.96,(i-2)*.194,.035,0),shades[i]));
  for(const z of [-.32,.32]) pieces.push(tint(box(.96,.08,.13,0,-.075,z),.72));
  return combine(pieces);
}

/** Textura procedural compartilhada (16 KiB RGBA, sem arquivos externos). */
export function weatheredWoodTexture():THREE.DataTexture {
  const size=64,data=new Uint8Array(size*size*4);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const u=x/size,v=y/size;
    const grain=Math.sin(2*Math.PI*(u*9+.22*Math.sin(v*2*Math.PI)));
    const fine=Math.sin(2*Math.PI*(u*21+.12*Math.cos(v*4*Math.PI)));
    const knot=Math.exp(-((u-.64)**2*160+(v-.42)**2*38));
    // Baked edge darkening, worn bevel and two inset fasteners per plank.
    const edge=Math.min(u,1-u,v*4,(1-v)*4);
    const bevel=edge<.022?-56:edge<.051?25:0;
    const nail=Math.hypot(u-.5,(Math.min(v,1-v)-.16)*4.8);
    const hardware=nail<.055?-123:nail<.085?-48:0;
    const tone=Math.round(THREE.MathUtils.clamp(222+grain*15+fine*8-knot*31+bevel+hardware,58,252));
    const i=(y*size+x)*4;data[i]=tone;data[i+1]=Math.round(tone*.98);data[i+2]=Math.round(tone*.93);data[i+3]=255;
  }
  const t=new THREE.DataTexture(data,size,size,THREE.RGBAFormat);
  t.colorSpace=THREE.SRGBColorSpace;
  t.wrapS=t.wrapT=THREE.RepeatWrapping;
  t.magFilter=THREE.LinearFilter;t.minFilter=THREE.LinearMipmapLinearFilter;
  t.generateMipmaps=true;t.needsUpdate=true;
  return t;
}
export function survivorClothing(): THREE.BufferGeometry {
  const torso=oval(.25,.32,.16,0,1.12,0);
  const hips=oval(.21,.14,.15,0,.79,0);
  return combine([torso,hips]);
}
export function survivorLeg(): THREE.BufferGeometry {
  return combine([oval(.095,.31,.105,0,-.27,0,10),box(.19,.15,.28,0,-.56,-.055)]);
}
export function survivorArm(): THREE.BufferGeometry {
  return combine([oval(.085,.20,.085,0,-.18,0,10),oval(.07,.16,.07,0,-.45,0,10)]);
}
export function survivorHead(): THREE.BufferGeometry {
  return combine([oval(.18,.22,.18,0,1.55,0),oval(.045,.07,.065,-.17,1.54,0,8),oval(.045,.07,.065,.17,1.54,0,8)]);
}
export function survivorVest(): THREE.BufferGeometry {
  return combine([box(.12,.42,.08,-.13,1.12,-.145),box(.12,.42,.08,.13,1.12,-.145),box(.40,.07,.32,0,.96,0),box(.32,.34,.12,0,1.12,.19)]);
}

/** Moldura metálica visível por cima do convés (topo da madeira em y=0,19).
 * Aros e rebites agrupados em uma geometria compartilhada, sem novos draw calls por peça.
 */
export function reinforcedDeckFrame(): THREE.BufferGeometry {
  const rails: THREE.BufferGeometry[] = [];
  for (const sign of [-1,1]) {
    rails.push(box(.98,.19,.095,0,.12,sign*.445));
    rails.push(box(.095,.19,.79,sign*.445,.12,0));
    for(const along of [-.27,0,.27]) {
      rails.push(new THREE.CylinderGeometry(.024,.024,.018,6).translate(along,.224,sign*.445));
      rails.push(new THREE.CylinderGeometry(.024,.024,.018,6).translate(sign*.445,.224,along));
    }
  }
  // Uma única malha com cor de vértice para distinguir aço e cabeças dos rebites.
  const colors = [new THREE.Color(0xaabdc8),new THREE.Color(0xe9eef0)];
  for (let i=0;i<rails.length;i++){
    const geo=rails[i], color=colors[i%8<2?0:1];
    const count=geo.getAttribute('position').count;
    const values=new Float32Array(count*3);
    for(let j=0;j<count;j++) color.toArray(values,j*3);
    geo.setAttribute('color',new THREE.BufferAttribute(values,3));
  }
  return combine(rails);
}

/** Acessórios de sobrevivência unidos por material. */
export function survivorGear():THREE.BufferGeometry {
  return combine([
    box(.32,.075,.29,0,.87,0),
    box(.075,.34,.055,-.13,1.15,-.20),box(.075,.34,.055,.13,1.15,-.20),
    box(.08,.08,.035,0,1.02,-.21),box(.30,.08,.24,0,1.71,0),
    box(.23,.24,.12,0,1.13,.23),
  ]);
}
export function survivorGlove():THREE.BufferGeometry {
  return oval(.071,.085,.072,0,-.58,0,8);
}
export function sharkGills():THREE.BufferGeometry {
  const pieces:THREE.BufferGeometry[]=[];
  for(const side of [-1,1])for(let i=0;i<4;i++)
    pieces.push(box(.019,.175,.029,side*(.461-i*.018),-.118,-.48-i*.078));
  return combine(pieces);
}
