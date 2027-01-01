import {sharkJaw} from '../render/Wildlife';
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
  retreatSeconds?:number;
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

  private readonly jaw=new THREE.Mesh(sharkJaw(),new THREE.MeshStandardMaterial({vertexColors:true,roughness:.66}));
  private readonly ambush=new THREE.Vector3();
  private swimmer=false;
  private recovery=0;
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

    const body = new THREE.Mesh(sharkBody(),new THREE.MeshStandardMaterial({vertexColors:true,roughness:.54}));
    const belly = new THREE.Mesh(sharkBelly(), bellyMat);
    const eyes = new THREE.Mesh(sharkEyes(), new THREE.MeshStandardMaterial({color:0x101923, roughness:.32}));
    this.tailMesh = new THREE.Mesh(sharkTail(), bodyMat);
    this.tailMesh.position.set(0,-.12,1.45);
    const gills=new THREE.Mesh(sharkGills(),new THREE.MeshStandardMaterial({color:0x253641,roughness:.82}));
    this.jaw.position.set(0,-.3,-.666);
    this.mesh.add(body, belly, eyes, this.tailMesh,gills,this.jaw);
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

  get targetingSwimmer(){return this.swimmer;}

  isPhase2(): boolean {
    return this.hp <= this.maxHp * 0.5;
  }

  throwBait(worldPos: THREE.Vector3): void {
    if(this.state==='REPELLED')return;
    this.swimmer=false;this.recovery=0;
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
      this.swimmer=false;this.recovery=2.8;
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
    onWarningSignal: () => void,
    ground?:(x:number,z:number)=>number|null
  ): void {
    this.ground=ground;
    this.animate(timeSec);
    this.recovery=Math.max(0,this.recovery-dt);
    const waveY=getWaveHeight(this.position.x,this.position.z,timeSec,stormFactor);
    if(this.swimmer&&this.state==='TELEGRAPH'){
      // O alvo fica fixo na água durante o aviso. Um desvio lateral evita a mordida.
      this.stateTimer-=dt;
      this.warningRing.position.set(this.ambush.x,getWaveHeight(this.ambush.x,this.ambush.z,timeSec,stormFactor)+.09,this.ambush.z);
      this.warningRing.scale.setScalar(1.65+.22*Math.sin(timeSec*15));
      this.steerTowards(this.ambush.x,this.ambush.z,this.stateTimer>.42?1.25:7.6,dt,waveY);
      if(this.stateTimer<=0){
        this.state='BITING';this.stateTimer=.38;
        if(playerInWater&&this.position.distanceTo(playerPos)<1.85&&this.ambush.distanceTo(playerPos)<1.95)onPlayerHit(18);
        this.warningRing.visible=false;
      }
      return;
    }
    if(this.swimmer&&this.state==='BITING'){
      this.stateTimer-=dt;
      if(this.stateTimer<=0){
        this.swimmer=false;this.state='PATROL';this.recovery=3.2;
        this.orbitAngle=Math.atan2(this.position.z-raft.z,this.position.x-raft.x)+1.6;
      }
      return;
    }
    this.simulate(dt,grid,raft,playerPos,playerInWater,timeSec,waveY,onWarningSignal);
  }

  private ground?: (x:number,z:number)=>number|null;

  private animate(timeSec:number){
    this.jaw.rotation.x=this.state==='BITING'?-.1:this.state==='TELEGRAPH'?-.56+.08*Math.sin(timeSec*8):-.035;
    const attacking=this.state==='TELEGRAPH'||this.state==='BITING';
    this.tailMesh.rotation.y=Math.sin(timeSec*(attacking?9:this.isPhase2()?8:5))*(attacking?.48:.34);
    this.mesh.rotation.z=Math.sin(timeSec*(attacking?6:3))*(attacking?.075:.035);
  }

  private simulate(dt:number,grid:RaftGrid,raft:RaftRenderer,playerPos:THREE.Vector3,playerInWater:boolean,
    timeSec:number,waveY:number,onWarningSignal:()=>void){

    if (this.state === 'REPELLED') {
      this.stateTimer -= dt;
      const awayX = raft.x + Math.cos(this.orbitAngle) * 42;
      const awayZ = raft.z + Math.sin(this.orbitAngle) * 42;
      this.steerTowards(awayX,awayZ,6.4,dt,waveY-1.2);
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

    if(playerInWater&&this.state==='PATROL'&&this.recovery<=0&&
        playerPos.y>waveY-2.6&&this.position.distanceTo(playerPos)<16){
      this.steerTowards(playerPos.x,playerPos.z,this.isPhase2()?5.55:4.9,dt,waveY);
      if(this.position.distanceTo(playerPos)<3.35){
        this.ambush.copy(playerPos);
        this.state='TELEGRAPH';this.swimmer=true;
        this.stateTimer=this.isPhase2()?.84:1.1;
        this.warningRing.visible=true;
        this.warningRing.position.set(playerPos.x,waveY+.09,playerPos.z);
        this.warningRing.scale.setScalar(1.65);
        onWarningSignal();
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
      if(this.stateTimer<=0&&Math.hypot(targetWorld.x-this.position.x,targetWorld.z-this.position.z)>2.1){
        this.state='PATROL';this.attackCooldown=9;this.targetKey=null;this.warningRing.visible=false;
        return;
      }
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
      const course=Math.atan2(dx,dz);
      // Contorna a costa pelos dois lados em vez de atravessar a ilha.
      for(const turn of [0,.85,-.85,1.6,-1.6]){
        const a=course+turn,x=this.position.x+Math.sin(a)*step,z=this.position.z+Math.cos(a)*step;
        if((this.ground?.(x,z)??-20)>-.8)continue;
        this.position.x=x;this.position.z=z;
        this.mesh.rotation.y+=shortestAngle(this.mesh.rotation.y,a+Math.PI)*Math.min(1,dt*9);
        break;
      }
    }
    const depth=this.state==='BITING'?.04:this.state==='TELEGRAPH'?.10:.28;
    this.position.y+=(waveY-depth-this.position.y)*Math.min(1,dt*7);
    this.mesh.position.copy(this.position);
  }

  serialize(): SerializedSharkBoss {
    return {
      hp: this.hp,
      maxHp: this.maxHp,
      state: this.state,
      resolved: this.resolved,
      ...(this.state==='REPELLED'?{retreatSeconds:this.stateTimer}:{}),
    };
  }

  restore(data?: Partial<SerializedSharkBoss>,raft?:{x:number;z:number},ground?:(x:number,z:number)=>number|null): void {
    if(raft){
      // Um save pode estar a quilômetros do ponto inicial.
      for(let i=0;i<12;i++){
        const a=Math.PI/4+i*Math.PI/6;
        const x=raft.x+Math.cos(a)*16,z=raft.z+Math.sin(a)*16;
        if((ground?.(x,z)??-20)>-.8)continue;
        this.orbitAngle=a;this.position.set(x,-.28,z);this.mesh.position.copy(this.position);
        this.mesh.rotation.y=-a-Math.PI;
        break;
      }
    }
    this.warningRing.visible = false;
    this.targetKey = null;
    this.baitPos = null;
    this.swimmer=false;this.recovery=0;
    this.maxHp = typeof data?.maxHp === 'number' && data.maxHp > 0 ? data.maxHp : 100;
    this.hp = typeof data?.hp === 'number' ? Math.max(0, Math.min(this.maxHp, data.hp)) : this.maxHp;
    this.resolved = Boolean(data?.resolved);
    this.state = data?.state === 'REPELLED' ? 'REPELLED' : 'PATROL';
    this.stateTimer=this.state==='REPELLED'?
      THREE.MathUtils.clamp(Number.isFinite(data?.retreatSeconds)?data!.retreatSeconds!:75,0,75):0;
    this.attackCooldown = 28;
  }

  /** Ajusta vida máxima conforme número de jogadores sem reduzir HP atual em combate. */
  setPlayerCount(players: number): void {
    const targetMax = Math.round(100 * (1 + 0.55 * Math.max(0, players - 1)));
    // Não recalcular uma luta em andamento a cada perda de conexão.
    // Com vida cheia e em patrulha, a próxima luta já usa o tamanho atual da dupla.
    if(this.state!=='PATROL'||this.hp!==this.maxHp)return;
    this.maxHp=targetMax;
    this.hp=targetMax;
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
      ...(this.swimmer?{swimmer:true}:{}),
      ...(this.warningRing.visible
        ? { warningX: round(this.warningRing.position.x), warningY: round(this.warningRing.position.y), warningZ: round(this.warningRing.position.z) }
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
    this.state = snap.state;this.swimmer=!!snap.swimmer;
    this.resolved = snap.resolved;

    this.animate(timeSec);
    if (snap.warningX !== undefined && snap.warningZ !== undefined) {
      this.warningRing.visible = true;
      this.warningRing.position.set(snap.warningX, snap.warningY??snap.y + 0.14, snap.warningZ);
      this.warningRing.scale.setScalar(this.swimmer?1.65+.22*Math.sin(timeSec*15):1 + Math.sin(timeSec * 12) * 0.14);
    } else {
      this.warningRing.visible = false;
    }
  }
}
