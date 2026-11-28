import { ITEMS } from '../data/items';
import { RECIPES } from '../data/recipes';
import type { InventorySlot, SerializedInventory } from '../player/Inventory';
import { CHEST_CAPACITY, type ChestView } from '../raft/ChestStorage';
import type { FlotsamKind } from '../world/SectorManager';

export type FloatView = { id: string; kind: FlotsamKind; x: number; z: number; rotY: number };

export type EconomyAction =
  | { action: 'collect'; id: string }
  | { action: 'build'; recipe: string; gx: number; gz: number; rotation: number }
  | { action: 'craft'; recipe: string; useChests?: boolean }
  | { action: 'move'; from: number; to: number }
  | { action: 'split'; index: number }
  | { action: 'sort' }
  | { action: 'chestDeposit'; chestId: string; chestRevision: number; fromSlot: number; amount?: number }
  | { action: 'chestWithdraw'; chestId: string; chestRevision: number; fromSlot: number; amount?: number }
  | { action: 'chestMove'; chestId: string; chestRevision: number; from: number; to: number }
  | { action: 'chestSplit'; chestId: string; chestRevision: number; index: number }
  | { action: 'chestSort'; chestId: string; chestRevision: number }
  | { action: 'givePartner'; fromSlot: number; amount?: number }
  | { action: 'swapEquipment'; mySlot: number; partnerSlot: number };

export type EconomyRequest = {
  v: 1;
  type: 'economyRequest';
  seq: number;
  revision: number;
  actionId?: string;
  command: EconomyAction;
};

export type EconomyState = {
  v: 1;
  type: 'economyState';
  seq: number;
  inventory: SerializedInventory;
  floats: FloatView[];
  chests?: ChestView[];
  partnerSlot?: InventorySlot | null;
  ack: number;
  actionId?: string;
  ok: boolean;
  reason?: string;
};

const int = (x: unknown, min: number, max: number): x is number =>
  typeof x === 'number' && Number.isSafeInteger(x) && x >= min && x <= max;
const num = (x: unknown, min: number, max: number): x is number =>
  typeof x === 'number' && Number.isFinite(x) && x >= min && x <= max;
const floatId = (x: unknown): x is string => typeof x === 'string' && /^flt_\d{1,10}$/.test(x);
const modId = (x: unknown): x is string => typeof x === 'string' && /^mod_\d{1,8}$/.test(x);
const actionIdOk = (x: unknown): x is string => typeof x === 'string' && /^[a-zA-Z0-9_-]{1,40}$/.test(x);
const kinds = new Set(['madeira', 'plastico', 'folha', 'caixote', 'barril']);

function parseSlot(s: unknown): InventorySlot | null | undefined {
  if (s === null) return null;
  if (!s || typeof s !== 'object') return undefined;
  const raw = s as Record<string, unknown>;
  if (typeof raw.itemId !== 'string' || !Object.prototype.hasOwnProperty.call(ITEMS, raw.itemId)) return undefined;
  const def = ITEMS[raw.itemId];
  if (!int(raw.count, 1, def.stackMax)) return undefined;
  if (def.maxDurability !== undefined && !num(raw.durability, 1, def.maxDurability)) return undefined;
  return {
    itemId: raw.itemId,
    count: raw.count,
    ...(def.maxDurability !== undefined ? { durability: raw.durability as number } : {}),
  };
}

export function readEconomy(p: any): EconomyRequest | EconomyState | null {
  if (!p || p.v !== 1 || !int(p.seq, 0, Number.MAX_SAFE_INTEGER)) return null;
  if (p.actionId !== undefined && !actionIdOk(p.actionId)) return null;

  if (p.type === 'economyRequest') {
    const c = p.command;
    if (!c || !int(p.revision, 1, Number.MAX_SAFE_INTEGER)) return null;
    let command: EconomyAction;
    switch (c.action) {
      case 'collect':
        if (!floatId(c.id)) return null;
        command = { action: 'collect', id: c.id };
        break;
      case 'craft':
        if (
          typeof c.recipe !== 'string' ||
          !RECIPES.some((r) => r.id === c.recipe && r.outputItemId && !r.placesStructure)
        ) {
          return null;
        }
        command = { action: 'craft', recipe: c.recipe, ...(c.useChests ? { useChests: true } : {}) };
        break;
      case 'build':
        if (
          typeof c.recipe !== 'string' ||
          !RECIPES.some((r) => r.id === c.recipe && r.placesStructure) ||
          !int(c.gx, -64, 64) ||
          !int(c.gz, -64, 64) ||
          !int(c.rotation, 0, 3)
        ) {
          return null;
        }
        command = { action: 'build', recipe: c.recipe, gx: c.gx, gz: c.gz, rotation: c.rotation };
        break;
      case 'move':
        if (!int(c.from, 0, 19) || !int(c.to, 0, 19) || c.from === c.to) return null;
        command = { action: 'move', from: c.from, to: c.to };
        break;
      case 'split':
        if (!int(c.index, 0, 19)) return null;
        command = { action: 'split', index: c.index };
        break;
      case 'sort':
        command = { action: 'sort' };
        break;
      case 'chestDeposit':
        if (
          !modId(c.chestId) ||
          !int(c.chestRevision, 1, Number.MAX_SAFE_INTEGER) ||
          !int(c.fromSlot, 0, 19) ||
          (c.amount !== undefined && !int(c.amount, 1, 999))
        ) {
          return null;
        }
        command = {
          action: 'chestDeposit',
          chestId: c.chestId,
          chestRevision: c.chestRevision,
          fromSlot: c.fromSlot,
          ...(c.amount !== undefined ? { amount: c.amount } : {}),
        };
        break;
      case 'chestWithdraw':
        if (
          !modId(c.chestId) ||
          !int(c.chestRevision, 1, Number.MAX_SAFE_INTEGER) ||
          !int(c.fromSlot, 0, CHEST_CAPACITY - 1) ||
          (c.amount !== undefined && !int(c.amount, 1, 999))
        ) {
          return null;
        }
        command = {
          action: 'chestWithdraw',
          chestId: c.chestId,
          chestRevision: c.chestRevision,
          fromSlot: c.fromSlot,
          ...(c.amount !== undefined ? { amount: c.amount } : {}),
        };
        break;
      case 'chestMove':
        if (
          !modId(c.chestId) ||
          !int(c.chestRevision, 1, Number.MAX_SAFE_INTEGER) ||
          !int(c.from, 0, CHEST_CAPACITY - 1) ||
          !int(c.to, 0, CHEST_CAPACITY - 1) ||
          c.from === c.to
        ) {
          return null;
        }
        command = { action: 'chestMove', chestId: c.chestId, chestRevision: c.chestRevision, from: c.from, to: c.to };
        break;
      case 'chestSplit':
        if (
          !modId(c.chestId) ||
          !int(c.chestRevision, 1, Number.MAX_SAFE_INTEGER) ||
          !int(c.index, 0, CHEST_CAPACITY - 1)
        ) {
          return null;
        }
        command = { action: 'chestSplit', chestId: c.chestId, chestRevision: c.chestRevision, index: c.index };
        break;
      case 'chestSort':
        if (!modId(c.chestId) || !int(c.chestRevision, 1, Number.MAX_SAFE_INTEGER)) return null;
        command = { action: 'chestSort', chestId: c.chestId, chestRevision: c.chestRevision };
        break;
      case 'givePartner':
        if (!int(c.fromSlot, 0, 19) || (c.amount !== undefined && !int(c.amount, 1, 999))) return null;
        command = {
          action: 'givePartner',
          fromSlot: c.fromSlot,
          ...(c.amount !== undefined ? { amount: c.amount } : {}),
        };
        break;
      case 'swapEquipment':
        if (!int(c.mySlot, 0, 19) || !int(c.partnerSlot, 0, 7)) return null;
        command = { action: 'swapEquipment', mySlot: c.mySlot, partnerSlot: c.partnerSlot };
        break;
      default:
        return null;
    }
    return {
      v: 1,
      type: 'economyRequest',
      seq: p.seq,
      revision: p.revision,
      ...(p.actionId ? { actionId: p.actionId } : {}),
      command,
    };
  }

  if (p.type !== 'economyState' || !int(p.ack, -1, Number.MAX_SAFE_INTEGER) || typeof p.ok !== 'boolean') {
    return null;
  }
  const inv = p.inventory;
  if (
    !inv ||
    inv.capacity !== 20 ||
    !Array.isArray(inv.slots) ||
    inv.slots.length !== 20 ||
    !int(inv.revision, 1, Number.MAX_SAFE_INTEGER) ||
    !int(inv.selectedHotbar, 0, 7) ||
    !Array.isArray(p.floats) ||
    p.floats.length > 34
  ) {
    return null;
  }
  const slots: (InventorySlot | null)[] = [];
  for (const s of inv.slots) {
    const parsed = parseSlot(s);
    if (parsed === undefined) return null;
    slots.push(parsed);
  }

  const floats: FloatView[] = [];
  const ids = new Set<string>();
  for (const f of p.floats) {
    if (
      !f ||
      !floatId(f.id) ||
      ids.has(f.id) ||
      !kinds.has(f.kind) ||
      !num(f.x, -1e6, 1e6) ||
      !num(f.z, -1e6, 1e6) ||
      !num(f.rotY, -Math.PI * 2, Math.PI * 2)
    ) {
      return null;
    }
    ids.add(f.id);
    floats.push({ id: f.id, kind: f.kind, x: f.x, z: f.z, rotY: f.rotY });
  }

  let chests: ChestView[] | undefined;
  if (p.chests !== undefined) {
    if (!Array.isArray(p.chests) || p.chests.length > 24) return null;
    chests = [];
    const chestIds = new Set<string>();
    for (const ch of p.chests) {
      if (
        !ch ||
        !modId(ch.id) ||
        chestIds.has(ch.id) ||
        !int(ch.gx, -64, 64) ||
        !int(ch.gz, -64, 64) ||
        !int(ch.revision, 1, Number.MAX_SAFE_INTEGER) ||
        !Array.isArray(ch.slots) ||
        ch.slots.length !== CHEST_CAPACITY
      ) {
        return null;
      }
      chestIds.add(ch.id);
      const cSlots: (InventorySlot | null)[] = [];
      for (const s of ch.slots) {
        const parsed = parseSlot(s);
        if (parsed === undefined) return null;
        cSlots.push(parsed);
      }
      chests.push({ id: ch.id, gx: ch.gx, gz: ch.gz, revision: ch.revision, slots: cSlots });
    }
  }

  let partnerSlot: InventorySlot | null | undefined;
  if (p.partnerSlot !== undefined) {
    const parsed = parseSlot(p.partnerSlot);
    if (parsed === undefined) return null;
    partnerSlot = parsed;
  }

  if (p.reason !== undefined && (typeof p.reason !== 'string' || p.reason.length > 160)) return null;

  return {
    v: 1,
    type: 'economyState',
    seq: p.seq,
    inventory: { capacity: 20, slots, revision: inv.revision, selectedHotbar: inv.selectedHotbar },
    floats,
    ...(chests ? { chests } : {}),
    ...(partnerSlot !== undefined ? { partnerSlot } : {}),
    ack: p.ack,
    ...(p.actionId ? { actionId: p.actionId } : {}),
    ok: p.ok,
    ...(p.reason ? { reason: p.reason } : {}),
  };
}
