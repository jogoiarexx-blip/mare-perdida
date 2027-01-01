import type {Visibility} from '../render/Visibility';
import * as THREE from 'three';
import { SeededRng } from '../core/SeededRng';
import { combine } from '../render/DetailGeometry';
import { chunkAt, chunkKey, CHUNK_SIZE, islandForChunk } from './ChunkLayout';
import { getWaveHeight } from './Ocean';

export type MaritimeLandmarkKind =
  | 'navio_abandonado'
  | 'plataforma_petrolifera'
  | 'estacao_cientifica'
  | 'farol_abandonado'
  | 'cidade_submersa';

export interface MaritimeLandmarkSpec {
  id: string;
  kind: MaritimeLandmarkKind;
  label: string;
  x: number;
  z: number;
  radius: number;
  rotY: number;
}

const LANDMARK_LABELS: Record<MaritimeLandmarkKind, string> = {
  navio_abandonado: 'Navio Abandonado',
  plataforma_petrolifera: 'Plataforma Petrolífera',
  estacao_cientifica: 'Estação Científica',
  farol_abandonado: 'Farol Abandonado',
  cidade_submersa: 'Ruínas Submersas',
};

const LANDMARK_KINDS: MaritimeLandmarkKind[] = [
  'navio_abandonado',
  'plataforma_petrolifera',
  'estacao_cientifica',
  'farol_abandonado',
  'cidade_submersa',
];

export function landmarkForSector(seed: number, cx: number, cz: number,archipelago=false): MaritimeLandmarkSpec | null {
  if ((cx === 0 && cz === 0) || islandForChunk(seed, cx, cz,archipelago) !== null) return null;
  const rng = new SeededRng(`${seed}:landmark:v1:${cx}:${cz}`);
  if (rng.next() > 0.34) return null;
  const kind = LANDMARK_KINDS[Math.floor(rng.next() * LANDMARK_KINDS.length)];
  const x = (cx + 0.5) * CHUNK_SIZE + rng.range(-26, 26);
  const z = (cz + 0.5) * CHUNK_SIZE + rng.range(-26, 26);
  const radius = kind === 'plataforma_petrolifera' || kind === 'cidade_submersa' ? 6.5 : 4.8;
  return {
    id: `lm:${cx}:${cz}`,
    kind,
    label: LANDMARK_LABELS[kind],
    x,
    z,
    radius,
    rotY: rng.range(0, Math.PI * 2),
  };
}

/**
 * Gerencia estruturas marítimas no oceano com geometrias compartilhadas,
 * streaming por proximidade (até 4 ativas) e descarte automático.
 */
export class MaritimeLandmarkManager {
  readonly group = new THREE.Group();
  private readonly loaded = new Map<string, { spec: MaritimeLandmarkSpec; mesh: THREE.Mesh }>();
  private readonly geos = new Map<MaritimeLandmarkKind, THREE.BufferGeometry>();
  private readonly mats = new Map<MaritimeLandmarkKind, THREE.MeshStandardMaterial>();
  private seed: number;
  private archipelago=false;
  private readonly nearby:MaritimeLandmarkSpec[]=[];
  private cachedX=Infinity;
  private cachedZ=Infinity;

  constructor(seed: number) {
    this.seed = seed;
    this.initAssets();
  }

  private initAssets(): void {
    this.geos.set(
      'navio_abandonado',
      combine([
        new THREE.BoxGeometry(3.4, 1.8, 9.2).translate(0, 0.5, 0),
        new THREE.BoxGeometry(2.8, 1.5, 3.0).translate(0, 2.0, -1.8),
        new THREE.CylinderGeometry(0.14, 0.2, 5.2, 7).translate(0, 3.2, 1.5),
      ])
    );
    this.geos.set(
      'plataforma_petrolifera',
      combine([
        ...[-2.8, 2.8].flatMap((x) =>
          [-2.8, 2.8].map((z) => new THREE.CylinderGeometry(0.28, 0.35, 8.0, 6).translate(x, 1.0, z))
        ),
        new THREE.BoxGeometry(7.2, 0.7, 7.2).translate(0, 4.4, 0),
        new THREE.BoxGeometry(2.6, 2.2, 2.6).translate(-1.2, 5.8, -1.0),
        new THREE.ConeGeometry(0.9, 4.5, 4).translate(1.8, 6.8, 1.2),
      ])
    );
    this.geos.set(
      'estacao_cientifica',
      combine([
        new THREE.CylinderGeometry(3.4, 3.8, 1.4, 10).translate(0, 0.5, 0),
        new THREE.SphereGeometry(2.3, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.5).translate(0, 1.2, 0),
        new THREE.BoxGeometry(4.2, 0.14, 1.6).rotateX(0.3).translate(2.5, 2.2, 0),
      ])
    );
    this.geos.set(
      'farol_abandonado',
      combine([
        new THREE.CylinderGeometry(2.8, 3.4, 1.2, 8).translate(0, 0.4, 0),
        new THREE.CylinderGeometry(0.9, 1.6, 8.2, 8).translate(0, 4.8, 0),
        new THREE.CylinderGeometry(1.1, 1.1, 1.1, 8).translate(0, 9.2, 0),
        new THREE.ConeGeometry(1.3, 1.1, 8).translate(0, 10.2, 0),
      ])
    );
    this.geos.set(
      'cidade_submersa',
      combine([
        new THREE.BoxGeometry(2.6, 5.2, 2.6).translate(-2.4, 1.2, -1.5),
        new THREE.BoxGeometry(3.2, 3.6, 2.8).translate(2.2, 0.4, 1.8),
        new THREE.BoxGeometry(2.0, 6.8, 2.0).translate(0.4, 1.9, -2.6),
        new THREE.BoxGeometry(4.5, 0.6, 1.4).rotateZ(0.15).translate(-0.4, 0.5, 2.2),
      ])
    );

    this.mats.set('navio_abandonado', new THREE.MeshStandardMaterial({ color: 0x6b4c3d, roughness: 0.9 }));
    this.mats.set('plataforma_petrolifera', new THREE.MeshStandardMaterial({ color: 0x6f7c85, metalness: 0.4, roughness: 0.65 }));
    this.mats.set('estacao_cientifica', new THREE.MeshStandardMaterial({ color: 0xc5d6dd, roughness: 0.5 }));
    this.mats.set('farol_abandonado', new THREE.MeshStandardMaterial({ color: 0xd9cfc0, roughness: 0.75 }));
    this.mats.set('cidade_submersa', new THREE.MeshStandardMaterial({ color: 0x62736d, roughness: 0.95 }));
  }

  reset(seed: number,archipelago=false): void {
    this.archipelago=archipelago;
    this.seed = seed;
    for (const item of this.loaded.values()) {
      this.group.remove(item.mesh);
    }
    this.loaded.clear();
    this.cachedX=Infinity;
    this.nearby.length=0;
  }

  get activeCount(): number {
    return this.loaded.size;
  }

  update(x: number, z: number, timeSec: number, stormFactor: number): void {
    const center = chunkAt(x, z);
    const keep = new Set<string>();
    const candidates: MaritimeLandmarkSpec[] = [];

    // Generate the 25 sector layouts only on cell changes. Recheck exact
    // distances every tick, including the 240 m cutoff and nearest-four order.
    if(center.cx!==this.cachedX || center.cz!==this.cachedZ){
      this.cachedX=center.cx;
      this.cachedZ=center.cz;
      this.nearby.length=0;
      for(let dz=-2;dz<=2;dz++)for(let dx=-2;dx<=2;dx++){
        const spec=landmarkForSector(this.seed,center.cx+dx,center.cz+dz,this.archipelago);
        if(spec)this.nearby.push(spec);
      }
    }
    for(const spec of this.nearby){
      if((spec.x-x)**2+(spec.z-z)**2<=240**2)candidates.push(spec);
    }

    candidates.sort((a, b) => (a.x - x) ** 2 + (a.z - z) ** 2 - ((b.x - x) ** 2 + (b.z - z) ** 2));
    for (const spec of candidates.slice(0, 4)) {
      const key = chunkKey(chunkAt(spec.x, spec.z).cx, chunkAt(spec.x, spec.z).cz);
      keep.add(key);
      let entry = this.loaded.get(key);
      if (!entry) {
        const mesh = new THREE.Mesh(this.geos.get(spec.kind)!, this.mats.get(spec.kind)!);
        mesh.position.set(spec.x, -0.3, spec.z);
        mesh.rotation.y = spec.rotY;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        this.group.add(mesh);
        entry = { spec, mesh };
        this.loaded.set(key, entry);
      }
      if (spec.kind === 'navio_abandonado') {
        entry.mesh.position.y = getWaveHeight(spec.x, spec.z, timeSec, stormFactor) - 0.35;
        entry.mesh.rotation.z = Math.sin(timeSec * 0.7 + spec.x) * (0.04 + stormFactor * 0.06);
      }
    }

    for (const [key, entry] of this.loaded) {
      if (!keep.has(key)) {
        this.group.remove(entry.mesh);
        this.loaded.delete(key);
      }
    }
  }

  prepareView(view:Visibility,shadows:boolean){
    for(const {mesh} of this.loaded.values()){
      const p=mesh.position;
      const r=11; // tallest lighthouse and all ship rotations
      mesh.castShadow=shadows && view.castsOnSea(p,r);
      mesh.visible=mesh.castShadow || view.visible(p.x,p.y,p.z,r,true);
    }
  }

  nearest(x: number, z: number, maxDist = 115): MaritimeLandmarkSpec | null {
    let best: MaritimeLandmarkSpec | null = null;
    let bestSq = maxDist * maxDist;
    for (const entry of this.loaded.values()) {
      const dSq = (entry.spec.x - x) ** 2 + (entry.spec.z - z) ** 2;
      if (dSq < bestSq) {
        bestSq = dSq;
        best = entry.spec;
      }
    }
    return best;
  }

  blocksMovement(x: number, z: number, radius = 0.5): boolean {
    for (const entry of this.loaded.values()) {
      const r = entry.spec.radius + radius;
      if ((entry.spec.x - x) ** 2 + (entry.spec.z - z) ** 2 < r * r) {
        return true;
      }
    }
    return false;
  }

  dispose(): void {
    this.reset(this.seed);
    for (const g of this.geos.values()) g.dispose();
    for (const m of this.mats.values()) m.dispose();
  }
}
