import type { EconomyAction, EconomyRequest, EconomyState, FloatView } from './EconomyProtocol';
import type { CombatAction, CombatRequest, CombatState, FaunaSyncView, PredatorSyncView, SharkSyncView } from './CombatProtocol';
import type { ExploreAction, ExploreRequest, ExploreState, MapMarker } from './ExploreProtocol';
import type { SerializedQuestEngine } from '../quests/QuestEngine';
import type { Inventory, InventorySlot } from '../player/Inventory';
import * as THREE from 'three';
import { PlayerController } from '../player/Controller';
import { POSE_INTERVAL, POSE_TIMEOUT_MS, shortestAngle, type PlayerPose } from './PresenceProtocol';
import type { PeerLink } from './PeerLink';
import type { RaftMotion, RaftSnapshot } from './RaftProtocol';
import type { ChestView } from '../raft/ChestStorage';
import type { RaftGrid } from '../raft/Grid';
import type { RaftRenderer } from '../raft/RaftRenderer';
import type { WorldClock } from '../core/Clock';

interface PendingEconomyCommand {
  seq: number;
  actionId: string;
  revision: number;
  command: EconomyAction;
  sentAt: number;
  retries: number;
}

const RESEND_INTERVAL_MS = 1200;
const MAX_RESENDS = 3;

/** Presença visual e sincronização de sessão cooperativa. */
export class PresenceSession {
  private readonly remote: PlayerController;
  private target: PlayerPose | null = null;
  private receivedAt = -Infinity;
  private seq = 0;
  private worldSeq = 0;
  private actionCounter = 0;
  private economyRequests: EconomyRequest[] = [];
  private pendingEconomy: EconomyState | null = null;
  private pendingCommand: PendingEconomyCommand | null = null;
  private economyAck = -1;
  private economyAckActionId: string | undefined = undefined;
  private economyOk = false;
  private economyReason: string | undefined = undefined;
  private economyTimer = 1;
  private combatRequests: CombatRequest[] = [];
  private pendingCombat: CombatState | null = null;
  private combatAck = -1;
  private combatAckActionId: string | undefined = undefined;
  private combatOk = true;
  private combatReason: string | undefined = undefined;
  private combatTimer = 1;
  private pendingCombatCmd: { seq: number; actionId: string; command: CombatAction; sentAt: number; retries: number } | null = null;
  private exploreRequests: ExploreRequest[] = [];
  private pendingExplore: ExploreState | null = null;
  private pendingExploreCmd: { seq: number; actionId: string; command: ExploreAction; sentAt: number; retries: number } | null = null;
  private exploreAck = -1;
  private exploreAckActionId: string | undefined = undefined;
  private exploreOk = true;
  private exploreReason: string | undefined = undefined;
  private exploreTimer = 1;
  private sentExploreSig = '';
  private fullExploreTimer = 4;
  private sentEconomySig = '';
  private fullEconomyTimer = 3;

  requestExplore(command: ExploreAction): boolean {
    if (this.host || !this.link.presenceReady) return false;
    const seq = ++this.worldSeq;
    const actionId = `exp_${seq}_${++this.actionCounter}`;
    if (!this.link.sendWorld({ v: 1, type: 'exploreRequest', seq, actionId, command }, true)) return false;
    this.pendingExploreCmd = { seq, actionId, command, sentAt: performance.now(), retries: 0 };
    return true;
  }

  takeExploreRequests(): ExploreRequest[] {
    return this.exploreRequests.splice(0, 8);
  }

  acknowledgeExplore(seq: number, ok: boolean, reason?: string, actionId?: string): void {
    this.exploreAck = seq;
    this.exploreAckActionId = actionId;
    this.exploreOk = ok;
    this.exploreReason = reason;
    this.exploreTimer = 1;
  }

  takeExploreState(): ExploreState | null {
    const p = this.pendingExplore;
    this.pendingExplore = null;
    if (p && this.pendingExploreCmd && ((p.actionId && p.actionId === this.pendingExploreCmd.actionId) || p.ack >= this.pendingExploreCmd.seq)) {
      this.pendingExploreCmd = null;
    }
    return p;
  }

  pollCriticalRetries(): void {
    if (this.host || !this.link.presenceReady) return;
    const now = performance.now();
    if (this.pendingCombatCmd && now - this.pendingCombatCmd.sentAt >= RESEND_INTERVAL_MS) {
      if (this.pendingCombatCmd.retries >= MAX_RESENDS) {
        this.pendingCombatCmd = null;
      } else {
        const seq = ++this.worldSeq;
        this.pendingCombatCmd.seq = seq;
        this.pendingCombatCmd.sentAt = now;
        this.pendingCombatCmd.retries += 1;
        this.link.sendWorld({ v: 1, type: 'combatRequest', seq, actionId: this.pendingCombatCmd.actionId, command: this.pendingCombatCmd.command }, true);
      }
    }
    if (this.pendingExploreCmd && now - this.pendingExploreCmd.sentAt >= RESEND_INTERVAL_MS) {
      if (this.pendingExploreCmd.retries >= MAX_RESENDS) {
        this.pendingExploreCmd = null;
      } else {
        const seq = ++this.worldSeq;
        this.pendingExploreCmd.seq = seq;
        this.pendingExploreCmd.sentAt = now;
        this.pendingExploreCmd.retries += 1;
        this.link.sendWorld({ v: 1, type: 'exploreRequest', seq, actionId: this.pendingExploreCmd.actionId, command: this.pendingExploreCmd.command }, true);
      }
    }
  }

  broadcastExplore(
    dt: number,
    discoveredChunks: string[],
    depletedIsland: string[],
    depletedDive: string[],
    lootedPois: string[],
    markers: MapMarker[],
    quests: SerializedQuestEngine,
    world?:ExploreState['world']
  ): void {
    if (!this.host || !this.link.presenceReady) return;
    this.exploreTimer += dt;
    this.fullExploreTimer += dt;
    if (this.exploreTimer < 0.5) return;
    const sig = JSON.stringify([discoveredChunks.length, depletedIsland.length, depletedDive.length, lootedPois, markers, quests.xp, Object.values(quests.states).map((s) => s.status)]);
    if (sig === this.sentExploreSig && this.fullExploreTimer < 3) return;
    const packet: ExploreState = {
      v: 1,
      type: 'exploreState',
      seq: ++this.worldSeq,
      ack: this.exploreAck,
      ...(this.exploreAckActionId ? { actionId: this.exploreAckActionId } : {}),
      ok: this.exploreOk,
      ...(this.exploreReason ? { reason: this.exploreReason } : {}),
      discoveredChunks,
      depletedIsland,
      depletedDive,
      lootedPois,
      markers,
      quests,world,
    };
    if (this.link.sendWorld(packet, sig !== this.sentExploreSig)) {
      this.exploreTimer = 0;
      this.fullExploreTimer = 0;
      this.sentExploreSig = sig;
    }
  }

  requestCombat(command: CombatAction): boolean {
    if (this.host || !this.link.presenceReady) return false;
    const seq = ++this.worldSeq;
    const actionId = `cbt_${seq}_${++this.actionCounter}`;
    return this.link.sendWorld({ v: 1, type: 'combatRequest', seq, actionId, command });
  }

  takeCombatRequests(): CombatRequest[] {
    return this.combatRequests.splice(0, 8);
  }

  acknowledgeCombat(seq: number, ok: boolean, reason?: string, actionId?: string): void {
    this.combatAck = seq;
    this.combatAckActionId = actionId;
    this.combatOk = ok;
    this.combatReason = reason;
    this.combatTimer = 1;
  }

  takeCombatState(): CombatState | null {
    const p = this.pendingCombat;
    this.pendingCombat = null;
    return p;
  }

  broadcastCombat(
    dt: number,
    shark: SharkSyncView,
    fauna: FaunaSyncView[],
    predators: PredatorSyncView[],
    hostDowned: boolean,
    guestDowned: boolean,
    guestHp: number
  ): void {
    if (!this.host || !this.link.presenceReady) return;
    this.combatTimer += dt;
    if (this.combatTimer < 0.1) return;
    const packet: CombatState = {
      v: 1,
      type: 'combatState',
      seq: ++this.worldSeq,
      ack: this.combatAck,
      ...(this.combatAckActionId ? { actionId: this.combatAckActionId } : {}),
      ok: this.combatOk,
      ...(this.combatReason ? { reason: this.combatReason } : {}),
      shark,
      fauna,
      predators,
      hostDowned,
      guestDowned,
      guestHp,
    };
    if (this.link.sendWorld(packet)) {
      this.combatTimer = 0;
    }
  }

  get economyBusy() {
    return this.pendingCommand !== null;
  }

  requestEconomy(command: EconomyAction, revision: number): boolean {
    if (this.host || this.economyBusy || !this.link.presenceReady) return false;
    const seq = ++this.worldSeq;
    const actionId = `act_${seq}_${++this.actionCounter}`;
    const packet: EconomyRequest = { v: 1, type: 'economyRequest', seq, revision, actionId, command };
    if (!this.link.sendWorld(packet)) return false;
    this.pendingCommand = { seq, actionId, revision, command, sentAt: performance.now(), retries: 0 };
    return true;
  }

  /**
   * Reenvia comando pendente caso o ACK do anfitrião tenha sido perdido ou atrasado.
   * Retorna mensagem de erro se exceder tentativas, ou null se ok.
   */
  pollEconomyRetry(): string | null {
    if (this.host || !this.pendingCommand || !this.link.presenceReady) return null;
    const now = performance.now();
    if (now - this.pendingCommand.sentAt < RESEND_INTERVAL_MS) return null;
    if (this.pendingCommand.retries >= MAX_RESENDS) {
      this.pendingCommand = null;
      return 'Sem resposta do anfitrião. Estado ressincronizado.';
    }
    const seq = ++this.worldSeq;
    this.pendingCommand.seq = seq;
    this.pendingCommand.sentAt = now;
    this.pendingCommand.retries += 1;
    this.link.sendWorld({
      v: 1,
      type: 'economyRequest',
      seq,
      revision: this.pendingCommand.revision,
      actionId: this.pendingCommand.actionId,
      command: this.pendingCommand.command,
    });
    return null;
  }

  takeEconomy(): EconomyState | null {
    const p = this.pendingEconomy;
    this.pendingEconomy = null;
    if (p && this.pendingCommand) {
      const matched =
        (p.actionId && p.actionId === this.pendingCommand.actionId) ||
        p.ack >= this.pendingCommand.seq;
      if (matched) {
        this.pendingCommand = null;
      }
    }
    return p;
  }

  takeRequests() {
    return this.economyRequests.splice(0, 8);
  }

  acknowledge(seq: number, ok: boolean, reason?: string, actionId?: string) {
    this.economyAck = seq;
    this.economyAckActionId = actionId;
    this.economyOk = ok;
    this.economyReason = reason;
    this.economyTimer = 1;
  }

  broadcastEconomy(
    dt: number,
    inventory: Inventory,
    floats: FloatView[],
    chests: ChestView[] = [],
    partnerSlot: InventorySlot | null = null
  ) {
    if (!this.host) return;
    this.economyTimer += dt;
    this.fullEconomyTimer += dt;
    if (this.economyTimer < 0.25) return;
    const sig = JSON.stringify([inventory.revision, floats.length, chests.map((c) => c.revision), partnerSlot?.itemId ?? null, this.economyAck]);
    if (sig === this.sentEconomySig && this.fullEconomyTimer < 2.5) return;
    const packet: EconomyState = {
      v: 1,
      type: 'economyState',
      seq: ++this.worldSeq,
      inventory: inventory.serialize(),
      floats,
      chests,
      partnerSlot,
      ack: this.economyAck,
      ...(this.economyAckActionId ? { actionId: this.economyAckActionId } : {}),
      ok: this.economyOk,
      ...(this.economyReason ? { reason: this.economyReason } : {}),
    };
    if (this.link.sendWorld(packet, sig !== this.sentEconomySig)) {
      this.economyTimer = 0;
      this.fullEconomyTimer = 0;
      this.sentEconomySig = sig;
    }
  }

  private worldTimer = 1;
  private fullTimer = 4;
  private sentGrid = '';
  private pendingGrid: RaftSnapshot | null = null;
  private pendingMotion: RaftMotion | null = null;
  private anchorPending = false;
  private anchorAt = -Infinity;

  get host() {
    return this.link.role === 'host';
  }
  get remotePose() {
    return this.online ? this.target : null;
  }
  requestAnchor() {
    return !this.host && this.link.sendWorld({ v: 1, type: 'anchor', seq: ++this.worldSeq });
  }
  consumeAnchor() {
    const result = this.anchorPending;
    this.anchorPending = false;
    return result;
  }
  takeGrid() {
    const p = this.pendingGrid;
    this.pendingGrid = null;
    return p;
  }
  takeMotion() {
    const p = this.pendingMotion;
    this.pendingMotion = null;
    return p;
  }

  broadcast(dt: number, grid: RaftGrid, raft: RaftRenderer, clock: WorldClock) {
    if (!this.host || !this.link.presenceReady) return;
    this.worldTimer += dt;
    this.fullTimer += dt;
    if (this.worldTimer < 0.2) return;
    this.worldTimer = 0;
    const serialized = grid.serialize();
    // Omite conteúdo pesado dos baús no pacote estrutural; baús sincronizam via EconomyState.
    const compactModules = serialized.modules.map((m) =>
      m.kind === 'bau' ? { ...m, chestSlots: undefined, storedItems: {} } : m
    );
    const compactGrid = { ...serialized, modules: compactModules };
    const signature = JSON.stringify(compactGrid);
    if (signature !== this.sentGrid || this.fullTimer >= 3) {
      if (this.link.sendWorld({ v: 1, type: 'raft', seq: ++this.worldSeq, grid: compactGrid })) {
        this.sentGrid = signature;
        this.fullTimer = 0;
      }
    }
    this.link.sendWorld({
      v: 1,
      type: 'motion',
      seq: ++this.worldSeq,
      x: raft.x,
      z: raft.z,
      heading: Math.atan2(Math.sin(raft.heading), Math.cos(raft.heading)),
      elapsed: clock.elapsedSeconds,
      day: clock.dayCount,
      time: clock.timeOfDay,
      tick: clock.tick,
    });
  }

  private elapsed = POSE_INTERVAL;
  private readonly marker: THREE.Mesh;

  constructor(readonly link: PeerLink, scene: THREE.Scene) {
    this.remote = new PlayerController(scene);
    this.remote.avatarGroup.visible = false;
    this.marker = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.11),
      new THREE.MeshBasicMaterial({ color: 0x61e8ff })
    );
    this.marker.position.y = 1.96;
    this.remote.avatarGroup.add(this.marker);
    link.onWorld((p) => {
      if (p.type === 'economyRequest' && this.host && this.economyRequests.length < 16) this.economyRequests.push(p);
      if (p.type === 'economyState' && !this.host) this.pendingEconomy = p;
      if (p.type === 'combatRequest' && this.host && this.combatRequests.length < 16) this.combatRequests.push(p);
      if (p.type === 'combatState' && !this.host) this.pendingCombat = p;
      if (p.type === 'exploreRequest' && this.host && this.exploreRequests.length < 16) this.exploreRequests.push(p);
      if (p.type === 'exploreState' && !this.host) this.pendingExplore = p;
      if (p.type === 'raft' && !this.host) this.pendingGrid = p;
      if (p.type === 'motion' && !this.host) this.pendingMotion = p;
      if (p.type === 'anchor' && this.host && performance.now() - this.anchorAt > 750) {
        this.anchorAt = performance.now();
        this.anchorPending = true;
      }
    });
    link.onPose((p) => {
      this.target = p;
      this.receivedAt = performance.now();
    });
  }

  get online() {
    return this.link.presenceReady && this.target !== null && performance.now() - this.receivedAt < POSE_TIMEOUT_MS;
  }

  get status() {
    const h = this.link.currentHealth;
    if (h.state === 'interrupted') return 'P2P · reconectando automaticamente…';
    if (!this.link.presenceReady) return 'P2P · conexão interrompida (use recuperação manual)';
    const kbps = Math.round(((h.bytesPerSec ?? 0) / 1024) * 10) / 10;
    const qual = h.instability ?? 'estavel';
    return this.online
      ? `P2P · ${this.host ? 'Anfitrião' : 'Convidado'} · 2/2 · ${h.rtt ?? '—'} ms · ${qual} · ${kbps} KB/s`
      : 'P2P · aguardando parceiro entrar';
  }

  update(dt: number, local: PlayerController, paused: boolean) {
    this.elapsed += Math.min(0.1, Math.max(0, dt));
    if (this.elapsed >= POSE_INTERVAL) {
      this.elapsed = 0;
      const round = (n: number) => Math.round(n * 100) / 100;
      this.link.sendPose({
        v: 1,
        seq: ++this.seq,
        x: round(local.position.x),
        y: round(local.position.y),
        z: round(local.position.z),
        yaw: Math.atan2(Math.sin(local.yaw), Math.cos(local.yaw)),
        speed: paused ? 0 : round(Math.hypot(local.velocity.x, local.velocity.z)),
        wet: local.inWater,
        grounded: local.grounded,
      });
    }
    const p = this.target,
      root = this.remote.avatarGroup;
    if (!p || !this.online) {
      root.visible = false;
      return;
    }
    const distanceSq = (root.position.x - p.x) ** 2 + (root.position.y - p.y) ** 2 + (root.position.z - p.z) ** 2;
    const blend = !root.visible || distanceSq > 25 ? 1 : 1 - Math.exp(-Math.min(0.1, dt) * 14);
    root.position.x += (p.x - root.position.x) * blend;
    root.position.y += (p.y - root.position.y) * blend;
    root.position.z += (p.z - root.position.z) * blend;
    root.rotation.y += shortestAngle(root.rotation.y, p.yaw) * blend;
    root.visible = true;
    this.remote.animateAvatar(Math.min(0.1, dt), p.speed, p.wet, p.grounded);
  }

  close() {
    this.link.close();
    this.remote.avatarGroup.removeFromParent();
    const materials = new Set<THREE.Material>(),
      geometries = new Set<THREE.BufferGeometry>();
    this.remote.avatarGroup.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        geometries.add(obj.geometry);
        if (Array.isArray(obj.material)) obj.material.forEach((m) => materials.add(m));
        else materials.add(obj.material);
      }
    });
    geometries.forEach((g) => g.dispose());
    materials.forEach((m) => m.dispose());
  }
}
