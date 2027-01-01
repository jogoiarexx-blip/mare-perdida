import { CAST_RANGE, findSchools, SCHOOL_NAMES } from '../world/Shoals';
import type { Inventory } from '../player/Inventory';
import type { ChunkManager } from '../world/ChunkManager';
import type { DiveWorld } from '../world/DiveWorld';
import type { SectorManager } from '../world/SectorManager';
import type { ExploreAction, MapMarker } from './ExploreProtocol';

export interface ExploreWorldContext {
  chunks: ChunkManager;
  dive: DiveWorld;
  sector: SectorManager;
  markers: Map<'host' | 'guest', MapMarker>;
  interact?: (actor:ExploreActorContext,command:Extract<ExploreAction,{kind:'green'|'station'}>)=>ExploreResult;
  fishing?: {
    seed:number;
    time:number;
    lastCast:Record<'host'|'guest',number>;
    caught:(owner:'host'|'guest',count:number,name?:string)=>void;
  };
  visitLighthouse?: (actor:ExploreActorContext,siteId:string)=>ExploreResult;
  onPoiLooted?: (poiId: 'destrocos_radio' | 'boia_vermelha') => void;
  onLootCollected?: (items: ReadonlyArray<{ itemId: string; count: number }>, source: string) => void;
}

export interface ExploreActorContext {
  owner: 'host' | 'guest';
  position: { x: number; y: number; z: number };
  inventory: Inventory;
}

export interface ExploreResult {
  ok: boolean;
  reason?: string;
}

function findAxeSlot(inv: Inventory): number {
  const sel = inv.getSelectedSlot();
  if (sel?.itemId === 'machado') return inv.selectedHotbar;
  return inv.slots.findIndex((s) => s?.itemId === 'machado');
}

/**
 * Executa coleta terrestre, submarina, de POIs e marcadores individuais
 * de forma autoritativa no anfitrião, permitindo exploração simultânea em locais diferentes.
 */
export function executeExploreAction(
  world: ExploreWorldContext,
  actor: ExploreActorContext,
  cmd: ExploreAction
): ExploreResult {
  if(cmd.kind==='fish'){
    const info=world.fishing;
    if(!info)return {ok:false,reason:'Pesca indisponível.'};
    const {position:p,inventory,owner}=actor;
    const rod=inventory.getSelectedSlot()?.itemId==='vara_pesca'?inventory.selectedHotbar:
      inventory.slots.findIndex(s=>s?.itemId==='vara_pesca');
    if(rod<0)return {ok:false,reason:'Você precisa de uma vara de pesca.'};
    if(info.time-info.lastCast[owner]<1.2)return {ok:false,reason:'Espere a linha voltar.'};
    const ground=(x:number,z:number)=>world.chunks.groundHeight(x,z);
    const school=findSchools(info.seed,p.x,p.z,info.time,ground)[0];
    if(p.y< -1.9||((ground(p.x,p.z)??-20)>.45&&(!school||school.distance>CAST_RANGE)))
      return {ok:false,reason:'Pesque na jangada ou perto de um cardume na praia.'};
    const bonus=school&&school.distance<=CAST_RANGE;
    const count=bonus&&!inventory.clone().addItem('peixe_cru',2).overflow?2:1;
    if(inventory.addItem('peixe_cru',count).overflow)return {ok:false,reason:'Abra espaço na mochila para pescar.'};
    inventory.damageSlot(rod,1);
    info.lastCast[owner]=info.time;
    world.onLootCollected?.([{itemId:'peixe_cru',count}],'fishing');
    info.caught(owner,count,bonus?SCHOOL_NAMES[school.kind]:undefined);
    return {ok:true};
  }
  if(cmd.kind==='station'||cmd.kind==='green'){
    return world.interact?.(actor,cmd)??{ok:false,reason:'Interação indisponível.'};
  }
  if (cmd.kind === 'lighthouse') {
    return world.visitLighthouse?.(actor,cmd.siteId)??{ok:false,reason:'Rota indisponível.'};
  }
  if (cmd.kind === 'setMarker') {
    world.markers.set(actor.owner, { owner: actor.owner, x: cmd.x, z: cmd.z });
    return { ok: true };
  }

  if (cmd.kind === 'harvestIsland') {
    const axeIdx = findAxeSlot(actor.inventory);
    const res = world.chunks.harvestResourceById(
      cmd.resourceId,
      actor.position.x,
      actor.position.z,
      actor.position.y,
      axeIdx >= 0
    );
    if (!res.ok) {
      return { ok: false, reason: res.reason };
    }
    const trial = actor.inventory.clone();
    for (const l of res.loot) {
      if (trial.addItem(l.itemId, l.count).overflow > 0) {
        return { ok: false, reason: 'Mochila cheia. Recurso preservado na ilha.' };
      }
    }
    if (!world.chunks.markDepleted(cmd.resourceId)) {
      return { ok: false, reason: 'Recurso já coletado.' };
    }
    if (res.usesAxe && axeIdx >= 0) {
      actor.inventory.damageSlot(axeIdx, 1);
    }
    for (const l of res.loot) {
      actor.inventory.addItem(l.itemId, l.count);
    }
    world.onLootCollected?.(res.loot, 'island');
    return { ok: true };
  }

  if (cmd.kind === 'collectDive') {
    const res = world.dive.inspectNodeAt(cmd.nodeId, actor.position.x, actor.position.y, actor.position.z);
    if (!res.ok) {
      return { ok: false, reason: res.reason };
    }
    const trial = actor.inventory.clone();
    for (const l of res.loot) {
      if (trial.addItem(l.itemId, l.count).overflow > 0) {
        return { ok: false, reason: 'Mochila cheia. Recurso submerso preservado.' };
      }
    }
    if (!world.dive.markUsed(cmd.nodeId)) {
      return { ok: false, reason: 'Recurso submerso já coletado.' };
    }
    for (const l of res.loot) {
      actor.inventory.addItem(l.itemId, l.count);
    }
    world.onLootCollected?.(res.loot, 'dive');
    return { ok: true };
  }

  // lootPoi
  const poi = world.sector.pois.find((p) => p.id === cmd.poiId);
  if (!poi || poi.looted) {
    return { ok: false, reason: 'Ponto de interesse já vasculhado.' };
  }
  if (Math.hypot(poi.x - actor.position.x, poi.z - actor.position.z) > 5.6) {
    return { ok: false, reason: 'Aproxime-se do ponto de interesse.' };
  }
  const loot =
    cmd.poiId === 'destrocos_radio'
      ? [
          { itemId: 'bateria', count: 1 },
          { itemId: 'antena', count: 1 },
          { itemId: 'sucata', count: 3 },
        ]
      : [
          { itemId: 'sucata', count: 2 },
          { itemId: 'pedra', count: 2 },
        ];
  const trial = actor.inventory.clone();
  for (const l of loot) {
    if (trial.addItem(l.itemId, l.count).overflow > 0) {
      return { ok: false, reason: 'Mochila cheia para coletar o ponto de interesse.' };
    }
  }
  poi.looted = true;
  for (const l of loot) {
    actor.inventory.addItem(l.itemId, l.count);
  }
  world.onPoiLooted?.(cmd.poiId);
  world.onLootCollected?.(loot, cmd.poiId === 'destrocos_radio' ? 'wreck' : 'buoy');
  return { ok: true };
}
