import { ITEMS } from '../data/items';
import { Inventory, type InventorySlot, type SerializedInventory } from '../player/Inventory';
import type { PlacedModule, RaftGrid } from './Grid';

export const CHEST_CAPACITY = 16;

export interface ChestView {
  id: string;
  gx: number;
  gz: number;
  revision: number;
  slots: Array<InventorySlot | null>;
}

/**
 * Converte um módulo de baú em um Inventory(16) transacional,
 * preservando compatibilidade com `storedItems` de saves antigos.
 */
export function openChestInventory(mod: PlacedModule): Inventory {
  const inv = new Inventory(CHEST_CAPACITY);
  inv.revision = Math.max(1, mod.chestRevision ?? 1);
  if (Array.isArray(mod.chestSlots)) {
    for (let i = 0; i < CHEST_CAPACITY && i < mod.chestSlots.length; i++) {
      const s = mod.chestSlots[i];
      if (s && ITEMS[s.itemId] && s.count > 0) {
        const def = ITEMS[s.itemId];
        inv.slots[i] = {
          itemId: s.itemId,
          count: Math.min(def.stackMax, Math.floor(s.count)),
          ...(def.maxDurability !== undefined && s.durability !== undefined
            ? { durability: Math.max(1, Math.min(def.maxDurability, s.durability)) }
            : {}),
        };
      }
    }
    return inv;
  }

  if (mod.storedItems) {
    for (const [itemId, count] of Object.entries(mod.storedItems)) {
      if (ITEMS[itemId] && count > 0) {
        inv.addItem(itemId, Math.floor(count));
      }
    }
    inv.revision = Math.max(1, mod.chestRevision ?? 1);
  }
  return inv;
}

/**
 * Grava o estado do Inventory de volta no módulo de baú e sincroniza `storedItems` legado.
 */
export function saveChestInventory(mod: PlacedModule, inv: Inventory): void {
  const slots: Array<InventorySlot | null> = [];
  const summary: Record<string, number> = {};
  for (let i = 0; i < CHEST_CAPACITY; i++) {
    const s = inv.slots[i];
    if (!s) {
      slots.push(null);
      continue;
    }
    slots.push({ ...s });
    summary[s.itemId] = (summary[s.itemId] ?? 0) + s.count;
  }
  mod.chestSlots = slots;
  mod.chestRevision = inv.revision;
  mod.storedItems = summary;
}

export function serializeChestView(mod: PlacedModule): ChestView {
  const inv = openChestInventory(mod);
  return {
    id: mod.id,
    gx: mod.gx,
    gz: mod.gz,
    revision: inv.revision,
    slots: inv.slots.map((s) => (s ? { ...s } : null)),
  };
}

export function applyChestView(grid: RaftGrid, view: ChestView): boolean {
  for (const mod of grid.modules.values()) {
    if (mod.id === view.id && mod.kind === 'bau') {
      const inv = Inventory.deserialize({
        capacity: CHEST_CAPACITY,
        selectedHotbar: 0,
        revision: view.revision,
        slots: view.slots,
      } satisfies SerializedInventory);
      saveChestInventory(mod, inv);
      return true;
    }
  }
  return false;
}

/**
 * Transfere itens de `fromSlot` do inventário `src` para o inventário `dst` (mochila <-> baú ou jogador <-> jogador).
 * Operação atômica: nunca duplica nem perde excedente.
 */
export function transferSlotBetween(
  src: Inventory,
  dst: Inventory,
  fromSlot: number,
  amount?: number
): { ok: boolean; transferred: number; reason?: string } {
  if (!Number.isInteger(fromSlot) || fromSlot < 0 || fromSlot >= src.capacity) {
    return { ok: false, transferred: 0, reason: 'Espaço de origem inválido.' };
  }
  const slot = src.slots[fromSlot];
  if (!slot || slot.count < 1) {
    return { ok: false, transferred: 0, reason: 'Espaço de origem vazio.' };
  }
  const requested = amount === undefined ? slot.count : Math.min(slot.count, Math.floor(amount));
  if (requested < 1) {
    return { ok: false, transferred: 0, reason: 'Quantidade inválida.' };
  }

  // Ferramentas/itens com durabilidade não empilham; transferem 1 unidade mantendo durabilidade exata.
  if (slot.durability !== undefined) {
    const res = dst.addItem(slot.itemId, 1, slot.durability);
    if (res.added !== 1) {
      return { ok: false, transferred: 0, reason: 'Destino sem espaço livre.' };
    }
    src.slots[fromSlot] = null;
    src.revision += 1;
    return { ok: true, transferred: 1 };
  }

  const res = dst.addItem(slot.itemId, requested);
  if (res.added <= 0) {
    return { ok: false, transferred: 0, reason: 'Destino sem espaço livre.' };
  }
  slot.count -= res.added;
  if (slot.count <= 0) {
    src.slots[fromSlot] = null;
  }
  src.revision += 1;
  return { ok: true, transferred: res.added };
}

/**
 * Troca diretamente os conteúdos de `slotA` em `invA` com `slotB` em `invB` (ex.: troca de equipamentos).
 */
export function swapBetweenInventories(
  invA: Inventory,
  slotA: number,
  invB: Inventory,
  slotB: number
): { ok: boolean; reason?: string } {
  if (
    !Number.isInteger(slotA) || !Number.isInteger(slotB) ||
    slotA < 0 || slotA >= invA.capacity ||
    slotB < 0 || slotB >= invB.capacity
  ) {
    return { ok: false, reason: 'Espaço inválido para troca.' };
  }
  const a = invA.slots[slotA];
  const b = invB.slots[slotB];
  if (!a && !b) {
    return { ok: false, reason: 'Ambos os espaços estão vazios.' };
  }
  invA.slots[slotA] = b ? { ...b } : null;
  invB.slots[slotB] = a ? { ...a } : null;
  invA.revision += 1;
  invB.revision += 1;
  return { ok: true };
}
