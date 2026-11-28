import { describe, expect, it } from 'vitest';
import { EventBus } from '../src/core/EventBus';
import { Inventory } from '../src/player/Inventory';
import { QuestEngine } from '../src/quests/QuestEngine';
import { ChunkManager } from '../src/world/ChunkManager';
import { islandForChunk } from '../src/world/ChunkLayout';
import { resourcesForIsland } from '../src/world/IslandResources';
import { diveNodes } from '../src/world/DiveLayout';
import { DiveWorld } from '../src/world/DiveWorld';
import { Discovery, minimapSvg } from '../src/world/Navigation';
import { SectorManager } from '../src/world/SectorManager';
import { executeExploreAction } from '../src/net/ExploreAuthority';
import { readExplore, type MapMarker } from '../src/net/ExploreProtocol';

describe('MP-P2P-V9 exploração cooperativa', () => {
  it('permite coleta terrestre em ilha onde só o convidado está, sem duplicação', () => {
    const chunks = new ChunkManager(2089, false, false);
    const dive = new DiveWorld(2089, false);
    const sector = new SectorManager(2089);
    const markers = new Map<'host' | 'guest', MapMarker>();

    // Host está em (0, 0), convidado explora a ilha (0, -1) sem o host ter carregado esse chunk
    const spec = islandForChunk(2089, 0, -1)!;
    const bush = resourcesForIsland(spec).find((r) => r.kind === 'bush')!;

    const guestInv = new Inventory();
    const hostInv = new Inventory();

    const first = executeExploreAction(
      { chunks, dive, sector, markers },
      { owner: 'guest', position: { x: bush.x, y: bush.y, z: bush.z }, inventory: guestInv },
      { kind: 'harvestIsland', resourceId: bush.id }
    );
    expect(first.ok).toBe(true);
    expect(guestInv.getItemCount('fibra') + guestInv.getItemCount('madeira')).toBeGreaterThan(0);

    // Segunda tentativa no mesmo recurso é rejeitada
    const dup = executeExploreAction(
      { chunks, dive, sector, markers },
      { owner: 'host', position: { x: bush.x, y: bush.y, z: bush.z }, inventory: hostInv },
      { kind: 'harvestIsland', resourceId: bush.id }
    );
    expect(dup.ok).toBe(false);

    chunks.dispose();
    dive.dispose();
    sector.dispose();
  });

  it('sincroniza coleta submarina e POIs compartilhados sem duplicação', () => {
    const chunks = new ChunkManager(2089, false, false);
    const dive = new DiveWorld(2089, false);
    const sector = new SectorManager(2089);
    const markers = new Map<'host' | 'guest', MapMarker>();

    const nodes = diveNodes(2089, 1, 1);
    const node = nodes[0];
    const guestInv = new Inventory();
    const hostInv = new Inventory();

    const diveRes = executeExploreAction(
      { chunks, dive, sector, markers },
      { owner: 'guest', position: { x: node.x, y: node.y + 0.4, z: node.z }, inventory: guestInv },
      { kind: 'collectDive', nodeId: node.id }
    );
    expect(diveRes.ok).toBe(true);

    const diveDup = executeExploreAction(
      { chunks, dive, sector, markers },
      { owner: 'host', position: { x: node.x, y: node.y + 0.4, z: node.z }, inventory: hostInv },
      { kind: 'collectDive', nodeId: node.id }
    );
    expect(diveDup.ok).toBe(false);

    const poi = sector.pois.find((p) => p.id === 'boia_vermelha')!;
    const poi1 = executeExploreAction(
      { chunks, dive, sector, markers },
      { owner: 'guest', position: { x: poi.x, y: 0.5, z: poi.z }, inventory: guestInv },
      { kind: 'lootPoi', poiId: 'boia_vermelha' }
    );
    const poi2 = executeExploreAction(
      { chunks, dive, sector, markers },
      { owner: 'host', position: { x: poi.x, y: 0.5, z: poi.z }, inventory: hostInv },
      { kind: 'lootPoi', poiId: 'boia_vermelha' }
    );
    expect(poi1.ok).toBe(true);
    expect(poi2.ok).toBe(false);

    chunks.dispose();
    dive.dispose();
    sector.dispose();
  });

  it('suporta marcadores individuais no mapa, companheiro no minimapa e valida protocolo V9', () => {
    const discovery = new Discovery();
    discovery.visit(0, 0);
    const svg = minimapSvg(
      2089,
      discovery,
      0,
      0,
      2,
      2,
      0,
      false,
      { x: 14, z: -10 },
      [
        { owner: 'host', x: 10, z: 10 },
        { owner: 'guest', x: -12, z: 8 },
      ]
    );
    expect(svg).toContain('#61e8ff');
    expect(svg).toContain('#ffd166');
    expect(svg).toContain('#7ef29a');

    const req = readExplore({
      v: 1,
      type: 'exploreRequest',
      seq: 3,
      actionId: 'exp_3_1',
      command: { kind: 'setMarker', x: 15.5, z: -22.3 },
    });
    expect(req?.type).toBe('exploreRequest');

    const badReq = readExplore({
      v: 1,
      type: 'exploreRequest',
      seq: 4,
      actionId: 'exp_4_1',
      command: { kind: 'harvestIsland', resourceId: 'bad-id' },
    });
    expect(badReq).toBeNull();

    const qe = new QuestEngine(new EventBus());
    const state = readExplore({
      v: 1,
      type: 'exploreState',
      seq: 5,
      ack: 3,
      actionId: 'exp_3_1',
      ok: true,
      discoveredChunks: ['0:0', '0:-1'],
      depletedIsland: ['island:0:-1:bush:0'],
      depletedDive: ['dive:1:1:0'],
      lootedPois: ['boia_vermelha'],
      markers: [{ owner: 'guest', x: 15.5, z: -22.3 }],
      quests: qe.serialize(),
    });
    expect(state?.type).toBe('exploreState');
  });
});
