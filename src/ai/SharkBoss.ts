import * as THREE from 'three';
import { sharkBody, sharkBelly, sharkTail, sharkEyes, sharkGills } from '../render/DetailGeometry';
import type { EventBus } from '../core/EventBus';
import type { RaftGrid } from '../raft/Grid';
import type { RaftRenderer } from '../raft/RaftRenderer';
import { getWaveHeight } from '../world/Ocean';
import type { SharkSyncView } from '../net/CombatProtocol';
import { shortestAngle } from '../net/PresenceProtocol';

export type SharkState = 'PATROL' | 'TELEGRAPH' | 'BITING' | 'DISTRACTED' | 'REPELLED';

export interface SerializedSharkBoss {
  hp: number;
  maxHp: number;
  state: SharkState;
  resolved: boolean;
}

/**
 * Chefe B01: Mandíbula Branca.
 * Patrulha a jangada, telegrafa mordida com círculo vermelho e entra em fase 2 abaixo de 50% de HP.
 */
export class SharkBoss {
  readonly mesh = new THREE.Group();
  readonly warningRing: THREE.Mesh;

  state: SharkState = 'PATROL';
  hp = 100;
  maxHp = 100;
  resolved = false;

  private readonly tailMesh: THREE.Mesh;
  private orbitAngle = 0;
  private attackCooldown = 28;
  private stateTimer = 0;
  private targetKey: string | null = null;
  private position = new THREE.Vector3(14, 0, 14);
  private baitPos: THREE.Vector3 | null = null;

  constructor(scene: THREE.Scene, private readonly bus: EventBus) {
    // Corpo estilizado + barbatana dorsal visível acima da água
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0x3b4d5e, roughness: 0.55 });
    const bellyMat = new THREE.MeshStandardMaterial({ color: 0xd9e4ec, roughness: 0.65 });

    const body = new THREE.Mesh(sharkBody(), bodyMat);
    const belly = new THREE.Mesh(sharkBelly(), bellyMat);
    const eyes = new THREE.Mesh(sharkEyes(), new THREE.MeshStandardMaterial({color:0x101923, roughness:.32}));
    this.tailMesh = new THREE.Mesh(sharkTail(), bodyMat);
    this.tailMesh.position.set(0,-.12,1.45);
    const gills=new THREE.Mesh(sharkGills(),new THREE.MeshStandardMaterial({color:0x253641,roughness:.82}));
    this.mesh.add(body, belly, eyes, this.tailMesh,gills);
    this.mesh.position.copy(this.position);
    scene.add(this.mesh);

    this.warningRing = new THREE.Mesh(
      new THREE.RingGeometry(0.55, 0.85, 24),
      new THREE.MeshBasicMaterial({
        color: 0xff3b30,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
      })
    );
    this.warningRing.rotation.x = -Math.PI / 2;
    this.warningRing.visible = false;
    scene.add(this.warningRing);
  }

  getPosition(): THREE.Vector3 {
    return this.position;
  }

  isPhase2(): boolean {
    return this.hp <= this.maxHp * 0.5;
  }

  throwBait(worldPos: THREE.Vector3): void {
    this.baitPos = worldPos.clone();
    this.state = 'DISTRACTED';
    this.stateTimer = 12;
    this.warningRing.visible = false;
    this.targetKey = null;
    this.bus.emit('notification', { text: 'Isca lançada! Mandíbula Branca foi distraído.', kind: 'info' });
  }

  takeDamage(amount: number): boolean {
    if (this.state === 'REPELLED') return false;
    this.hp = Math.max(0, this.hp - amount);

    if (this.state === 'TELEGRAPH' || this.state === 'BITING') {
      // Interrompe ataque ao receber golpe de lança
      this.state = 'PATROL';
      this.attackCooldown = this.isPhase2() ? 14 : 22;
      this.warningRing.visible = false;
      this.targetKey = null;
    }

    if (this.hp <= 0) {
      this.state = 'REPELLED';
      this.stateTimer = 75;
      this.warningRing.visible = false;
      this.targetKey = null;
      if (!this.resolved) {
        this.resolved = true;
        this.bus.emit('bossResolved', { bossId: 'B01', outcome: 'repelled' });
      } else {
        this.bus.emit('notification', { text: 'Mandíbula Branca recuou para as profundezas!', kind: 'success' });
      }
      return true;
    }
    return false;
  }

  update(
    dt: number,
    grid: RaftGrid,
    raft: RaftRenderer,
    playerPos: THREE.Vector3,
    playerInWater: boolean,
    timeSec: number,
    stormFactor: number,
    onPlayerHit: (dmg: number) => void,
    onWarningSignal: () => void
  ): void {
    const attacking=this.state==='TELEGRAPH'||this.state==='BITING';
    this.tailMesh.rotation.y=Math.sin(timeSec*(attacking?9:this.isPhase2()?8:5))*(attacking?.48:.34);
    this.mesh.rotation.z=Math.sin(timeSec*(attacking?6:3))*(attacking?.075:.035);
    const waveY = getWaveHeight(this.position.x, this.position.z, timeSec, stormFactor);

    if (this.state === 'REPELLED') {
      this.stateTimer -= dt;
      const awayX = raft.x + Math.cos(this.orbitAngle) * 42;
      const awayZ = raft.z + Math.sin(this.orbitAngle) * 42;
      this.position.lerp(new THREE.Vector3(awayX, waveY - 1.2, awayZ), Math.min(1, dt * 1.5));
      this.mesh.position.copy(this.position);
      if (this.stateTimer <= 0) {
        this.hp = this.maxHp;
        this.state = 'PATROL';
        this.attackCooldown = 25;
      }
      return;
    }

    if (this.state === 'DISTRACTED' && this.baitPos) {
      this.stateTimer -= dt;
      this.steerTowards(this.baitPos.x, this.baitPos.z, 5.2, dt, waveY);
      if (this.stateTimer <= 0) {
        this.baitPos = null;
        this.state = 'PATROL';
        this.attackCooldown = 16;
      }
      return;
    }

    // Se jogador estiver nadando longe da jangada, o tubarão pressiona o jogador
    if (playerInWater && this.state === 'PATROL' && this.position.distanceTo(playerPos) < 16) {
      this.steerTowards(playerPos.x, playerPos.z, 4.9, dt, waveY);
      if (this.position.distanceTo(playerPos) < 1.65) {
        onPlayerHit(18);
        this.orbitAngle += Math.PI * 0.6;
        this.position.x += Math.cos(this.orbitAngle) * 5;
        this.position.z += Math.sin(this.orbitAngle) * 5;
      }
      return;
    }

    if (this.state === 'PATROL') {
      this.orbitAngle += (this.isPhase2() ? 0.55 : 0.36) * dt;
      const radius = 12 + Math.sin(timeSec * 0.5) * 2.5;
      const tx = raft.x + Math.cos(this.orbitAngle) * radius;
      const tz = raft.z + Math.sin(this.orbitAngle) * radius;
      this.steerTowards(tx, tz, 4.4, dt, waveY);

      this.attackCooldown -= dt;
      if (this.attackCooldown <= 0) {
        const outers = grid.getOuterFoundations();
        if (outers.length > 0) {
          const picked = outers[Math.floor(Math.random() * outers.length)];
          this.targetKey = `${picked.gx},${picked.gz}`;
          this.state = 'TELEGRAPH';
          this.stateTimer = this.isPhase2() ? 2.8 : 3.8;
          onWarningSignal();
          this.bus.emit('notification', {
            text: 'Alerta: Mandíbula Branca circulando uma borda! Use a lança para afastar.',
            kind: 'warn',
          });
        } else {
          this.attackCooldown = 15;
        }
      }
      return;
    }

    if (this.state === 'TELEGRAPH' && this.targetKey) {
      const [gxStr, gzStr] = this.targetKey.split(',');
      const cell = grid.getFoundation(Number(gxStr), Number(gzStr));
      if (!cell) {
        this.state = 'PATROL';
        this.warningRing.visible = false;
        this.attackCooldown = 12;
        return;
      }
      const targetWorld = raft.getCellWorldPosition(cell.gx, cell.gz);
      this.warningRing.visible = true;
      this.warningRing.position.set(targetWorld.x, targetWorld.y + 0.14, targetWorld.z);
      const pulse = 1 + Math.sin(timeSec * 12) * 0.14;
      this.warningRing.scale.setScalar(pulse);

      this.steerTowards(targetWorld.x, targetWorld.z, 6.2, dt, waveY);
      this.stateTimer -= dt;
      if (this.stateTimer <= 0) {
        this.state = 'BITING';
        this.stateTimer = 0.8;
        const dmg = this.isPhase2() ? 55 : 40;
        cell.hp = Math.max(0, cell.hp - dmg);
        this.bus.emit('structureDamaged', { gx: cell.gx, gz: cell.gz, amount: dmg, source: 'B01' });
        if (cell.hp === 0 && !cell.isCore) {
          grid.foundations.delete(this.targetKey);
          {const [gx,gz]=this.targetKey.split(',').map(Number);grid.removeModulesAt(gx,gz);}
          this.bus.emit('notification', {
            text: 'Mandíbula Branca destruiu uma fundação externa!',
            kind: 'danger',
          });
        } else {
          this.bus.emit('notification', {
            text: 'Mandíbula Branca mordeu a borda! Repare com o martelo.',
            kind: 'warn',
          });
        }
      }
      return;
    }

    if (this.state === 'BITING') {
      this.stateTimer -= dt;
      if (this.stateTimer <= 0) {
        this.warningRing.visible = false;
        this.targetKey = null;
        this.state = 'PATROL';
        this.attackCooldown = this.isPhase2() ? 15 : 26;
      }
    }
  }

  private steerTowards(tx: number, tz: number, speed: number, dt: number, waveY: number): void {
    const dx = tx - this.position.x;
    const dz = tz - this.position.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 0.05) {
      const step = Math.min(dist, speed * dt);
      this.position.x += (dx / dist) * step;
      this.position.z += (dz / dist) * step;
      this.mesh.rotation.y = Math.atan2(-dx, -dz);
    }
    this.position.y = waveY;
    this.mesh.position.copy(this.position);
  }

  serialize(): SerializedSharkBoss {
    return {
      hp: this.hp,
      maxHp: this.maxHp,
      state: this.state,
      resolved: this.resolved,
    };
  }

  restore(data?: Partial<SerializedSharkBoss>): void {
    this.warningRing.visible = false;
    this.targetKey = null;
    this.baitPos = null;
    this.maxHp = typeof data?.maxHp === 'number' && data.maxHp > 0 ? data.maxHp : 100;
    this.hp = typeof data?.hp === 'number' ? Math.max(0, Math.min(this.maxHp, data.hp)) : this.maxHp;
    this.resolved = Boolean(data?.resolved);
    this.state = data?.state === 'REPELLED' ? 'REPELLED' : 'PATROL';
    this.stateTimer = 0;
    this.attackCooldown = 28;
  }

  /** Ajusta vida máxima conforme número de jogadores sem reduzir HP atual em combate. */
  setPlayerCount(players: number): void {
    const targetMax = Math.round(100 * (1 + 0.55 * Math.max(0, players - 1)));
    const wasFull = this.hp >= this.maxHp;
    this.maxHp = targetMax;
    if (wasFull && this.state === 'PATROL') {
      this.hp = targetMax;
    }
  }

  getNetworkSnapshot(): SharkSyncView {
    const round = (n: number) => Math.round(n * 100) / 100;
    return {
      x: round(this.position.x),
      y: round(this.position.y),
      z: round(this.position.z),
      yaw: Math.atan2(Math.sin(this.mesh.rotation.y), Math.cos(this.mesh.rotation.y)),
      hp: this.hp,
      maxHp: this.maxHp,
      state: this.state,
      resolved: this.resolved,
      ...(this.warningRing.visible
        ? { warningX: round(this.warningRing.position.x), warningZ: round(this.warningRing.position.z) }
        : {}),
    };
  }

  applyNetworkSnapshot(snap: SharkSyncView, dt: number, timeSec: number): void {
    const blend = this.position.distanceToSquared(new THREE.Vector3(snap.x, snap.y, snap.z)) > 100
      ? 1
      : 1 - Math.exp(-Math.min(0.1, dt) * 12);
    this.position.x += (snap.x - this.position.x) * blend;
    this.position.y += (snap.y - this.position.y) * blend;
    this.position.z += (snap.z - this.position.z) * blend;
    this.mesh.position.copy(this.position);
    this.mesh.rotation.y += shortestAngle(this.mesh.rotation.y, snap.yaw) * blend;
    this.mesh.visible = true;
    this.hp = snap.hp;
    this.maxHp = snap.maxHp;
    this.state = snap.state;
    this.resolved = snap.resolved;

    const attacking = snap.state === 'TELEGRAPH' || snap.state === 'BITING';
    this.tailMesh.rotation.y = Math.sin(timeSec * (attacking ? 9 : this.isPhase2() ? 8 : 5)) * (attacking ? 0.48 : 0.34);
    this.mesh.rotation.z = Math.sin(timeSec * (attacking ? 6 : 3)) * (attacking ? 0.075 : 0.035);

    if (snap.warningX !== undefined && snap.warningZ !== undefined) {
      this.warningRing.visible = true;
      this.warningRing.position.set(snap.warningX, snap.y + 0.14, snap.warningZ);
      this.warningRing.scale.setScalar(1 + Math.sin(timeSec * 12) * 0.14);
    } else {
      this.warningRing.visible = false;
    }
  }
}
