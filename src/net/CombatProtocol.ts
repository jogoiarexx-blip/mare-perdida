import type { AnimalKind, AnimalState } from '../ai/IslandFauna';
import type { PredatorKind } from '../ai/DivePredators';
import type { SharkState } from '../ai/SharkBoss';

export interface SharkSyncView {
  x: number;
  y: number;
  z: number;
  yaw: number;
  hp: number;
  maxHp: number;
  state: SharkState;
  resolved: boolean;
  swimmer?:boolean;
  warningY?:number;
  warningX?: number;
  warningZ?: number;
}

export interface FaunaSyncView {
  id: string;
  kind: AnimalKind;
  x: number;
  y: number;
  z: number;
  yaw: number;
  hp: number;
  state: AnimalState;
  bagVisible: boolean;
}

export interface PredatorSyncView {
  kind: PredatorKind;
  x: number;
  y: number;
  z: number;
  yaw: number;
  hp: number;
  state: 'patrol' | 'chase' | 'warn' | 'recover' | 'dead';
}

export type CombatAction =
  | { kind: 'strike'; target: 'shark' | 'fauna' | 'predator'; targetId?: string }
  | { kind: 'bait'; x: number; y: number; z: number }
  | { kind: 'repair'; gx: number; gz: number }
  | { kind: 'claimLoot'; lootId: string }
  | { kind: 'revive' };

export type CombatRequest = {
  v: 1;
  type: 'combatRequest';
  seq: number;
  actionId: string;
  command: CombatAction;
};

export type CombatState = {
  v: 1;
  type: 'combatState';
  seq: number;
  ack: number;
  actionId?: string;
  ok: boolean;
  reason?: string;
  shark: SharkSyncView;
  fauna: FaunaSyncView[];
  predators: PredatorSyncView[];
  hostDowned: boolean;
  guestDowned: boolean;
  guestHp: number;
};

const int = (x: unknown, min: number, max: number): x is number =>
  typeof x === 'number' && Number.isSafeInteger(x) && x >= min && x <= max;
const num = (x: unknown, min: number, max: number): x is number =>
  typeof x === 'number' && Number.isFinite(x) && x >= min && x <= max;
const idOk = (x: unknown): x is string => typeof x === 'string' && /^[a-zA-Z0-9_:-]{1,64}$/.test(x);

const SHARK_STATES = new Set<SharkState>(['PATROL', 'TELEGRAPH', 'BITING', 'DISTRACTED', 'REPELLED']);
const ANIMAL_KINDS = new Set<AnimalKind>(['caranguejo', 'javali','tartaruga']);
const ANIMAL_STATES = new Set<AnimalState>(['patrulha','foge', 'persegue', 'prepara', 'recupera', 'retorna', 'morto']);
const PRED_KINDS = new Set<PredatorKind>(['tubarao', 'tubarao_martelo', 'tubarao_abissal', 'moreia', 'agua_viva']);
const PRED_STATES = new Set(['patrol', 'chase', 'warn', 'recover', 'dead']);

export function readCombat(p: any): CombatRequest | CombatState | null {
  if (!p || p.v !== 1 || !int(p.seq, 0, Number.MAX_SAFE_INTEGER)) return null;

  if (p.type === 'combatRequest') {
    if (!idOk(p.actionId) || !p.command || typeof p.command !== 'object') return null;
    const c = p.command;
    let command: CombatAction;
    switch (c.kind) {
      case 'strike':
        if (!['shark', 'fauna', 'predator'].includes(c.target)) return null;
        if (c.targetId !== undefined && !idOk(c.targetId)) return null;
        command = { kind: 'strike', target: c.target, ...(c.targetId ? { targetId: c.targetId } : {}) };
        break;
      case 'bait':
        if (!num(c.x, -1e6, 1e6) || !num(c.y, -200, 200) || !num(c.z, -1e6, 1e6)) return null;
        command = { kind: 'bait', x: c.x, y: c.y, z: c.z };
        break;
      case 'repair':
        if (!int(c.gx, -64, 64) || !int(c.gz, -64, 64)) return null;
        command = { kind: 'repair', gx: c.gx, gz: c.gz };
        break;
      case 'claimLoot':
        if (!idOk(c.lootId)) return null;
        command = { kind: 'claimLoot', lootId: c.lootId };
        break;
      case 'revive':
        command = { kind: 'revive' };
        break;
      default:
        return null;
    }
    return { v: 1, type: 'combatRequest', seq: p.seq, actionId: p.actionId, command };
  }

  if (p.type !== 'combatState' || !int(p.ack, -1, Number.MAX_SAFE_INTEGER) || typeof p.ok !== 'boolean') {
    return null;
  }
  if (p.actionId !== undefined && !idOk(p.actionId)) return null;
  if (p.reason !== undefined && (typeof p.reason !== 'string' || p.reason.length > 160)) return null;
  if (typeof p.hostDowned !== 'boolean' || typeof p.guestDowned !== 'boolean' || !num(p.guestHp, 0, 100)) {
    return null;
  }

  const s = p.shark;
  if (
    !s ||
    !num(s.x, -1e6, 1e6) ||
    !num(s.y, -200, 200) ||
    !num(s.z, -1e6, 1e6) ||
    !num(s.yaw, -Math.PI * 2, Math.PI * 2) ||
    !num(s.hp, 0, 10000) ||
    !num(s.maxHp, 1, 10000) ||
    !SHARK_STATES.has(s.state) ||
    typeof s.resolved !== 'boolean'
  ) {
    return null;
  }
  if ((s.warningX !== undefined && !num(s.warningX, -1e6, 1e6)) || (s.warningZ !== undefined && !num(s.warningZ, -1e6, 1e6))) {
    return null;
  }

  if (!Array.isArray(p.fauna) || p.fauna.length > 8 || !Array.isArray(p.predators) || p.predators.length > 6) {
    return null;
  }
  const fauna: FaunaSyncView[] = [];
  for (const f of p.fauna) {
    if (
      !f ||
      !idOk(f.id) ||
      !ANIMAL_KINDS.has(f.kind) ||
      !num(f.x, -1e6, 1e6) ||
      !num(f.y, -200, 200) ||
      !num(f.z, -1e6, 1e6) ||
      !num(f.yaw, -Math.PI * 2, Math.PI * 2) ||
      !num(f.hp, 0, 1000) ||
      !ANIMAL_STATES.has(f.state) ||
      typeof f.bagVisible !== 'boolean'
    ) {
      return null;
    }
    fauna.push({
      id: f.id,
      kind: f.kind,
      x: f.x,
      y: f.y,
      z: f.z,
      yaw: f.yaw,
      hp: f.hp,
      state: f.state,
      bagVisible: f.bagVisible,
    });
  }

  const predators: PredatorSyncView[] = [];
  for (const pr of p.predators) {
    if (
      !pr ||
      !PRED_KINDS.has(pr.kind) ||
      !num(pr.x, -1e6, 1e6) ||
      !num(pr.y, -200, 200) ||
      !num(pr.z, -1e6, 1e6) ||
      !num(pr.yaw, -Math.PI * 2, Math.PI * 2) ||
      !num(pr.hp, 0, 1000) ||
      !PRED_STATES.has(pr.state)
    ) {
      return null;
    }
    predators.push({
      kind: pr.kind,
      x: pr.x,
      y: pr.y,
      z: pr.z,
      yaw: pr.yaw,
      hp: pr.hp,
      state: pr.state,
    });
  }

  return {
    v: 1,
    type: 'combatState',
    seq: p.seq,
    ack: p.ack,
    ...(p.actionId ? { actionId: p.actionId } : {}),
    ok: p.ok,
    ...(p.reason ? { reason: p.reason } : {}),
    shark: {
      x: s.x,
      y: s.y,
      z: s.z,
      yaw: s.yaw,
      hp: s.hp,
      maxHp: s.maxHp,
      state: s.state,
      resolved: s.resolved,
      ...(s.swimmer===true?{swimmer:true}:{}),
      ...(num(s.warningY,-200,200)?{warningY:s.warningY}:{}),
      ...(s.warningX !== undefined ? { warningX: s.warningX, warningZ: s.warningZ } : {}),
    },
    fauna,
    predators,
    hostDowned: p.hostDowned,
    guestDowned: p.guestDowned,
    guestHp: p.guestHp,
  };
}
