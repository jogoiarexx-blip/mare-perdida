import * as THREE from 'three';
import type { StructureKind } from '../data/recipes';
import { RaftGrid, moduleKey } from './Grid';
import { adjacentUpper, isWalkableUpper, UPPER_Y } from './Architecture';

export interface BuildTarget {
  gx: number;
  gz: number;
  level?: 0 | 1 | 2;
  valid: boolean;
  reason: string;
}

export const BUILD_REACH = 5.5;

const GROUND_ONLY_KINDS = new Set<StructureKind>([
  'fundacao',
  'borda_reforcada',
  'fundacao_metal',
  'piso_claro',
  'piso_escuro',
  'escada',
  'plataforma_mergulho',
  'rede_coleta',
  'ancora',
  'motor',
  'reforco_estrutural',
]);

/** Intersecta o raio da câmera com o plano do andar atual da jangada, inclusive quando inclina. */
export class BuildTargetPicker {
  private readonly origin = new THREE.Vector3();
  private readonly direction = new THREE.Vector3();
  private readonly point = new THREE.Vector3();
  private readonly inverse = new THREE.Matrix4();
  private readonly playerLocal = new THREE.Vector3();

  pick(
    camera: THREE.Camera,
    root: THREE.Object3D,
    player: THREE.Vector3
  ): { gx: number; gz: number; level?: 0 | 1 | 2 } | null {
    root.updateWorldMatrix(true, false);
    camera.updateWorldMatrix(true, false);
    this.inverse.copy(root.matrixWorld).invert();
    camera.getWorldPosition(this.origin).applyMatrix4(this.inverse);
    camera.getWorldDirection(this.direction).transformDirection(this.inverse);
    this.playerLocal.copy(player).applyMatrix4(this.inverse);
    const level = Math.min(2, Math.max(0, Math.round(Math.max(0, this.playerLocal.y - 0.25) / UPPER_Y))) as 0 | 1 | 2;
    const planeY = 0.19 + level * UPPER_Y;
    if (Math.abs(this.direction.y) < 0.0001) return null;
    const t = (planeY - this.origin.y) / this.direction.y;
    if (t < 0 || t > 18) return null;
    this.point.copy(this.origin).addScaledVector(this.direction, t);
    const gx = Math.round(this.point.x / RaftGrid.CELL_SIZE);
    const gz = Math.round(this.point.z / RaftGrid.CELL_SIZE);
    if (Math.hypot(gx * RaftGrid.CELL_SIZE - this.playerLocal.x, gz * RaftGrid.CELL_SIZE - this.playerLocal.z) > BUILD_REACH) {
      return null;
    }
    return level > 0 ? { gx, gz, level } : { gx, gz };
  }
}

export function evaluateBuild(
  grid: RaftGrid,
  kind: StructureKind,
  gx: number,
  gz: number,
  hasMaterials: boolean,
  rotation = 0,
  level: 0 | 1 | 2 = 0
): BuildTarget {
  const cell = grid.getFoundation(gx, gz);
  let reason = '';
  if (kind === 'fundacao') {
    if (cell) reason = 'Já existe madeira nesta posição.';
    else if (grid.foundations.size >= grid.maxFoundations) reason = 'Limite de fundações atingido.';
    else if (grid.foundations.size > 0 && !grid.hasAdjacentFoundation(gx, gz)) reason = 'Conecte a peça à jangada.';
  } else if (!cell) {
    reason = 'Precisa de uma fundação de madeira.';
  } else if (level > 0 && GROUND_ONLY_KINDS.has(kind)) {
    reason = 'Esta peça só pode ser instalada no convés principal.';
  } else if (
    level > 0 &&
    !grid.modulesAt(gx, gz).some((m) => isWalkableUpper(m.kind) && (m.level ?? 0) === level - 1)
  ) {
    reason = 'Requer piso superior ou terraço abaixo deste andar.';
  } else if (kind === 'borda_reforcada' && cell.reinforced) {
    reason = 'Esta fundação já está reforçada.';
  } else if (kind === 'fundacao_metal') {
    if (cell.material === 'metal') reason = 'Já é metálica.';
  } else if (kind === 'piso_claro' || kind === 'piso_escuro') {
    if (cell.material === 'metal') reason = 'Acabamento apenas em madeira.';
    else if (cell.finish === (kind === 'piso_claro' ? 'light' : 'dark')) reason = 'Este acabamento já está instalado.';
  } else if (kind !== 'borda_reforcada' && grid.modules.has(moduleKey(kind, gx, gz, rotation, level))) {
    reason = 'Encaixe ocupado nesta posição.';
  }

  if (
    !reason &&
    (kind === 'escada' || kind === 'plataforma_mergulho') &&
    [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ].every(([dx, dz]) => grid.getFoundation(gx + dx, gz + dz))
  ) {
    reason = 'Instale esta peça numa borda da jangada.';
  }
  if (!reason && kind === 'escada_interna' && !adjacentUpper(grid, gx, gz, level)) {
    reason = 'Construa primeiro um piso superior na célula vizinha.';
  }
  if (!reason && !hasMaterials) reason = 'Materiais insuficientes.';
  return { gx, gz, level, valid: !reason, reason };
}
