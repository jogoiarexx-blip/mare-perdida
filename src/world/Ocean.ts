import * as THREE from 'three';
import type { IslandSpec } from './ChunkLayout';
import { marineNoise } from '../render/SeaSky';

/**
 * Altura analítica determinística das ondas em metros, compartilhada entre simulação e render.
 */
export function getWaveHeight(x: number, z: number, timeSec: number, stormFactor = 0): number {
  const amp = 0.22 + stormFactor * 0.35;
  const w1 = Math.sin(x * 0.24 + timeSec * 1.15) * amp;
  const w2 = Math.cos(z * 0.19 - timeSec * 0.92) * (amp * 0.72);
  const w3 = Math.sin((x + z) * 0.42 + timeSec * 1.75) * (amp * 0.35);
  return w1 + w2 + w3;
}

export function getWaveNormal(x: number, z: number, timeSec: number, stormFactor = 0): THREE.Vector3 {
  const eps = 0.35;
  const hL = getWaveHeight(x - eps, z, timeSec, stormFactor);
  const hR = getWaveHeight(x + eps, z, timeSec, stormFactor);
  const hD = getWaveHeight(x, z - eps, timeSec, stormFactor);
  const hU = getWaveHeight(x, z + eps, timeSec, stormFactor);
  return new THREE.Vector3(hL - hR, 2 * eps, hD - hU).normalize();
}

/** Fases calculadas em double e reduzidas antes do envio à GPU.
 * Evita coordenadas enormes em Float32 e mantém continuidade entre centros.
 */
export function oceanPhases(x:number,z:number,t:number):[number,number,number,number,number]{
  const mod=(v:number)=>v%(Math.PI*2);
  return [mod(x*.24+t*1.15),mod(z*.19-t*.92),mod((x+z)*.42+t*1.75),mod(x*2.2+z*1.8-t*1.7),mod(x*.9-z*2.4+t*1.1)];
}
/** Mesma função de onda usada na física, avaliada na GPU para a superfície. */
export const SEA_WAVE_GLSL = `
uniform vec3 uSeaPhase;
uniform float uSeaStorm;
varying vec3 vSeaPosition;
vec3 seaWave(vec2 p) {
  float a = 0.22 + uSeaStorm * 0.35;
  float x = p.x * 0.24 + uSeaPhase.x;
  float z = p.y * 0.19 + uSeaPhase.y;
  float d = (p.x + p.y) * 0.42 + uSeaPhase.z;
  float shared = cos(d) * 0.42 * a * 0.35;
  return vec3(sin(x)*a + cos(z)*a*0.72 + sin(d)*a*0.35,
    cos(x)*0.24*a + shared, -sin(z)*0.19*a*0.72 + shared);
}
`;

export function oceanSegments(lowQuality: boolean): number {
  return lowQuality ? 52 : 84;
}

/** Superfície marítima: malha estática, movimento e normais analíticas no vertex shader.
 * A simulação continua independente da renderização; textura compartilhada com o céu, sem render target adicional.
 */
export class OceanRenderer {
  readonly mesh: THREE.Mesh;
  private readonly geometry: THREE.PlaneGeometry;
  private readonly material: THREE.MeshStandardMaterial;
  private readonly storm = { value: 0 };
  private readonly phase = {value:new THREE.Vector3()};
  private readonly ripplePhase = {value:new THREE.Vector2()};
  private readonly gridSnap: number;
  private readonly field: THREE.DataTexture;
  private readonly ownsField: boolean;
  private readonly drift={value:new THREE.Vector2()};
  private readonly coast={value:new THREE.Vector3()};
  private readonly solar={value:new THREE.Vector3()};
  private readonly bank={value:new THREE.Vector3()};
  private readonly sky={value:new THREE.Color(0x91c9e5)};

  constructor(private readonly lowQuality = false, field?: THREE.DataTexture) {

    this.field=field??marineNoise();
    this.ownsField=!field;
    const segments = oceanSegments(lowQuality);
    // Snap to a whole grid cell so that recentering does not resample the waves.
    this.gridSnap = lowQuality?3:2;
    this.geometry = new THREE.PlaneGeometry(220, 220, segments, segments);
    this.geometry.rotateX(-Math.PI / 2);
    // Keep the original ~2 m spacing near the player and widen only the
    // outer band, where the waves fade into the horizon.
    const pos=this.geometry.getAttribute('position');
    const inner=lowQuality?10:21;
    const outerStep=(110-inner*this.gridSnap)/(segments/2-inner);
    const remap=(v:number)=>{
      const k=Math.round(Math.abs(v)*segments/220);
      return Math.sign(v)*(Math.min(k,inner)*this.gridSnap+Math.max(0,k-inner)*outerStep);
    };
    for(let i=0;i<pos.count;i++)pos.setXYZ(i,remap(pos.getX(i)),0,remap(pos.getZ(i)));
    this.material = new THREE.MeshStandardMaterial({
      color: 0xffffff, roughness: 0.25, metalness: 0.02, side: THREE.DoubleSide,
    });
    this.material.customProgramCacheKey=()=>lowQuality?'sea-low':'sea-high';
    this.material.onBeforeCompile = shader => {
      shader.uniforms.uField={value:this.field};
      shader.uniforms.uDrift=this.drift;
      shader.uniforms.uBank=this.bank;
      shader.uniforms.uCoast=this.coast;
      shader.uniforms.uSolar=this.solar;
      shader.uniforms.uSky=this.sky;
      shader.uniforms.uSeaPhase = this.phase;
      shader.uniforms.uRipplePhase=this.ripplePhase;
      shader.uniforms.uSeaStorm = this.storm;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\n' + SEA_WAVE_GLSL)
        .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
          vec3 seaData = seaWave(position.xz);
          objectNormal = normalize(vec3(-seaData.y, 1.0, -seaData.z));`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          transformed.y += seaData.x;
          vSeaPosition = vec3(position.x, seaData.x, position.z);`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          uniform sampler2D uField;
          uniform vec2 uDrift;
          uniform vec3 uBank, uSky, uCoast, uSolar;
          uniform vec2 uRipplePhase;
          uniform float uSeaStorm;
          varying vec3 vSeaPosition;`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          float amp = 0.22 + uSeaStorm * 0.35;
          float crest = clamp(vSeaPosition.y / (amp * 2.07) * 0.5 + 0.5, 0.0, 1.0);
          float dist = length(vViewPosition);
          float detailFade = 1.0 - smoothstep(12.0, 68.0, dist);
          vec2 st=vSeaPosition.xz*(1./9.)+uDrift;
          vec4 waves=texture2D(uField,st);
          vec2 slope=waves.gb-.5;
          float lace=waves.r;
          ${lowQuality?'':`
          vec4 chop=texture2D(uField,vec2(st.y,-st.x)*3.+uRipplePhase*.15915494);
          slope+=vec2(-chop.b+.5,chop.g-.5)*.5;
          lace=waves.r*.62+chop.r*.38;`}
          vec2 bankDelta=vSeaPosition.xz-uBank.xy;
          float rim=uBank.z;
          ${lowQuality?'':`
          if(uCoast.x>0. && dot(bankDelta,bankDelta)<3600.){
            float a=atan(bankDelta.y,bankDelta.x+.00001);
            float f=.9+.067*sin(a*uCoast.x+uCoast.y)+.033*cos(a*3.-uCoast.y);
            rim*=1.+(f-1.)*.876+.01116*cos(a+uCoast.z);
          }`}
          float shore=length(bankDelta)-rim;
          float wash=shore+vSeaPosition.y*1.4+(.5-lace)*1.8;
          float shoal=(1.-smoothstep(-1.,9.,shore+lace*2.));
          float breaker=(1.-smoothstep(.12,2.35,abs(wash)));
          vec3 deep=mix(vec3(.003,.048,.114),vec3(.008,.265,.32),smoothstep(.07,.96,crest));
          vec3 seaColor=mix(deep,vec3(.045,.64,.51),shoal*.91);
          seaColor*=.84+lace*.3;
          float foam=smoothstep(.79-uSeaStorm*.1,.99,crest)*smoothstep(.52,.7,lace);
          foam=max(foam,breaker*smoothstep(.37,.62,lace));
          ${lowQuality?'':`
          float backwash=abs(wash-2.3-(waves.g-.5)*4.);
          foam=max(foam,.48*(1.-smoothstep(.04,.64,backwash))*smoothstep(.38,.7,lace));
          seaColor+=vec3(.03,.075,.055)*shoal*smoothstep(.62,.79,lace);`}
          seaColor=mix(seaColor,vec3(.8,.98,.96),foam*.91);
          diffuseColor.rgb *= gl_FrontFacing?seaColor:vec3(.06,.31,.37);`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          vec3 rippleNormal=mat3(viewMatrix)*vec3(slope.x,0.,slope.y);
          normal=normalize(normal+rippleNormal*faceDirection*(.17+uSeaStorm*.1)*detailFade);`)
        .replace('#include <opaque_fragment>', `
          float fresnel=pow(1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.),4.);
          float haze=smoothstep(56.,104.,dist);
          if(gl_FrontFacing){
            vec3 reflection=uSky*vec3(.58,.83,1.);
            outgoingLight=mix(outgoingLight,reflection,(.036+.59*fresnel)*(1.-foam));
            ${lowQuality?'':`
            vec3 sunDir=mat3(viewMatrix)*uSolar;
            float shine=max(0.,dot(reflect(-normalize(vViewPosition),normal),sunDir));
            outgoingLight+=vec3(1.,.82,.51)*pow(shine,86.)*(1.-uSeaStorm)*(.24+lace)*detailFade;`}
            outgoingLight=mix(outgoingLight,uSky,haze);
          }else{
            outgoingLight+=uSky*vec3(.3,.77,.84)*(.76-fresnel*.6)*(.7+lace*.6);
          }
          #include <opaque_fragment>`);
    };
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.receiveShadow = true;
    // Draw opaque boats and land before shading the ocean. Keep both
    // faces at the water line, where the viewer can see under a crest.
    this.mesh.renderOrder=5;
    // A superfície se desloca na GPU; sua AABB em CPU permanece plana.
    this.geometry.computeBoundingSphere();
    if (this.geometry.boundingSphere) this.geometry.boundingSphere.radius += 2;
  }

  update(centerX: number, centerZ: number, timeSec: number, stormFactor: number, horizon?: THREE.Color, island?: IslandSpec|null,sun?:THREE.DirectionalLight): void {
    const x = Math.round(centerX / this.gridSnap) * this.gridSnap;
    const z = Math.round(centerZ / this.gridSnap) * this.gridSnap;
    this.mesh.position.set(x, 0, z);
    const [a,b,c]=oceanPhases(x,z,timeSec);
    this.phase.value.set(a,b,c);
    // st already includes the snapped origin. Apply only time to the second layer.
    this.ripplePhase.value.set((-timeSec*.37)%(2*Math.PI),(timeSec*.49)%(2*Math.PI));
    this.storm.value = stormFactor;
    this.drift.value.set((x/9+timeSec*.027)%1,(z/9-timeSec*.019)%1);
    if(horizon)this.sky.value.copy(horizon);
    if(sun)this.solar.value.subVectors(sun.position,sun.target.position).normalize().multiplyScalar(Math.min(1,sun.intensity));
    this.coast.value.set(island?.size?2+island.seed%4:0,((island?.seed??0)%360)*Math.PI/180,(island?.seed??0)%17);
    // Fade to open ocean when the nearest island is outside the visible bank.
    if(island && Math.hypot(island.x-x,island.z-z)<140){
      this.bank.value.set(island.x-x,island.z-z,island.radius*(island.size?(this.lowQuality?.80:.876):island.id==='island:0:-1'?.88:.84));
    }else this.bank.value.set(0,0,-100);
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    if(this.ownsField)this.field.dispose();
  }
}
