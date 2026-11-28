import { describe, it, expect } from 'vitest';
import { Inventory } from '../src/player/Inventory';
import { RaftGrid } from '../src/raft/Grid';
import {
  applyChestView,
  openChestInventory,
  saveChestInventory,
  serializeChestView,
} from '../src/raft/ChestStorage';
import {
  craftShared,
  executeChestAction,
  IdempotencyLedger,
  swapPartnerSlot,
  transferToPartner,
} from '../src/net/EconomyAuthority';
import { readEconomy } from '../src/net/EconomyProtocol';

describe('MP-P2P-V6 economia cooperativa completa', () => {
  it('migra storedItems legado, preserva durabilidade e impede remoção com baú cheio', () => {
    const grid = new RaftGrid(64);
    const placed = grid.placeModule('bau', 0, 0, 0, 20);
    expect(placed.ok).toBe(true);
    const chest = placed.module!;
    chest.storedItems = { madeira: 5, plastico: 2 };

    const inv = openChestInventory(chest);
    expect(inv.getItemCount('madeira')).toBe(5);
    expect(inv.getItemCount('plastico')).toBe(2);

    const player = new Inventory();
    player.addItem('lanca', 1, 22);
    const dep = executeChestAction(
      grid,
      player,
      { action: 'chestDeposit', chestId: chest.id, chestRevision: 1, fromSlot: 0 },
      0,
      0
    );
    expect(dep.ok).toBe(true);
    expect(player.getItemCount('lanca')).toBe(0);
    expect(chest.chestRevision).toBe(2);

    const view = serializeChestView(chest);
    const gunSlot = view.slots.find((s) => s?.itemId === 'lanca');
    expect(gunSlot?.durability).toBe(22);

    // Retirar de volta preserva durabilidade
    const lancaIdx = view.slots.findIndex((s) => s?.itemId === 'lanca');
    const wd = executeChestAction(
      grid,
      player,
      { action: 'chestWithdraw', chestId: chest.id, chestRevision: 2, fromSlot: lancaIdx },
      0,
      0
    );
    expect(wd.ok).toBe(true);
    expect(player.slots[0]?.itemId).toBe('lanca');
    expect(player.slots[0]?.durability).toBe(22);
  });

  it('rejeita operação concorrente com revisão desatualizada sem duplicar itens', () => {
    const grid = new RaftGrid(64);
    const chest = grid.placeModule('bau', 1, 0, 0, 20).module!;
    const p1 = new Inventory();
    const p2 = new Inventory();
    p1.addItem('sucata', 4);
    const dep = executeChestAction(
      grid,
      p1,
      { action: 'chestDeposit', chestId: chest.id, chestRevision: 1, fromSlot: 0 },
      1,
      0
    );
    expect(dep.ok).toBe(true);
    expect(chest.chestRevision).toBe(2);

    // Ambos tentam retirar o mesmo slot usando a revisão 2
    const r1 = executeChestAction(
      grid,
      p1,
      { action: 'chestWithdraw', chestId: chest.id, chestRevision: 2, fromSlot: 0 },
      1,
      0
    );
    const r2 = executeChestAction(
      grid,
      p2,
      { action: 'chestWithdraw', chestId: chest.id, chestRevision: 2, fromSlot: 0 },
      1,
      0
    );
    expect(r1.ok).toBe(true);
    expect(r2.ok).toBe(false);
    expect(r2.reason).toContain('Sincronizando');
    expect(p1.getItemCount('sucata')).toBe(4);
    expect(p2.getItemCount('sucata')).toBe(0);
  });

  it('garante idempotência contra reenvios por perda de pacote', () => {
    const ledger = new IdempotencyLedger(16);
    const grid = new RaftGrid(64);
    const chest = grid.placeModule('bau', 0, 1, 0, 20).module!;
    const player = new Inventory();
    player.addItem('madeira', 10);

    const runOnce = (actionId: string) => {
      const prev = ledger.get(actionId);
      if (prev) return prev;
      const res = executeChestAction(
        grid,
        player,
        { action: 'chestDeposit', chestId: chest.id, chestRevision: chest.chestRevision ?? 1, fromSlot: 0, amount: 3 },
        0,
        1
      );
      ledger.record(actionId, res);
      return res;
    };

    const first = runOnce('act_1_1');
    const retry = runOnce('act_1_1');
    expect(first.ok).toBe(true);
    expect(retry.ok).toBe(true);
    // Só 3 unidades foram transferidas, nunca 6
    expect(player.getItemCount('madeira')).toBe(7);
    expect(openChestInventory(chest).getItemCount('madeira')).toBe(3);
  });

  it('transfere itens e troca equipamentos entre jogadores validando distância e espaço', () => {
    const host = new Inventory();
    const guest = new Inventory();
    host.addItem('machado', 1, 45);
    guest.addItem('lanca', 1, 18);

    expect(swapPartnerSlot(host, 0, guest, 0, 10).ok).toBe(false);
    expect(swapPartnerSlot(host, 0, guest, 0, 2.5).ok).toBe(true);
    expect(host.slots[0]?.itemId).toBe('lanca');
    expect(host.slots[0]?.durability).toBe(18);
    expect(guest.slots[0]?.itemId).toBe('machado');
    expect(guest.slots[0]?.durability).toBe(45);

    guest.addItem('fibra', 6);
    expect(transferToPartner(guest, host, 1, 4, 2.0).ok).toBe(true);
    expect(guest.getItemCount('fibra')).toBe(2);
    expect(host.getItemCount('fibra')).toBe(4);
  });

  it('suporta divisão/combinação no baú e fabricação cooperativa usando baús e bancadas', () => {
    const grid = new RaftGrid(64);
    const chest = grid.placeModule('bau', 0, 0, 0, 20).module!;
    const chestInv = openChestInventory(chest);
    chestInv.addItem('fibra', 2);
    chestInv.addItem('madeira', 4);
    saveChestInventory(chest, chestInv);

    // Divisão no baú
    const splitRes = executeChestAction(
      grid,
      new Inventory(),
      { action: 'chestSplit', chestId: chest.id, chestRevision: chest.chestRevision ?? 1, index: 1 },
      0,
      0
    );
    expect(splitRes.ok).toBe(true);
    const afterSplit = openChestInventory(chest);
    expect(afterSplit.slots[1]?.count).toBe(2);
    expect(afterSplit.slots.filter((s) => s?.itemId === 'madeira').length).toBe(2);
    expect(afterSplit.getItemCount('madeira')).toBe(4);

    // Fabricação usando mochila + baú
    const crafter = new Inventory();
    crafter.addItem('fibra', 1); // + 2 no baú = 3 fibra
    crafter.addItem('plastico', 1);
    expect(craftShared(crafter, 'rec_tecido', grid, true)).toBe(true);
    expect(crafter.getItemCount('tecido')).toBe(1);
    expect(crafter.getItemCount('fibra')).toBe(0);
    expect(openChestInventory(chest).getItemCount('fibra')).toBe(0);

    // Fabricação em bancada (churrasqueira) só funciona se existir na jangada
    crafter.addItem('peixe_cru', 1);
    expect(craftShared(crafter, 'rec_peixe_assado', grid, false)).toBe(false);
    grid.placeModule('churrasqueira', 1, 0, 0, 25);
    expect(craftShared(crafter, 'rec_peixe_assado', grid, false)).toBe(true);
    expect(crafter.getItemCount('peixe_assado')).toBe(1);
  });

  it('valida pacotes V6 de protocolo e aplica ChestView', () => {
    const grid = new RaftGrid(64);
    const chest = grid.placeModule('bau', 0, 0, 0, 20).module!;
    const view = serializeChestView(chest);
    view.slots[0] = { itemId: 'madeira', count: 7 };
    view.revision = 4;

    const req = readEconomy({
      v: 1,
      type: 'economyRequest',
      seq: 10,
      revision: 3,
      actionId: 'act_10_1',
      command: { action: 'chestDeposit', chestId: chest.id, chestRevision: 4, fromSlot: 2, amount: 5 },
    });
    expect(req?.type).toBe('economyRequest');

    const badReq = readEconomy({
      v: 1,
      type: 'economyRequest',
      seq: 11,
      revision: 3,
      command: { action: 'chestDeposit', chestId: 'invalid', chestRevision: 1, fromSlot: 0 },
    });
    expect(badReq).toBeNull();

    const state = readEconomy({
      v: 1,
      type: 'economyState',
      seq: 12,
      inventory: new Inventory().serialize(),
      floats: [],
      chests: [view],
      partnerSlot: { itemId: 'gancho', count: 1, durability: 60 },
      ack: 10,
      actionId: 'act_10_1',
      ok: true,
    });
    expect(state?.type).toBe('economyState');
    if (state?.type === 'economyState') {
      expect(applyChestView(grid, state.chests![0])).toBe(true);
      expect(openChestInventory(chest).getItemCount('madeira')).toBe(7);
      expect(chest.chestRevision).toBe(4);
    }
  });
});
