import {describe,it,expect} from 'vitest';
import * as THREE from 'three';
import {behindIsland,Visibility} from '../../src/render/Visibility';
import {islandForChunk} from '../../src/world/ChunkLayout';
import {DiveWorld,throughWreckPortal} from '../../src/world/DiveWorld';
import {diveNodes} from '../../src/world/DiveLayout';
import {SectorManager} from '../../src/world/SectorManager';
import {OceanRenderer} from '../../src/world/Ocean';
import {SeaSky} from '../../src/render/SeaSky';

describe('Visibilidade e custo da cena marítima',()=>{
  it('oculta somente volumes inteiros atrás do relevo',()=>{
    const spec=islandForChunk(2089,0,-1)!;
    const eye=new THREE.Vector3(40,2,-30);
    expect(behindIsland(eye,new THREE.Vector3(40,0,-104),.85,spec)).toBe(true);
    expect(behindIsland(eye,new THREE.Vector3(40,0,-40),.85,spec)).toBe(false);
    expect(behindIsland(eye,new THREE.Vector3(40,7,-104),.85,spec)).toBe(false);
    expect(behindIsland(eye,new THREE.Vector3(70,0,-104),.85,spec)).toBe(false);
    expect(behindIsland(eye,new THREE.Vector3(40,0,-104),8,spec)).toBe(false);
  });

  it('recalcula o campo de visão e respeita o limite da névoa em profundidade',()=>{
    const camera=new THREE.PerspectiveCamera(70,1,.1,240),view=new Visibility();
    camera.position.set(1000000,0,-2000000);
    view.begin(camera,.075);
    expect(view.visible(1000000,0,-2000020,1)).toBe(true);
    expect(view.visible(1000000,0,-2000040,1)).toBe(false);
    expect(view.visible(1000000,0,-2000040,6)).toBe(true);
    camera.rotateY(Math.PI);
    view.begin(camera,.075);
    expect(view.visible(1000000,0,-2000020,1)).toBe(false);
    expect(view.visible(1000000,0,-1999980,1)).toBe(true);
  });

  it('não perde coletas quando a superfície oculta o fundo',()=>{
    const d=new DiveWorld(7,true),view=new Visibility();
    const camera=new THREE.PerspectiveCamera(70,1,.1,240);
    d.update(0,0,true,9);
    view.begin(camera,.075);
    d.prepareView(view,false);
    expect(d.group.visible).toBe(false);
    expect(view.occluded).toBe(9);
    const n=diveNodes(7,0,0)[0];
    expect(d.collect(n.id)).toBe(true);
    d.prepareView(view,true);
    expect(d.group.visible).toBe(true);
    expect(d.group.children.some(c=>c.visible)).toBe(true);
    expect(d.loadedCount).toBe(9);
    expect(d.collect(n.id)).toBe(false);
    d.dispose();
  });

  it('agrupa detritos sem perder precisão, duplicar instâncias ou alterar a réplica',()=>{
    const sector=new SectorManager(7),view=new Visibility();
    const camera=new THREE.PerspectiveCamera(70,1,.1,240);
    camera.position.set(2000000,1,0);
    const floats=Array.from({length:34},(_,i)=>({
      id:'flt_'+i,kind:'madeira' as const,x:2000000.125,z:-8-i,rotY:0
    }));
    sector.applyFloatViews(floats,0,0);
    view.begin(camera,.01);
    sector.prepareView(view,false);
    const batch=sector.group.getObjectByName('flotsam-madeira') as THREE.InstancedMesh;
    expect(batch.count).toBe(34);
    const m=new THREE.Matrix4();
    batch.getMatrixAt(0,m);
    expect(batch.position.x+m.elements[12]).toBe(floats[0].x);
    camera.rotateY(Math.PI);
    view.begin(camera,.01);
    sector.prepareView(view,false);
    expect(batch.visible).toBe(false);
    expect(sector.floatViews()).toHaveLength(34);
    sector.removeFlotsam(floats[0].id);
    camera.rotateY(Math.PI);
    view.begin(camera,.01);
    sector.prepareView(view,false);
    expect(batch.visible).toBe(true);
    expect(batch.count).toBe(33);
    sector.dispose();
  });

  it('respeita a cobertura integral e limpa todos os níveis de Hi-Z a cada quadro',()=>{
    const camera=new THREE.PerspectiveCamera(90,2,.1,240),view=new Visibility();
    view.begin(camera,.01);
    view.depth.wall(-9,-5,9,-5,-4.8,4.8);
    expect(view.visible(0,0,-20,.2)).toBe(false);
    expect(view.visible(0,0,-20,3)).toBe(false);
    expect(view.visible(0,0,-20,5)).toBe(false);
    expect(view.depthSkips).toBe(3);
    expect(view.visible(0,0,-4,.5)).toBe(true);
    expect(view.visible(0,0,-6,1.2)).toBe(true);
    expect(view.visible(0,18,-20,2)).toBe(true);
    view.begin(camera,.01);
    expect(view.visible(0,0,-20,5)).toBe(true);
    view.depth.wall(-1,1,1,-1,-1,1);
    expect(view.visible(0,0,-20,.2)).toBe(true);
  });

  it('preserva as duas entradas do naufrágio e o interior',()=>{
    const room={x:100,y:-7,z:-20};
    for(const sign of [-1,1]){
      expect(throughWreckPortal(new THREE.Vector3(100,-6,-20+sign*9),room)).toBe(true);
      expect(throughWreckPortal(new THREE.Vector3(100+sign*6,-6,-20),room)).toBe(false);
    }
    expect(throughWreckPortal(new THREE.Vector3(100,-6,-19),room)).toBe(true);
    expect(throughWreckPortal(new THREE.Vector3(100,-2,-19),room)).toBe(false);
  });

  it('descarta detalhes por pixels e restaura ao aproximar ou usar zoom',()=>{
    const camera=new THREE.PerspectiveCamera(75,1,.1,240),view=new Visibility();
    view.begin(camera,.01,340,true);
    expect(view.visible(0,0,-80,.4,false,true)).toBe(false);
    expect(view.small).toBe(1);
    expect(view.visible(0,0,-80,.4)).toBe(true);
    expect(view.visible(0,0,-5,.4,false,true)).toBe(true);
    camera.fov=20;
    camera.updateProjectionMatrix();
    view.begin(camera,.01,340,true);
    expect(view.visible(0,0,-80,.4,false,true)).toBe(true);
  });

  it('mantém sombras que entram na tela e exclui as distantes',()=>{
    const camera=new THREE.PerspectiveCamera(60,1,.1,240),view=new Visibility();
    const sun=new THREE.DirectionalLight();
    sun.position.set(10,10,0);
    view.begin(camera,.01,720);
    view.setShadowLight(sun,false);
    expect(view.castsOnSea(new THREE.Vector3(7,2,-10),.5)).toBe(true);
    expect(view.castsOnSea(new THREE.Vector3(0,0,16),.5)).toBe(false);
    expect(view.castsOnSea(new THREE.Vector3(0,0,-40),.5)).toBe(false);
    expect(view.shadowSkips).toBe(2);
  });

  it('mantém o horizonte e compartilha a textura ao trocar de perfil',()=>{
    const sky=new SeaSky();
    let disposed=0;
    sky.noise.addEventListener('dispose',()=>{ disposed++; });
    for(const low of [false,true]){
      const ocean=new OceanRenderer(low,sky.noise);
      const geometry=ocean.mesh.geometry;
      geometry.computeBoundingBox();
      expect(geometry.boundingBox!.max.x).toBeCloseTo(110);
      expect(geometry.boundingBox!.min.z).toBeCloseTo(-110);
      expect(geometry.index!.count/3).toBeLessThan(low?5500:14500);
      ocean.dispose();
      expect(disposed).toBe(0);
    }
    sky.dispose();
    expect(disposed).toBe(1);
  });
});
