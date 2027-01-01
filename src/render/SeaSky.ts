import * as THREE from 'three';

// Seamless multi-scale noise. R stores cloud density, GB store the two
// slopes of the same field for water, A stores fine grain for sand and foam.
export function marineNoise(): THREE.DataTexture {
  const n = 128, pixels = new Uint8Array(n * n * 4);
  const heights = new Float32Array(n * n);
  let seed = 2089;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const smooth = (u: number) => u*u*(3-2*u);
  for (let size = 8; size <= n; size *= 2) {
    const cells = Float32Array.from({length: size*size}, random);
    const sample = (x:number, y:number) => cells[(y%size)*size + x%size];
    for (let j=0; j<n; j++) for (let i=0; i<n; i++) {
      const x=i*size/n, y=j*size/n, a=Math.floor(x), b=Math.floor(y);
      const u=smooth(x-a), v=smooth(y-b);
      const top=sample(a,b)*(1-u)+sample(a+1,b)*u;
      const bottom=sample(a,b+1)*(1-u)+sample(a+1,b+1)*u;
      heights[j*n+i] += (top*(1-v)+bottom*v) * .46 * (8/size)**.78;
    }
  }
  const h = (x:number,y:number) => heights[((y+n)%n)*n+(x+n)%n];
  const byte = (x:number) => Math.round(255 * THREE.MathUtils.clamp(x,0,1));
  for (let y=0; y<n; y++) for (let x=0; x<n; x++) {
    const k=(y*n+x)*4;
    pixels[k]=byte(h(x,y));
    pixels[k+1]=byte(.5+3.6*(h(x+1,y)-h(x-1,y)));
    pixels[k+2]=byte(.5+3.6*(h(x,y+1)-h(x,y-1)));
    pixels[k+3]=byte(random());
  }
  const map = new THREE.DataTexture(pixels,n,n);
  map.wrapS=map.wrapT=THREE.RepeatWrapping;
  map.generateMipmaps=true;
  map.magFilter=THREE.LinearFilter;
  map.minFilter=THREE.LinearMipmapLinearFilter;
  map.needsUpdate=true;
  return map;
}

export class SeaSky {
  readonly noise=marineNoise();
  private readonly uniforms={
    uField:{value:this.noise}, uHorizon:{value:new THREE.Color()},
    uSun:{value:new THREE.Vector3()}, uLight:{value:new THREE.Color()},
    uWind:{value:0}, uStorm:{value:0}, uDay:{value:1}, uMist:{value:0},
  };
  private readonly material=new THREE.ShaderMaterial({
    side:THREE.BackSide, depthWrite:false, uniforms:this.uniforms,
    vertexShader:`
      varying vec3 vRay;
      void main(){
        vRay=position;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        gl_Position.z=gl_Position.w;
      }`,
    fragmentShader:`
      varying vec3 vRay;
      uniform sampler2D uField;
      uniform vec3 uHorizon,uSun,uLight;
      uniform float uWind,uStorm,uDay,uMist;
      void main(){
        vec3 d=normalize(vRay);
        float up=max(0.,d.y);
        float clear=(1.-uMist*.82)*(1.-uStorm*.88);
        vec3 zenith=mix(vec3(.003,.009,.037),vec3(.022,.19,.49),uDay);
        vec3 sky=mix(uHorizon,zenith,(1.-exp(-up*3.8))*clear);
        float alignment=max(0.,dot(d,uSun));
        float halo=pow(alignment,13.)*.2+pow(alignment,210.)*.58;
        float disk=smoothstep(.99965,.99982,alignment);
        sky+=uLight*clear*(halo+disk*2.2)*(.46+.54*uDay);
        float sunset=(1.-smoothstep(.16,.48,uSun.y))*smoothstep(.04,.32,uDay);
        sky+=vec3(.63,.135,.012)*sunset*clear*pow(alignment,4.);
        vec2 cloudUV=d.xz/(up+.115)*.108+vec2(uWind,0.);
        float field=texture2D(uField,cloudUV).r*.73+
                    texture2D(uField,cloudUV*3.+vec2(0.,uWind)).r*.27;
        float cover=smoothstep(.49-uStorm*.18,.64-uStorm*.12,field);
        vec3 cloud=mix(uHorizon*.68,vec3(1.,.99,.96),smoothstep(.49,.68,field)*uDay);
        cloud=mix(cloud,vec3(.092,.133,.19),uStorm*.8);
        sky=mix(sky,cloud,cover*smoothstep(.012,.16,up)*.92);
        if(uDay<.4){
          vec2 cell=d.xz/(up+1.)*360.;
          float star=step(.993,texture2D(uField,(floor(cell)+.5)/128.,-8.).a);
          sky+=vec3(.82,.9,1.)*star*(1.-smoothstep(.01,.35,length(fract(cell)-.5)))
               *(1.-smoothstep(.0,.4,uDay))*(1.-cover)*clear*smoothstep(.05,.3,up);
        }
        gl_FragColor=vec4(sky,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  readonly mesh=new THREE.Mesh(new THREE.SphereGeometry(150,24,12),this.material);

  constructor(){
    this.mesh.frustumCulled=false;
    this.mesh.renderOrder=1000; // depth test discards pixels already covered by opaque objects
  }

  update(eye:THREE.Vector3, time:number, light:THREE.DirectionalLight,
         horizon:THREE.Color, day:number, storm:number, mist:boolean, underwater:boolean){
    this.mesh.visible=!underwater;
    this.mesh.position.copy(eye);
    const u=this.uniforms;
    u.uSun.value.subVectors(light.position,light.target.position).normalize();
    u.uLight.value.copy(light.color);
    u.uHorizon.value.copy(horizon);
    u.uDay.value=day;
    u.uWind.value=(time*.0017)%1;
    u.uStorm.value=storm;
    u.uMist.value=Number(mist);
  }

  dispose(){this.mesh.geometry.dispose();this.material.dispose();this.noise.dispose();}
}
