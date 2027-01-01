import * as THREE from 'three';
import { ANIMALS, type IslandFauna } from '../ai/IslandFauna';
import type { DivePredators } from '../ai/DivePredators';
import type { SharkBoss } from '../ai/SharkBoss';
import type { Inventory } from '../player/Inventory';
import { cellKey, type RaftGrid } from '../raft/Grid';
import type { CombatAction } from './CombatProtocol';

export const ATTACK_COOLDOWN_MS = 500;
export const REVIVE_WINDOW_SEC = 60;
export const REVIVE_RANGE = 3.2;

/**
 * Escala de HP de chefes conforme GDD: 1 + 0.55 * (n - 1).
 */
export function bossHpMultiplier(playerCount: number): number {
  return 1 + 0.55 * Math.max(0, Math.floor(playerCount) - 1);
}

export class CombatCooldownTracker {
  private readonly lastAction = new Map<string, number>();

  canAct(actorId: string, nowMs: number, minIntervalMs = ATTACK_COOLDOWN_MS): boolean {
    const prev = this.lastAction.get(actorId) ?? -Infinity;
    if (nowMs - prev < minIntervalMs) return false;
    this.lastAction.set(actorId, nowMs);
    return true;
  }
}

export interface CombatActorContext {
  actorId: string;
  position: { x: number; y: number; z: number };
  downed: boolean;
  inventory: Inventory;
}

export interface CombatWorldContext {
  shark: SharkBoss;
  fauna: IslandFauna;
  predators: DivePredators;
  grid: RaftGrid;
  raftToLocal: (wx: number, wz: number) => { gx: number; gz: number };
  cooldowns: CombatCooldownTracker;
  nowMs: number;
}

export interface CombatResult {
  ok: boolean;
  reason?: string;
  revivedPartner?: boolean;
  repairedCell?: boolean;
}

function findToolSlot(inv: Inventory, itemId: string): number {
  const sel = inv.getSelectedSlot();
  if (sel?.itemId === itemId) return inv.selectedHotbar;
  return inv.slots.findIndex((s) => s?.itemId === itemId);
}

/**
 * Executa comando de combate no anfitrião com validação estrita de alcance,
 * cooldown, equipamento, durabilidade e loot sem duplicação.
 */
export function executeCombatAction(
  world: CombatWorldContext,
  actor: CombatActorContext,
  cmd: CombatAction,
  partnerPos?: { x: number; y: number; z: number },
  partnerDowned = false
): CombatResult {
  if (actor.downed) {
    return { ok: false, reason: 'Você está incapacitado. Aguarde resgate.' };
  }

  const posVec = new THREE.Vector3(actor.position.x, actor.position.y, actor.position.z);

  if (cmd.kind === 'revive') {
    if (!partnerDowned || !partnerPos) {
      return { ok: false, reason: 'Parceiro não precisa de resgate.' };
    }
    const dist = Math.hypot(partnerPos.x - actor.position.x, partnerPos.z - actor.position.z);
    if (dist > REVIVE_RANGE || Math.abs(partnerPos.y - actor.position.y) > 2.5) {
      return { ok: false, reason: 'Aproxime-se do parceiro para resgatá-lo.' };
    }
    return { ok: true, revivedPartner: true };
  }

  if (cmd.kind === 'claimLoot') {
    const loot = world.fauna.nearestLoot(posVec);
    if (!loot || loot.id !== cmd.lootId) {
      return { ok: false, reason: 'Bolsa já recolhida ou fora de alcance.' };
    }
    const trial = actor.inventory.clone();
    if (trial.addItem('carne_crua', loot.count).overflow > 0) {
      return { ok: false, reason: 'Mochila cheia. A bolsa permanece no chão.' };
    }
    if (!world.fauna.claim(loot.id)) {
      return { ok: false, reason: 'Bolsa já recolhida.' };
    }
    actor.inventory.addItem('carne_crua', loot.count);
    return { ok: true };
  }

  if (cmd.kind === 'bait') {
    if(world.shark.state==='REPELLED')return {ok:false,reason:'O tubarão já recuou.'};
    if (!actor.inventory.consumeItems([{ itemId: 'isca', count: 1 }])) {
      return { ok: false, reason: 'Sem isca na mochila.' };
    }
    const drop = new THREE.Vector3(cmd.x, cmd.y, cmd.z);
    if (drop.distanceTo(posVec) > 12) {
      drop.copy(posVec).add(new THREE.Vector3(4, 0, 0));
    }
    world.shark.throwBait(drop);
    return { ok: true };
  }

  if (cmd.kind === 'repair') {
    const toolIdx = findToolSlot(actor.inventory, 'martelo_reparo');
    if (toolIdx < 0) {
      return { ok: false, reason: 'Requer martelo de reparo.' };
    }
    const cell = world.grid.foundations.get(cellKey(cmd.gx, cmd.gz));
    if (!cell || cell.hp >= cell.maxHp) {
      return { ok: false, reason: 'Fundação intacta ou inexistente.' };
    }
    const local = world.raftToLocal(actor.position.x, actor.position.z);
    if (Math.hypot(cell.gx - local.gx, cell.gz - local.gz) > 3.8) {
      return { ok: false, reason: 'Aproxime-se da fundação para reparar.' };
    }
    cell.hp = cell.maxHp;
    actor.inventory.damageSlot(toolIdx, 2);
    return { ok: true, repairedCell: true };
  }

  // Ataque com lança
  if (!world.cooldowns.canAct(actor.actorId, world.nowMs)) {
    return { ok: false, reason: 'Aguarde o intervalo do ataque.' };
  }
  const spearIdx = findToolSlot(actor.inventory, 'lanca');
  if (spearIdx < 0) {
    return { ok: false, reason: 'Requer lança equipada ou na mochila.' };
  }

  if (cmd.target === 'predator') {
    const res = world.predators.strike(posVec);
    if (!res || !res.hit) {
      return { ok: false, reason: 'Nenhum predador ao alcance.' };
    }
    actor.inventory.damageSlot(spearIdx, 1);
    return { ok: true };
  }

  if (cmd.target === 'fauna') {
    const res = world.fauna.strike(posVec);
    if (!res || !res.hit) {
      return { ok: false, reason: 'Nenhum animal ao alcance.' };
    }
    actor.inventory.damageSlot(spearIdx, 1);
    return { ok: true };
  }

  // Tubarão chefe B01
  const dist = posVec.distanceTo(world.shark.getPosition());
  if (dist > 5.8) {
    return { ok: false, reason: 'Aproxime-se da borda onde o tubarão ataca.' };
  }
  world.shark.takeDamage(25);
  actor.inventory.damageSlot(spearIdx, 2);
  return { ok: true };
}

export function faunaMeatCount(kind: keyof typeof ANIMALS): number {
  return ANIMALS[kind].meat;
}
