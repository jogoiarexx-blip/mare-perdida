import {isLighthouseId} from '../world/LighthouseRoute';
import type { SerializedQuestEngine } from '../quests/QuestEngine';
import { validDiveId } from '../world/DiveLayout';
import { validResourceId } from '../world/IslandResources';
import { validDiscoveredChunk } from '../world/Navigation';

export interface MapMarker {
  owner: 'host' | 'guest';
  x: number;
  z: number;
}

export type ExploreAction =
  | { kind:'fish' }
  | { kind:'station'; station:'purificador'|'radio'|'cama'|'motor' }
  | { kind:'green'; point:'green_spring'|'green_bento'|'green_stock' }
  | { kind:'lighthouse'; siteId:string }
  | { kind: 'harvestIsland'; resourceId: string }
  | { kind: 'collectDive'; nodeId: string }
  | { kind: 'lootPoi'; poiId: 'destrocos_radio' | 'boia_vermelha' }
  | { kind: 'setMarker'; x: number; z: number };

export type ExploreRequest = {
  v: 1;
  type: 'exploreRequest';
  seq: number;
  actionId: string;
  command: ExploreAction;
};

export type ExploreState = {
  v: 1;
  type: 'exploreState';
  seq: number;
  ack: number;
  actionId?: string;
  ok: boolean;
  reason?: string;
  discoveredChunks: string[];
  depletedIsland: string[];
  depletedDive: string[];
  lootedPois: string[];
  markers: MapMarker[];
  quests: SerializedQuestEngine;
  world?: {seed:number;islandVersion:1|2};
};

const int = (x: unknown, min: number, max: number): x is number =>
  typeof x === 'number' && Number.isSafeInteger(x) && x >= min && x <= max;
const num = (x: unknown, min: number, max: number): x is number =>
  typeof x === 'number' && Number.isFinite(x) && x >= min && x <= max;
const idOk = (x: unknown): x is string => typeof x === 'string' && /^[a-zA-Z0-9_:-]{1,64}$/.test(x);

export function readExplore(p: any): ExploreRequest | ExploreState | null {
  if (!p || p.v !== 1 || !int(p.seq, 0, Number.MAX_SAFE_INTEGER)) return null;

  if (p.type === 'exploreRequest') {
    if (!idOk(p.actionId) || !p.command || typeof p.command !== 'object') return null;
    const c = p.command;
    let command: ExploreAction;
    switch (c.kind) {
      case 'fish':
        command={kind:'fish'};
        break;
      case 'station':
        if(!['purificador','radio','cama','motor'].includes(c.station))return null;
        command={kind:'station',station:c.station};
        break;
      case 'green':
        if(!['green_spring','green_bento','green_stock'].includes(c.point))return null;
        command={kind:'green',point:c.point};
        break;
      case 'lighthouse':
        if(!isLighthouseId(c.siteId))return null;
        command={kind:'lighthouse',siteId:c.siteId};
        break;
      case 'harvestIsland':
        if (!validResourceId(c.resourceId)) return null;
        command = { kind: 'harvestIsland', resourceId: c.resourceId };
        break;
      case 'collectDive':
        if (!validDiveId(c.nodeId)) return null;
        command = { kind: 'collectDive', nodeId: c.nodeId };
        break;
      case 'lootPoi':
        if (c.poiId !== 'destrocos_radio' && c.poiId !== 'boia_vermelha') return null;
        command = { kind: 'lootPoi', poiId: c.poiId };
        break;
      case 'setMarker':
        if (!num(c.x, -1e6, 1e6) || !num(c.z, -1e6, 1e6)) return null;
        command = { kind: 'setMarker', x: c.x, z: c.z };
        break;
      default:
        return null;
    }
    return { v: 1, type: 'exploreRequest', seq: p.seq, actionId: p.actionId, command };
  }

  if (p.type !== 'exploreState' || !int(p.ack, -1, Number.MAX_SAFE_INTEGER) || typeof p.ok !== 'boolean') {
    return null;
  }
  if (p.actionId !== undefined && !idOk(p.actionId)) return null;
  if (p.reason !== undefined && (typeof p.reason !== 'string' || p.reason.length > 160)) return null;

  if (
    !Array.isArray(p.discoveredChunks) ||
    p.discoveredChunks.length > 512 ||
    !p.discoveredChunks.every(validDiscoveredChunk) ||
    !Array.isArray(p.depletedIsland) ||
    p.depletedIsland.length > 512 ||
    !p.depletedIsland.every(validResourceId) ||
    !Array.isArray(p.depletedDive) ||
    p.depletedDive.length > 512 ||
    !p.depletedDive.every(validDiveId) ||
    !Array.isArray(p.lootedPois) ||
    p.lootedPois.length > 16 ||
    !p.lootedPois.every((id: unknown) => typeof id === 'string' && id.length <= 40) ||
    !Array.isArray(p.markers) ||
    p.markers.length > 8 ||
    !p.quests ||
    typeof p.quests !== 'object'
  ) {
    return null;
  }

  const markers: MapMarker[] = [];
  for (const m of p.markers) {
    if (!m || (m.owner !== 'host' && m.owner !== 'guest') || !num(m.x, -1e6, 1e6) || !num(m.z, -1e6, 1e6)) {
      return null;
    }
    markers.push({ owner: m.owner, x: m.x, z: m.z });
  }

  return {
    v: 1,
    type: 'exploreState',
    seq: p.seq,
    ack: p.ack,
    ...(p.actionId ? { actionId: p.actionId } : {}),
    ok: p.ok,
    ...(p.reason ? { reason: p.reason } : {}),
    discoveredChunks: [...p.discoveredChunks],
    depletedIsland: [...p.depletedIsland],
    depletedDive: [...p.depletedDive],
    lootedPois: [...p.lootedPois],
    markers,
    quests: p.quests as SerializedQuestEngine,
    ...(p.world && Number.isSafeInteger(p.world.seed) && [1,2].includes(p.world.islandVersion)
      ? {world:{seed:p.world.seed,islandVersion:p.world.islandVersion}} : {}),
  };
}
