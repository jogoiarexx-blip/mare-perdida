import { RECIPES } from '../data/recipes';
import { evaluateBuild } from '../raft/BuildTarget';
import {
  openChestInventory,
  saveChestInventory,
  swapBetweenInventories,
  transferSlotBetween,
} from '../raft/ChestStorage';
import { COOP_MODULES } from './RaftProtocol';
import type { Inventory } from '../player/Inventory';
import type { PlacedModule, RaftGrid } from '../raft/Grid';
import type { SectorManager } from '../world/SectorManager';
import type { EconomyAction } from './EconomyProtocol';

export interface AuthorityOutcome {
  ok: boolean;
  reason?: string;
}

/**
 * Registro idempotente de transações por peer para evitar execução duplicada
 * em caso de reenvio por atraso ou perda de confirmação.
 */
export class IdempotencyLedger {
  private readonly entries = new Map<string, AuthorityOutcome>();
  private readonly order: string[] = [];

  constructor(private readonly maxEntries = 128) {}

  get(actionId: string): AuthorityOutcome | undefined {
    return this.entries.get(actionId);
  }

  record(actionId: string, outcome: AuthorityOutcome): void {
    if (this.entries.has(actionId)) return;
    this.entries.set(actionId, outcome);
    this.order.push(actionId);
    while (this.order.length > this.maxEntries) {
      const oldest = this.order.shift();
      if (oldest) this.entries.delete(oldest);
    }
  }
}

export function collectShared(sector: SectorManager, inv: Inventory, id: string, x: number, z: number): boolean {
  const f = sector.flotsam.find((item) => item.id === id);
  if (!f || Math.hypot(f.x - x, f.z - z) > 3.2) return false;
  const trial = inv.clone();
  for (const l of f.loot) if (l.count > 0 && trial.addItem(l.itemId, l.count).overflow) return false;
  if (!sector.removeFlotsam(id)) return false;
  for (const l of f.loot) if (l.count > 0) inv.addItem(l.itemId, l.count);
  return true;
}

export function buildShared(
  grid: RaftGrid,
  inv: Inventory,
  c: Extract<EconomyAction, { action: 'build' }>,
  localX: number,
  localZ: number
): boolean {
  const recipe = RECIPES.find((r) => r.id === c.recipe);
  const kind = recipe?.placesStructure;
  if (!recipe || !kind || Math.abs(c.gx) > 64 || Math.abs(c.gz) > 64 || Math.hypot(c.gx - localX, c.gz - localZ) > 5.8) {
    return false;
  }
  if (!evaluateBuild(grid, kind, c.gx, c.gz, inv.hasItems(recipe.ingredients), c.rotation).valid) return false;
  let placed = false;
  if (kind === 'fundacao') placed = grid.addFoundation(c.gx, c.gz).ok;
  else if (kind === 'borda_reforcada') placed = grid.reinforceFoundation(c.gx, c.gz).ok;
  else if (kind === 'fundacao_metal') placed = grid.upgradeMetal(c.gx, c.gz).ok;
  else if (kind === 'piso_claro' || kind === 'piso_escuro') placed = grid.setFinish(c.gx, c.gz, kind === 'piso_claro' ? 'light' : 'dark').ok;
  else if (grid.modules.size < COOP_MODULES) {
    placed = grid.placeModule(kind, c.gx, c.gz, c.rotation, recipe.structureMass ?? 20).ok;
  }
  return placed && inv.consumeItems(recipe.ingredients);
}

/**
 * Fabricação cooperativa: valida bancada na jangada e pode consumir insumos
 * combinando mochila do jogador e baús compartilhados próximos de forma atômica.
 */
export function craftShared(
  inv: Inventory,
  id: string,
  grid?: RaftGrid,
  useChests = false
): boolean {
  const recipe = RECIPES.find((r) => r.id === id && r.outputItemId && !r.placesStructure);
  if (!recipe) return false;
  if (recipe.bench === 'purificador' || recipe.bench === 'churrasqueira') {
    if (!grid || !grid.hasModuleKind(recipe.bench)) return false;
  } else if (recipe.bench !== 'manual') {
    return false;
  }
  if (!useChests || !grid) {
    return inv.craft(recipe).ok;
  }

  // Simulação atômica combinando mochila + baús compartilhados
  const chestEntries: Array<{ mod: PlacedModule; inv: Inventory }> = [];
  for (const mod of grid.modules.values()) {
    if (mod.kind === 'bau') {
      chestEntries.push({ mod, inv: openChestInventory(mod) });
    }
  }

  for (const req of recipe.ingredients) {
    let total = inv.getItemCount(req.itemId);
    for (const c of chestEntries) total += c.inv.getItemCount(req.itemId);
    if (total < req.count) return false;
  }

  const invClone = inv.clone();
  for (const req of recipe.ingredients) {
    const inBag = Math.min(req.count, invClone.getItemCount(req.itemId));
    if (inBag > 0) invClone.consumeItems([{ itemId: req.itemId, count: inBag }]);
  }
  if (recipe.outputItemId && recipe.outputCount) {
    if (invClone.addItem(recipe.outputItemId, recipe.outputCount).overflow > 0) {
      return false;
    }
  }

  // Executa consumo real (primeiro mochila, depois baús)
  for (const req of recipe.ingredients) {
    let remaining = req.count;
    const fromBag = Math.min(remaining, inv.getItemCount(req.itemId));
    if (fromBag > 0) {
      inv.consumeItems([{ itemId: req.itemId, count: fromBag }]);
      remaining -= fromBag;
    }
    for (const c of chestEntries) {
      if (remaining <= 0) break;
      const fromChest = Math.min(remaining, c.inv.getItemCount(req.itemId));
      if (fromChest > 0) {
        c.inv.consumeItems([{ itemId: req.itemId, count: fromChest }]);
        saveChestInventory(c.mod, c.inv);
        remaining -= fromChest;
      }
    }
  }

  if (recipe.outputItemId && recipe.outputCount) {
    inv.addItem(recipe.outputItemId, recipe.outputCount);
  }
  return true;
}

export type ChestCommand = Extract<
  EconomyAction,
  { action: 'chestDeposit' | 'chestWithdraw' | 'chestMove' | 'chestSplit' | 'chestSort' }
>;

export function executeChestAction(
  grid: RaftGrid,
  playerInv: Inventory,
  cmd: ChestCommand,
  localX: number,
  localZ: number
): AuthorityOutcome {
  let targetMod: PlacedModule | undefined;
  for (const m of grid.modules.values()) {
    if (m.id === cmd.chestId && m.kind === 'bau') {
      targetMod = m;
      break;
    }
  }
  if (!targetMod) {
    return { ok: false, reason: 'Baú não encontrado na jangada.' };
  }
  if (Math.hypot(targetMod.gx - localX, targetMod.gz - localZ) > 3.6) {
    return { ok: false, reason: 'Aproxime-se do baú para interagir.' };
  }
  const currentRev = Math.max(1, targetMod.chestRevision ?? 1);
  if (cmd.chestRevision !== currentRev) {
    return { ok: false, reason: 'Baú alterado por outro jogador. Sincronizando...' };
  }

  const chestInv = openChestInventory(targetMod);
  if (cmd.action === 'chestDeposit') {
    const res = transferSlotBetween(playerInv, chestInv, cmd.fromSlot, cmd.amount);
    if (!res.ok) return { ok: false, reason: res.reason };
    saveChestInventory(targetMod, chestInv);
    return { ok: true };
  }
  if (cmd.action === 'chestWithdraw') {
    const res = transferSlotBetween(chestInv, playerInv, cmd.fromSlot, cmd.amount);
    if (!res.ok) return { ok: false, reason: res.reason };
    saveChestInventory(targetMod, chestInv);
    return { ok: true };
  }
  if (cmd.action === 'chestMove') {
    if (!chestInv.moveSlot(cmd.from, cmd.to)) {
      return { ok: false, reason: 'Não foi possível mover ou empilhar no baú.' };
    }
    saveChestInventory(targetMod, chestInv);
    return { ok: true };
  }
  if (cmd.action === 'chestSplit') {
    if (!chestInv.splitSlot(cmd.index)) {
      return { ok: false, reason: 'Não foi possível dividir pilha no baú.' };
    }
    saveChestInventory(targetMod, chestInv);
    return { ok: true };
  }

  chestInv.organizeBackpack();
  chestInv.revision += 1;
  saveChestInventory(targetMod, chestInv);
  return { ok: true };
}

export function transferToPartner(
  senderInv: Inventory,
  receiverInv: Inventory,
  fromSlot: number,
  amount?: number,
  distance = 0
): AuthorityOutcome {
  if (distance > 6.5) {
    return { ok: false, reason: 'Aproxime-se do parceiro para transferir itens.' };
  }
  const res = transferSlotBetween(senderInv, receiverInv, fromSlot, amount);
  return res.ok ? { ok: true } : { ok: false, reason: res.reason };
}

export function swapPartnerSlot(
  invA: Inventory,
  slotA: number,
  invB: Inventory,
  slotB: number,
  distance = 0
): AuthorityOutcome {
  if (distance > 6.5) {
    return { ok: false, reason: 'Aproxime-se do parceiro para trocar equipamentos.' };
  }
  return swapBetweenInventories(invA, slotA, invB, slotB);
}
