import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import {
  migrateSaveData,
  SAVE_SCHEMA_VERSION,
  SaveStore,
  type WorldSaveData,
} from '../src/save/Store';
import { Inventory } from '../src/player/Inventory';
import { SurvivalSystem } from '../src/player/Survival';
import { RaftGrid } from '../src/raft/Grid';
import { openChestInventory, saveChestInventory } from '../src/raft/ChestStorage';
import { EventBus } from '../src/core/EventBus';
import { QuestEngine } from '../src/quests/QuestEngine';

function makeSave(opts: { tick: number; mode?: 'solo' | 'coop'; schemaVersion?: number; worldId?: string }): WorldSaveData {
  const hostInv = new Inventory(20);
  hostInv.addItem('madeira', 15);
  const guestInv = new Inventory(20);
  guestInv.addItem('sucata', 9);
  guestInv.addItem('lanca', 1, 19);

  const grid = new RaftGrid(64);
  const chest = grid.placeModule('bau', 0, 0, 0, 20).module!;
  const chestInv = openChestInventory(chest);
  chestInv.addItem('corda', 4);
  saveChestInventory(chest, chestInv);

  const surv = new SurvivalSystem();
  const qe = new QuestEngine(new EventBus());

  return {
    schemaVersion: opts.schemaVersion ?? SAVE_SCHEMA_VERSION,
    ...(opts.mode ? { mode: opts.mode } : {}),
    worldId: opts.worldId ?? 'world_coop_test',
    seed: 2089,
    epoch: 1,
    savedAtIso: '2026-11-28T15:00:00.000Z',
    clock: { tick: opts.tick, elapsedSeconds: opts.tick / 20, timeOfDay: 0.5, dayCount: 2 },
    raftTransform: { x: 12, z: -8, heading: 0.3 },
    playerPosition: { x: 12, y: 0.7, z: -8 },
    inventory: hostInv.serialize(),
    survival: surv.serialize(),
    raft: grid.serialize(),
    quests: qe.serialize(),
    discoveredChunks: ['0:0', '1:0'],
    depletedIslandResources: ['island:1:0:palm:0'],
    depletedDiveResources: ['dive:0:0:0'],
    bossState: { hp: 50, maxHp: 100, state: 'PATROL', resolved: false },
    ...(opts.mode === 'coop'
      ? {
          coopPeers: {
            guest_1: {
              inventory: guestInv.serialize(),
              position: { x: 13.5, y: 0.7, z: -7.5 },
            },
          },
        }
      : {}),
    worldFlags: { wreckLooted: true, buoyInspected: false, sharkRepelledCount: 1 },
  };
}

describe('MP-P2P-V7 salvamento cooperativo', () => {
  it('isola saves solo e cooperativos sem sobrescrever um ao outro', async () => {
    const store = new SaveStore();
    const solo = makeSave({ tick: 100, mode: 'solo', worldId: 'solo_world' });
    const coop = makeSave({ tick: 200, mode: 'coop', worldId: 'coop_world' });

    await store.saveRotating(solo, 'solo');
    await store.saveRotating(coop, 'coop');

    const loadedSolo = await store.loadLatestValid('solo');
    const loadedCoop = await store.loadLatestValid('coop');

    expect(loadedSolo?.data.worldId).toBe('solo_world');
    expect(loadedSolo?.data.mode).toBe('solo');
    expect(loadedCoop?.data.worldId).toBe('coop_world');
    expect(loadedCoop?.data.mode).toBe('coop');
    expect(loadedCoop?.data.coopPeers?.guest_1.inventory.slots[1]?.durability).toBe(19);
    expect(loadedCoop?.data.bossState?.hp).toBe(50);
    expect(loadedCoop?.data.discoveredChunks).toEqual(['0:0', '1:0']);
    expect(loadedCoop?.data.depletedIslandResources).toEqual(['island:1:0:palm:0']);
  });

  it('recupera coop_checkpoint quando coop_slot_a e coop_slot_b estão corrompidos', async () => {
    const store = new SaveStore();
    const cp = makeSave({ tick: 150, mode: 'coop', worldId: 'coop_cp' });
    await store.writeSlot('coop_checkpoint', cp);
    await store.writeSlot('coop_slot_a', makeSave({ tick: 300, mode: 'coop' }));
    await store.writeSlot('coop_slot_b', makeSave({ tick: 250, mode: 'coop' }));

    // Corrompe ambos os slots rotativos coop diretamente no IndexedDB
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('mare_perdida_db', 1);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('saves', 'readwrite');
      tx.objectStore('saves').put({ slotId: 'coop_slot_a', hash: 'bad1', payload: cp });
      tx.objectStore('saves').put({ slotId: 'coop_slot_b', hash: 'bad2', payload: cp });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();

    const recovered = await store.loadLatestValid('coop');
    expect(recovered).not.toBeNull();
    expect(recovered!.slotId).toBe('coop_checkpoint');
    expect(recovered!.recoveredFromCorruption).toBe(true);
    expect(recovered!.data.worldId).toBe('coop_cp');
  });

  it('migra saves antigos schemaVersion 1 mantendo compatibilidade e export/import', () => {
    const store = new SaveStore();
    const legacy = makeSave({ tick: 80, schemaVersion: 1, worldId: 'legacy_v1' });
    delete legacy.mode;
    delete legacy.bossState;

    const migrated = migrateSaveData(legacy);
    expect(migrated).not.toBeNull();
    expect(migrated!.schemaVersion).toBe(SAVE_SCHEMA_VERSION);
    expect(migrated!.mode).toBe('solo');
    expect(migrated!.worldId).toBe('legacy_v1');

    const json = store.exportJson(legacy);
    const parsed = store.parseImportJson(json);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.data.schemaVersion).toBe(SAVE_SCHEMA_VERSION);
      expect(parsed.data.worldId).toBe('legacy_v1');
    }
  });
});
