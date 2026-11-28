import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { EventBus } from '../src/core/EventBus';
import { SharkBoss } from '../src/ai/SharkBoss';
import { IslandFauna } from '../src/ai/IslandFauna';
import { DivePredators } from '../src/ai/DivePredators';
import { Inventory } from '../src/player/Inventory';
import { RaftGrid } from '../src/raft/Grid';
import {
  bossHpMultiplier,
  CombatCooldownTracker,
  executeCombatAction,
} from '../src/net/CombatAuthority';
import { readCombat } from '../src/net/CombatProtocol';

function makeWorld(nowMs = 1000) {
  const scene = new THREE.Scene();
  const bus = new EventBus();
  const shark = new SharkBoss(scene, bus);
  const fauna = new IslandFauna();
  const predators = new DivePredators();
  const grid = new RaftGrid(64);
  const cooldowns = new CombatCooldownTracker();
  return {
    shark,
    fauna,
    predators,
    grid,
    raftToLocal: (wx: number, wz: number) => ({ gx: Math.round(wx), gz: Math.round(wz) }),
    cooldowns,
    nowMs,
  };
}

describe('MP-P2P-V8 combate cooperativo', () => {
  it('escala HP do chefe conforme número de jogadores sem reduzir HP em combate', () => {
    expect(bossHpMultiplier(1)).toBe(1);
    expect(bossHpMultiplier(2)).toBeCloseTo(1.55);
    expect(bossHpMultiplier(4)).toBeCloseTo(2.65);

    const world = makeWorld();
    world.shark.setPlayerCount(2);
    expect(world.shark.maxHp).toBe(155);
    expect(world.shark.hp).toBe(155);

    world.shark.takeDamage(50);
    expect(world.shark.hp).toBe(105);
    // Desconexão de um jogador não altera vida atual retroativamente
    world.shark.setPlayerCount(1);
    expect(world.shark.hp).toBe(105);
  });

  it('valida alcance, equipamento e cooldown em ataques ao chefe', () => {
    const world = makeWorld(1000);
    const inv = new Inventory();
    inv.addItem('lanca', 1, 30);

    // Longe do tubarão (tubarão inicia em 14,0,14)
    const far = executeCombatAction(
      world,
      { actorId: 'guest', position: { x: 0, y: 0.5, z: 0 }, downed: false, inventory: inv },
      { kind: 'strike', target: 'shark' }
    );
    expect(far.ok).toBe(false);

    // Perto do tubarão, primeiro golpe acerta
    world.nowMs = 2000;
    const hit1 = executeCombatAction(
      world,
      { actorId: 'guest', position: { x: 12, y: 0.5, z: 14 }, downed: false, inventory: inv },
      { kind: 'strike', target: 'shark' }
    );
    expect(hit1.ok).toBe(true);
    expect(world.shark.hp).toBe(75);
    expect(inv.slots[0]?.durability).toBe(28);

    // Spam antes de 500 ms é bloqueado pelo cooldown
    world.nowMs = 2200;
    const spam = executeCombatAction(
      world,
      { actorId: 'guest', position: { x: 12, y: 0.5, z: 14 }, downed: false, inventory: inv },
      { kind: 'strike', target: 'shark' }
    );
    expect(spam.ok).toBe(false);
    expect(world.shark.hp).toBe(75);
  });

  it('impede ação de jogador incapacitado e permite resgate pelo parceiro próximo', () => {
    const world = makeWorld(1000);
    const downedInv = new Inventory();
    downedInv.addItem('lanca', 1, 30);
    const rescuerInv = new Inventory();

    const blocked = executeCombatAction(
      world,
      { actorId: 'guest', position: { x: 12, y: 0.5, z: 14 }, downed: true, inventory: downedInv },
      { kind: 'strike', target: 'shark' }
    );
    expect(blocked.ok).toBe(false);

    // Resgate longe falha
    const tooFar = executeCombatAction(
      world,
      { actorId: 'host', position: { x: 0, y: 0.5, z: 0 }, downed: false, inventory: rescuerInv },
      { kind: 'revive' },
      { x: 10, y: 0.5, z: 0 },
      true
    );
    expect(tooFar.ok).toBe(false);

    // Resgate próximo sucede
    const revived = executeCombatAction(
      world,
      { actorId: 'host', position: { x: 8.5, y: 0.5, z: 0 }, downed: false, inventory: rescuerInv },
      { kind: 'revive' },
      { x: 10, y: 0.5, z: 0 },
      true
    );
    expect(revived.ok).toBe(true);
    expect(revived.revivedPartner).toBe(true);
  });

  it('permite reparo cooperativo e valida protocolo/interpolação de rede', () => {
    const world = makeWorld(1000);
    const cell = world.grid.getFoundation(0, 0)!;
    cell.hp = 40;
    const inv = new Inventory();
    inv.addItem('martelo_reparo', 1, 20);

    const rep = executeCombatAction(
      world,
      { actorId: 'guest', position: { x: 0, y: 0.5, z: 0 }, downed: false, inventory: inv },
      { kind: 'repair', gx: 0, gz: 0 }
    );
    expect(rep.ok).toBe(true);
    expect(rep.repairedCell).toBe(true);
    expect(cell.hp).toBe(cell.maxHp);

    // Protocolo V8
    const req = readCombat({
      v: 1,
      type: 'combatRequest',
      seq: 5,
      actionId: 'cbt_5_1',
      command: { kind: 'strike', target: 'shark' },
    });
    expect(req?.type).toBe('combatRequest');

    const badReq = readCombat({
      v: 1,
      type: 'combatRequest',
      seq: 6,
      actionId: 'cbt_6_1',
      command: { kind: 'strike', target: 'dragon' },
    });
    expect(badReq).toBeNull();

    const snap = world.shark.getNetworkSnapshot();
    const state = readCombat({
      v: 1,
      type: 'combatState',
      seq: 7,
      ack: 5,
      actionId: 'cbt_5_1',
      ok: true,
      shark: { ...snap, x: 5, z: 5, hp: 120, maxHp: 155 },
      fauna: [],
      predators: [{ kind: 'moreia', x: 2, y: -3, z: 2, yaw: 0.5, hp: 45, state: 'chase' }],
      hostDowned: false,
      guestDowned: false,
      guestHp: 88,
    });
    expect(state?.type).toBe('combatState');
    if (state?.type === 'combatState') {
      const clientShark = new SharkBoss(new THREE.Scene(), new EventBus());
      clientShark.applyNetworkSnapshot(state.shark, 0.05, 1.0);
      expect(clientShark.hp).toBe(120);
      expect(clientShark.maxHp).toBe(155);
    }
  });
});
