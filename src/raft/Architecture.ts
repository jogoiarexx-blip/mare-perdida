import type { PlacedModule, RaftGrid } from './Grid';
import type { StructureKind } from '../data/recipes';

export const UPPER_Y = 2.61;
export const WALL_Y = 2.4;
export const ARCH_KINDS = new Set<StructureKind>([
  'parede',
  'porta',
  'janela',
  'corrimao',
  'piso_superior',
  'escada_interna',
  'telhado',
  'telhado_plano',
  'varanda',
]);

export function isArchitecture(kind: StructureKind) {
  return ARCH_KINDS.has(kind);
}

export function isWalkableUpper(kind: StructureKind): boolean {
  return kind === 'piso_superior' || kind === 'telhado_plano' || kind === 'varanda';
}

const wallKind = (m: PlacedModule) =>
  m.kind === 'parede' || m.kind === 'janela' || m.kind === 'corrimao' || (m.kind === 'porta' && !m.active);

/** Quatro orientações de painel com suporte a múltiplos andares. */
export function wallOverlap(m: PlacedModule, x: number, z: number, y: number, r = 0.23): boolean {
  const baseY = (m.level ?? 0) * UPPER_Y;
  if (!wallKind(m) || y < baseY - 0.4 || y > baseY + (m.kind === 'corrimao' ? 1.15 : WALL_Y)) return false;
  const dx = x - m.gx;
  const dz = z - m.gz;
  const rot = m.rotation % 4;
  const u = rot === 0 ? dx : rot === 1 ? -dz : rot === 2 ? -dx : dz;
  const v = rot === 0 ? dz : rot === 1 ? dx : rot === 2 ? -dz : -dx;
  return Math.abs(u) < 0.5 + r && Math.abs(v - 0.46) < 0.075 + r;
}

export function architectureBlocks(grid: RaftGrid, x: number, z: number, y: number, fx: number, fz: number): boolean {
  const gx = Math.round(x);
  const gz = Math.round(z);
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      for (const m of grid.modulesAt(gx + dx, gz + dz)) {
        if (wallOverlap(m, x, z, y) && !wallOverlap(m, fx, fz, y)) return true;
      }
    }
  }
  return false;
}

/** Retorna a maior altura de piso superior alcançada na célula (gx, gz) abaixo/próxima ao jogador. */
export function upperFloor(grid: RaftGrid, gx: number, gz: number, relY = UPPER_Y): number | null {
  let best: number | null = null;
  for (const m of grid.modulesAt(gx, gz)) {
    if (!isWalkableUpper(m.kind)) continue;
    const floorY = ((m.level ?? 0) + 1) * UPPER_Y;
    if (relY >= floorY - 0.65 && (best === null || floorY > best)) {
      best = floorY;
    }
  }
  return best;
}

/**
 * Subida física contínua sobre escadas internas:
 * calcula a altura Y interpolada conforme o jogador caminha em direção ao piso superior adjacente.
 */
export function stairRampY(grid: RaftGrid, x: number, z: number, relY: number): number | null {
  const gx = Math.round(x);
  const gz = Math.round(z);
  for (const m of grid.modulesAt(gx, gz)) {
    if (m.kind !== 'escada_interna') continue;
    const baseLevel = m.level ?? 0;
    const baseY = baseLevel * UPPER_Y + 0.21;
    if (relY < baseY - 0.6 || relY > (baseLevel + 1) * UPPER_Y + 0.7) continue;
    const upper = adjacentUpper(grid, m.gx, m.gz, baseLevel);
    if (!upper) continue;
    // Projeta posição local do jogador ao longo da direção entre a escada e o piso superior.
    const dirX = upper.gx - m.gx;
    const dirZ = upper.gz - m.gz;
    const t = Math.max(0, Math.min(1, (x - m.gx) * dirX + (z - m.gz) * dirZ + 0.5));
    return baseY + t * ((baseLevel + 1) * UPPER_Y - baseY);
  }
  return null;
}

export function adjacentUpper(grid: RaftGrid, gx: number, gz: number, level: 0 | 1 | 2 = 0): PlacedModule | null {
  for (const [dx, dz] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ]) {
    const m = grid.modulesAt(gx + dx, gz + dz).find((mod) => isWalkableUpper(mod.kind) && (mod.level ?? 0) === level);
    if (m) return m;
  }
  return null;
}

export function nearbyStair(grid: RaftGrid, x: number, z: number, relY = 0.21): PlacedModule | null {
  const gx = Math.round(x);
  const gz = Math.round(z);
  const lvl = Math.min(2, Math.max(0, Math.floor((relY + 0.3) / UPPER_Y))) as 0 | 1 | 2;
  let best: PlacedModule | null = null;
  let dist = 2.1 ** 2;
  for (let dz = -2; dz <= 2; dz++) {
    for (let dx = -2; dx <= 2; dx++) {
      for (const m of grid.modulesAt(gx + dx, gz + dz)) {
        if (m.kind !== 'escada_interna') continue;
        const mLvl = (m.level ?? 0) as 0 | 1 | 2;
        if (Math.abs(mLvl - lvl) > 1 || !adjacentUpper(grid, m.gx, m.gz, mLvl)) continue;
        const d = (m.gx - x) ** 2 + (m.gz - z) ** 2;
        if (d < dist) {
          dist = d;
          best = m;
        }
      }
    }
  }
  return best;
}

export function nearDoor(grid: RaftGrid, x: number, z: number, relY = 0.21): PlacedModule | null {
  const gx = Math.round(x);
  const gz = Math.round(z);
  let best: PlacedModule | null = null;
  let dist = 0.95 ** 2;
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      for (const m of grid.modulesAt(gx + dx, gz + dz)) {
        if (m.kind !== 'porta' && m.kind !== 'janela') continue;
        const baseY = (m.level ?? 0) * UPPER_Y;
        if (relY < baseY - 0.5 || relY > baseY + WALL_Y) continue;
        const a = (m.rotation * Math.PI) / 2;
        const px = m.gx + Math.sin(a) * 0.46;
        const pz = m.gz + Math.cos(a) * 0.46;
        const d = (px - x) ** 2 + (pz - z) ** 2;
        if (d < dist) {
          best = m;
          dist = d;
        }
      }
    }
  }
  return best;
}
