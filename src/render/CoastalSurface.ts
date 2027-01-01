import * as THREE from 'three';

// Both terrain materials reuse the sky texture. Local coordinates stay
// stable through origin shifts. 64 m seabed tiles span whole UV periods.
export function coastalSurface(material:THREE.MeshStandardMaterial, field:THREE.DataTexture,
                               tide?:{value:number}){
  material.customProgramCacheKey=()=>tide?'seabed-ripples':'island-sand';
  material.onBeforeCompile=shader=>{
    shader.uniforms.uField={value:field};
    if(tide)shader.uniforms.uTide=tide;
    shader.vertexShader=shader.vertexShader
      .replace('#include <common>',`#include <common>
        varying vec3 vGround;`)
      .replace('#include <begin_vertex>',`#include <begin_vertex>
        vGround=position;`);
    shader.fragmentShader=shader.fragmentShader
      .replace('#include <common>',`#include <common>
        uniform sampler2D uField;
        uniform float uTide;
        varying vec3 vGround;`)
      .replace('#include <color_fragment>',`#include <color_fragment>
        vec2 uvGround=vGround.xz*.125;
        vec4 grain=texture2D(uField,uvGround);
        float fine=texture2D(uField,uvGround*5.).r;
        diffuseColor.rgb*=.58+.51*grain.r+.25*fine+.10*grain.a;
        ${tide?`
          vec2 flow=vec2(uTide,-uTide);
          float a=texture2D(uField,uvGround+flow).r;
          float b=texture2D(uField,uvGround.yx-flow*.5).r;
          float caustic=1.-smoothstep(.0,.065,abs(a+b-1.04));
          diffuseColor.rgb*=vec3(.68,1.,1.06)+vec3(.26,.48,.53)*caustic*smoothstep(-18.,-5.,vGround.y);
        `:`
          float wet=1.-smoothstep(.04,.46,vGround.y+.21*(grain.r-.5));
          diffuseColor.rgb*=mix(vec3(1.),vec3(.51,.66,.72),wet);
          float greens=smoothstep(.98,2.6,vGround.y+.7*(grain.r-.5));
          diffuseColor.rgb*=mix(vec3(1.),vec3(.72,1.16,.83),greens);
        `}`);
  };
}
