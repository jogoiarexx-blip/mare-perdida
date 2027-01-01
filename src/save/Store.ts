import { validDiveId } from '../world/DiveLayout';
import { validAnimalDelta, type AnimalDelta } from '../ai/IslandFauna';
import { validDiscoveredChunk } from '../world/Navigation';
import { validResourceId } from '../world/IslandResources';
import type { SerializedInventory } from '../player/Inventory';
import type { SurvivalState } from '../player/Survival';
import type { SerializedRaftGrid } from '../raft/Grid';
import type { SerializedQuestEngine } from '../quests/QuestEngine';
import type { SerializedSharkBoss } from '../ai/SharkBoss';

export const SAVE_SCHEMA_VERSION = 2;

export type SaveScope = 'solo' | 'coop';

export type SaveSlotId =
  | 'slot_a'
  | 'slot_b'
  | 'checkpoint'
  | 'coop_slot_a'
  | 'coop_slot_b'
  | 'coop_checkpoint';

export interface CoopPeerSaveState {
  inventory: SerializedInventory;
  position: {
    x: number;
    y: number;
    z: number;
  };
  survival?: SurvivalState;
}

export interface WorldSaveData {
  schemaVersion: number;
  mode?: SaveScope;
  worldId: string;
  seed: number;
  islandVersion?: 1 | 2;
  epoch: number;
  savedAtIso: string;
  clock: {
    tick: number;
    elapsedSeconds: number;
    timeOfDay: number;
    dayCount: number;
  };
  raftTransform: {
    x: number;
    z: number;
    heading: number;
  };
  playerPosition: {
    x: number;
    y: number;
    z: number;
  };
  inventory: SerializedInventory;
  survival: SurvivalState;
  raft: SerializedRaftGrid;
  quests: SerializedQuestEngine;
  depletedIslandResources?: string[];
  discoveredChunks?: string[];
  animalDeltas?: AnimalDelta[];
  depletedDiveResources?: string[];
  bossState?: SerializedSharkBoss;
  coopPeers?: Record<string, CoopPeerSaveState>;
  worldFlags: {
    wreckLooted: boolean;
    buoyInspected: boolean;
    sharkRepelledCount: number;
  };
}

export interface StoredSlotEnvelope {
  slotId: SaveSlotId;
  hash: string;
  payload: WorldSaveData;
}

export interface GameOptions {
  hudScale: number;
  fov: number;
  mouseSensitivity: number;
  cameraBob: boolean;
  highContrast: boolean;
  quality: 'alto' | 'medio' | 'baixo';
  waterDetail:boolean;
  particles:boolean;
  viewDistance:number;
  canopyDistance:number;
  resolutionScale:number;
  showFps:boolean;
  masterVolume: number;
  effectsVolume: number;
  ambienceVolume: number;
  shadows: boolean;
  autoCollectNear: boolean;
  touchControls: 'auto' | 'on' | 'off';
}

export function graphicsProfile(quality:GameOptions['quality']){
  const low=quality==='baixo',high=quality==='alto';
  return {quality,shadows:high,waterDetail:!low,particles:!low,
    viewDistance:high?105:low?78:94,canopyDistance:high?1:low?.62:.8,
    resolutionScale:high?1:low?.8:.9};
}
export const DEFAULT_OPTIONS: GameOptions = {
  hudScale: 1,
  fov: 72,
  mouseSensitivity: 1,
  cameraBob: true,
  highContrast: false,
  quality: 'alto',
  waterDetail:true,particles:true,viewDistance:105,canopyDistance:1,resolutionScale:1,showFps:false,
  masterVolume: 0.55,
  effectsVolume: 1,
  ambienceVolume: 1,
  shadows: true,
  autoCollectNear: false,
  touchControls: 'auto',
};

const DB_NAME = 'mare_perdida_db';
const DB_VERSION = 1;
const STORE_SAVES = 'saves';
const OPTIONS_KEY = 'mare_perdida_options_v1';

/** Hash determinístico FNV-1a 32-bit para detectar corrupção acidental de slot. */
export function computeSaveHash(data: WorldSaveData): string {
  const json = JSON.stringify(data);
  let h = 2166136261 >>> 0;
  for (let i = 0; i < json.length; i++) {
    h ^= json.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export function validateSaveData(raw: unknown): raw is WorldSaveData {
  if (!raw || typeof raw !== 'object') return false;
  const obj = raw as Partial<WorldSaveData>;
  if (
    typeof obj.schemaVersion !== 'number' ||
    (obj.schemaVersion !== 1 && obj.schemaVersion !== SAVE_SCHEMA_VERSION)
  ) {
    return false;
  }
  if (obj.mode !== undefined && obj.mode !== 'solo' && obj.mode !== 'coop') return false;
  if (
    typeof obj.worldId !== 'string' ||
    typeof obj.seed !== 'number' ||
    !obj.clock ||
    !obj.inventory ||
    !obj.survival ||
    !obj.raft ||
    !Array.isArray(obj.raft.foundations) ||
    !obj.quests
  ) {
    return false;
  }
  if (
    obj.depletedIslandResources !== undefined &&
    (!Array.isArray(obj.depletedIslandResources) || !obj.depletedIslandResources.every(validResourceId))
  ) {
    return false;
  }
  if (
    obj.discoveredChunks !== undefined &&
    (!Array.isArray(obj.discoveredChunks) || !obj.discoveredChunks.every(validDiscoveredChunk))
  ) {
    return false;
  }
  if (
    obj.animalDeltas !== undefined &&
    (!Array.isArray(obj.animalDeltas) || !obj.animalDeltas.every(validAnimalDelta))
  ) {
    return false;
  }
  if (
    obj.depletedDiveResources !== undefined &&
    (!Array.isArray(obj.depletedDiveResources) || !obj.depletedDiveResources.every(validDiveId))
  ) {
    return false;
  }
  if (obj.coopPeers !== undefined) {
    if (!obj.coopPeers || typeof obj.coopPeers !== 'object' || Array.isArray(obj.coopPeers)) return false;
    for (const peer of Object.values(obj.coopPeers)) {
      if (
        !peer ||
        typeof peer !== 'object' ||
        !peer.inventory ||
        !Array.isArray(peer.inventory.slots) ||
        !peer.position ||
        typeof peer.position.x !== 'number' ||
        typeof peer.position.y !== 'number' ||
        typeof peer.position.z !== 'number'
      ) {
        return false;
      }
    }
  }
  return true;
}

/**
 * Migra saves antigos (schemaVersion 1) para a versão atual sem perda de dados.
 */
export function migrateSaveData(raw: unknown): WorldSaveData | null {
  if (!validateSaveData(raw)) return null;
  if (raw.schemaVersion === SAVE_SCHEMA_VERSION) {
    return {
      ...raw,
      mode: raw.mode ?? 'solo',
    };
  }
  return {
    ...raw,
    schemaVersion: SAVE_SCHEMA_VERSION,
    mode: raw.mode ?? 'solo',
  };
}

/**
 * Persistência IndexedDB com slots rotativos A/B separados para Solo e Cooperativo,
 * checkpoint automático e recuperação de saves corrompidos.
 */
export class SaveStore {
  private nextSlot: Record<SaveScope, 'a' | 'b'> = {
    solo: 'a',
    coop: 'a',
  };

  private openDb(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        reject(new Error('IndexedDB indisponível neste ambiente.'));
        return;
      }
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_SAVES)) {
          db.createObjectStore(STORE_SAVES, { keyPath: 'slotId' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error('Erro ao abrir IndexedDB.'));
    });
  }

  private slotNames(scope: SaveScope): { a: SaveSlotId; b: SaveSlotId; checkpoint: SaveSlotId } {
    return scope === 'coop'
      ? { a: 'coop_slot_a', b: 'coop_slot_b', checkpoint: 'coop_checkpoint' }
      : { a: 'slot_a', b: 'slot_b', checkpoint: 'checkpoint' };
  }

  async saveRotating(data: WorldSaveData, scope: SaveScope = data.mode ?? 'solo'): Promise<SaveSlotId> {
    const names = this.slotNames(scope);
    const turn = this.nextSlot[scope];
    this.nextSlot[scope] = turn === 'a' ? 'b' : 'a';
    const slotId = turn === 'a' ? names.a : names.b;
    await this.writeSlot(slotId, { ...data, mode: scope });
    return slotId;
  }

  async writeSlot(slotId: SaveSlotId, data: WorldSaveData): Promise<void> {
    const db = await this.openDb();
    try {
      const envelope: StoredSlotEnvelope = {
        slotId,
        hash: computeSaveHash(data),
        payload: data,
      };
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_SAVES, 'readwrite');
        tx.objectStore(STORE_SAVES).put(envelope);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('Falha ao gravar save.'));
      });
    } finally {
      db.close();
    }
  }

  async readRawSlot(slotId: SaveSlotId): Promise<StoredSlotEnvelope | null> {
    const db = await this.openDb();
    try {
      return await new Promise<StoredSlotEnvelope | null>((resolve, reject) => {
        const tx = db.transaction(STORE_SAVES, 'readonly');
        const req = tx.objectStore(STORE_SAVES).get(slotId);
        req.onsuccess = () => resolve((req.result as StoredSlotEnvelope | undefined) ?? null);
        req.onerror = () => reject(req.error ?? new Error('Falha ao ler save.'));
      });
    } finally {
      db.close();
    }
  }

  /**
   * Lê os slots rotativos do escopo (solo ou coop) ordenados do mais recente ao mais antigo,
   * retornando o primeiro íntegro (com fallback automático para checkpoint).
   */
  async loadLatestValid(
    scope: SaveScope = 'solo'
  ): Promise<{ data: WorldSaveData; slotId: string; recoveredFromCorruption: boolean } | null> {
    const names = this.slotNames(scope);
    const candidates = (await Promise.all([this.readRawSlot(names.a), this.readRawSlot(names.b)])).filter(
      (e): e is StoredSlotEnvelope => e !== null
    );

    if (candidates.length === 0) {
      const cp = await this.readRawSlot(names.checkpoint);
      if (cp && validateSaveData(cp.payload) && computeSaveHash(cp.payload) === cp.hash) {
        const migrated = migrateSaveData(cp.payload);
        if (migrated) return { data: migrated, slotId: names.checkpoint, recoveredFromCorruption: false };
      }
      return null;
    }

    candidates.sort((a, b) => (b.payload?.clock?.tick ?? 0) - (a.payload?.clock?.tick ?? 0));

    let sawCorrupted = false;
    for (const env of candidates) {
      if (validateSaveData(env.payload) && computeSaveHash(env.payload) === env.hash) {
        const migrated = migrateSaveData(env.payload);
        if (migrated) {
          return {
            data: migrated,
            slotId: env.slotId,
            recoveredFromCorruption: sawCorrupted,
          };
        }
      }
      sawCorrupted = true;
    }

    const cp = await this.readRawSlot(names.checkpoint);
    if (cp && validateSaveData(cp.payload) && computeSaveHash(cp.payload) === cp.hash) {
      const migrated = migrateSaveData(cp.payload);
      if (migrated) {
        return { data: migrated, slotId: names.checkpoint, recoveredFromCorruption: true };
      }
    }
    return null;
  }

  exportJson(data: WorldSaveData): string {
    return JSON.stringify(
      {
        format: 'mare-perdida-save',
        hash: computeSaveHash(data),
        payload: data,
      },
      null,
      2
    );
  }

  parseImportJson(rawText: string): { ok: true; data: WorldSaveData } | { ok: false; error: string } {
    try {
      const parsed = JSON.parse(rawText) as { format?: string; hash?: string; payload?: unknown };
      if (!parsed || parsed.format !== 'mare-perdida-save' || !validateSaveData(parsed.payload)) {
        return { ok: false, error: 'Arquivo de save inválido ou versão incompatível.' };
      }
      if (parsed.hash && computeSaveHash(parsed.payload) !== parsed.hash) {
        return { ok: false, error: 'Falha na verificação de integridade (hash divergente).' };
      }
      const migrated = migrateSaveData(parsed.payload);
      if (!migrated) {
        return { ok: false, error: 'Falha ao migrar versão do save.' };
      }
      return { ok: true, data: migrated };
    } catch {
      return { ok: false, error: 'JSON malformado ao importar save.' };
    }
  }

  loadOptions(): GameOptions {
    try {
      if (typeof localStorage === 'undefined') return { ...DEFAULT_OPTIONS };
      const raw = localStorage.getItem(OPTIONS_KEY);
      if (!raw) return typeof matchMedia==='function'&&matchMedia('(pointer:coarse)').matches
        ? {...DEFAULT_OPTIONS,...graphicsProfile(navigator.hardwareConcurrency<=4?'baixo':'medio')}:{...DEFAULT_OPTIONS};
      const saved=JSON.parse(raw) as Partial<GameOptions>;
      const opts={...DEFAULT_OPTIONS,...graphicsProfile(saved.quality??'alto'),...saved};
      const clamp=(v:number,min:number,max:number)=>Number.isFinite(v)?Math.max(min,Math.min(max,v)):max;
      opts.viewDistance=clamp(opts.viewDistance,70,110);
      opts.resolutionScale=clamp(opts.resolutionScale,.6,1);
      opts.canopyDistance=clamp(opts.canopyDistance,.5,1);
      return opts;
    } catch {
      return { ...DEFAULT_OPTIONS };
    }
  }

  saveOptions(opts: GameOptions): void {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(OPTIONS_KEY, JSON.stringify(opts));
      }
    } catch {
      // ignora erro de quota
    }
  }
}
