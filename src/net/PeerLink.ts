import { BandwidthLimiter } from './BandwidthLimiter';
import { readWorld, WORLD_LIMIT, type WorldPacket } from './RaftProtocol';
import { readPose, sessionSeed, type PlayerPose } from './PresenceProtocol';

const LABEL = 'mare-perdida/cp06-v1';
const PRESENCE_LABEL = 'mare-perdida/presence-v1';
const MAX_SIGNAL_LENGTH = 16_384;
const MAX_CHAT_LENGTH = 240;

export type ConnectionInstability = 'estavel' | 'oscilando' | 'instavel';

export interface PeerHealth {
  state: 'waiting' | 'connected' | 'interrupted' | 'closed' | 'failed';
  rtt: number | null;
  jitter: number | null;
  sent: number;
  received: number;
  timeouts: number;
  instability?: ConnectionInstability;
  bytesPerSec?: number;
  reconnectAttempts?: number;
}

export interface PeerLinkOptions {
  iceServers?: RTCIceServer[];
  relayOnly?: boolean;
  maxBytesPerSec?: number;
}

export function computeInstability(h: Pick<PeerHealth, 'state' | 'rtt' | 'jitter' | 'timeouts'>): ConnectionInstability {
  if (h.state === 'interrupted' || h.state === 'failed') return 'instavel';
  if ((h.rtt !== null && h.rtt >= 220) || (h.jitter !== null && h.jitter >= 60)) return 'instavel';
  if ((h.rtt !== null && h.rtt >= 110) || (h.jitter !== null && h.jitter >= 30) || h.timeouts > 0) return 'oscilando';
  return 'estavel';
}

export function readSignal(raw: string, type: 'offer' | 'answer'): RTCSessionDescriptionInit {
  if (raw.length > MAX_SIGNAL_LENGTH) throw new Error('Código grande demais.');
  try {
    const signal = JSON.parse(raw.trim());
    if (signal.version === 1 && signal.type === type && typeof signal.sdp === 'string' && signal.sdp.startsWith('v=0')) {
      return { type, sdp: signal.sdp };
    }
  } catch {}
  throw new Error(type === 'offer' ? 'Convite inválido.' : 'Resposta inválida.');
}

export function readChat(raw: string): string | null {
  if (!raw.startsWith('chat:') || raw.length > MAX_CHAT_LENGTH + 5) return null;
  const message = raw.slice(5).trim();
  return message || null;
}

export class PeerLink {
  private readonly peer: RTCPeerConnection;
  private readonly limiter: BandwidthLimiter;
  private channel?: RTCDataChannel;
  private presence?: RTCDataChannel;
  private poseHandler?: (pose: PlayerPose) => void;
  private lastSequence = -1;
  private worldHandler?: (packet: WorldPacket) => void;
  private worldSeq = -1;

  onWorld(handler: (packet: WorldPacket) => void) {
    this.worldHandler = handler;
  }

  sendWorld(packet: WorldPacket, critical = false): boolean {
    if (!this.presenceReady) return false;
    const raw = 'world:' + JSON.stringify(packet);
    if (raw.length > WORLD_LIMIT + 6) return false;
    if (!this.limiter.canSend(raw.length, critical)) return false;
    if (this.send(raw)) {
      this.limiter.record(raw.length);
      return true;
    }
    return false;
  }

  private seedValue: number | null = null;
  private roleValue: 'host' | 'guest' = 'host';
  get role() {
    return this.roleValue;
  }
  get sharedSeed() {
    return this.seedValue;
  }
  get presenceReady() {
    return !this.closed && this.seedValue !== null && this.health.state === 'connected' && this.presence?.readyState === 'open';
  }
  get connectionState() {
    return this.health.state;
  }
  get latency() {
    return this.health.rtt;
  }
  get currentHealth(): PeerHealth {
    return {
      ...this.health,
      instability: computeInstability(this.health),
      bytesPerSec: this.limiter.bytesPerSec(),
    };
  }

  onPose(handler: (pose: PlayerPose) => void) {
    this.poseHandler = handler;
  }

  sendPose(pose: PlayerPose): boolean {
    if (!this.presenceReady || !this.presence || this.presence.bufferedAmount > 2048) return false;
    const raw = JSON.stringify(pose);
    if (raw.length > 256) return false;
    if (!this.limiter.canSend(raw.length, false)) return false;
    try {
      this.presence.send(raw);
      this.limiter.record(raw.length);
      return true;
    } catch {
      return false;
    }
  }

  private pingTimer?: ReturnType<typeof setTimeout>;
  private heartbeat?: ReturnType<typeof setInterval>;
  private recovery?: ReturnType<typeof setTimeout>;
  private gatherCancel?: () => void;
  private pingSentAt = 0;
  private sequence = 0;
  private closed = false;
  private health: PeerHealth = {
    state: 'waiting',
    rtt: null,
    jitter: null,
    sent: 0,
    received: 0,
    timeouts: 0,
    instability: 'estavel',
    bytesPerSec: 0,
    reconnectAttempts: 0,
  };

  constructor(
    private readonly report: (message: string) => void,
    private readonly onHealth: (health: PeerHealth) => void = () => {},
    private readonly onChat: (message: string) => void = () => {},
    options: PeerLinkOptions = {}
  ) {
    this.limiter = new BandwidthLimiter(options.maxBytesPerSec ?? 61_440);
    const defaultStun: RTCIceServer = { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] };
    const iceServers = options.iceServers?.length ? [defaultStun, ...options.iceServers] : [defaultStun];
    this.peer = new RTCPeerConnection({
      iceServers,
      ...(options.relayOnly ? { iceTransportPolicy: 'relay' } : {}),
    });
    this.peer.ondatachannel = ({ channel }) =>
      channel.label === PRESENCE_LABEL ? this.bindPresence(channel) : this.bindChannel(channel);
    this.peer.onconnectionstatechange = () => {
      if (this.closed) return;
      if (this.peer.connectionState === 'failed') {
        this.close('failed');
        this.report('Conexão falhou. Redes restritivas podem exigir um servidor TURN. Gere outro convite para recuperação.');
      } else if (this.peer.connectionState === 'disconnected') {
        this.health.reconnectAttempts = (this.health.reconnectAttempts ?? 0) + 1;
        this.setState('interrupted');
        this.report('Conexão interrompida. Tentando reconexão automática por até 20 segundos.');
        if (this.roleValue === 'host' && typeof this.peer.restartIce === 'function') {
          try {
            this.peer.restartIce();
          } catch {}
        }
        clearTimeout(this.recovery);
        this.recovery = setTimeout(() => {
          if (this.closed || this.peer.connectionState === 'connected') return;
          this.close('failed');
          this.report('Reconexão automática falhou. Use recuperação manual com novo convite.');
        }, 20000);
      } else if (this.peer.connectionState === 'connected' && this.channel?.readyState === 'open') {
        this.connected();
      }
    };
  }

  private notify() {
    this.onHealth(this.currentHealth);
  }

  private setState(state: PeerHealth['state']) {
    this.health.state = state;
    this.notify();
  }

  private connected() {
    clearTimeout(this.recovery);
    this.recovery = undefined;
    this.setState('connected');
    this.report('Canal conectado. Chat e monitor de latência disponíveis.');
    if (!this.heartbeat) this.heartbeat = setInterval(() => this.ping(false), 3000);
    this.ping(false);
  }

  async offer(): Promise<string> {
    this.roleValue = 'host';
    this.bindChannel(this.peer.createDataChannel(LABEL));
    this.bindPresence(this.peer.createDataChannel(PRESENCE_LABEL, { ordered: false, maxRetransmits: 0 }));
    const code = await this.localSignal(await this.peer.createOffer());
    this.seedValue = sessionSeed(readSignal(code, 'offer').sdp!);
    this.notify();
    return code;
  }

  async answer(raw: string): Promise<string> {
    this.roleValue = 'guest';
    const offer = readSignal(raw, 'offer');
    this.seedValue = sessionSeed(offer.sdp!);
    await this.peer.setRemoteDescription(offer);
    return this.localSignal(await this.peer.createAnswer());
  }

  async accept(raw: string): Promise<void> {
    await this.peer.setRemoteDescription(readSignal(raw, 'answer'));
  }

  private send(data: string): boolean {
    if (this.closed || this.channel?.readyState !== 'open' || this.channel.bufferedAmount > 8192) return false;
    try {
      this.channel.send(data);
      return true;
    } catch {
      return false;
    }
  }

  sendChat(raw: string): boolean {
    const message = raw.trim();
    return message.length > 0 && message.length <= MAX_CHAT_LENGTH && this.send('chat:' + message);
  }

  ping(manual = true): void {
    if (this.pingTimer) return;
    const id = ++this.sequence;
    if (!this.send('ping:' + id)) {
      if (manual) this.report('Canal indisponível. Aguarde a conexão.');
      return;
    }
    this.pingSentAt = performance.now();
    this.health.sent++;
    this.notify();
    this.pingTimer = setTimeout(() => {
      this.pingTimer = undefined;
      this.health.timeouts++;
      this.notify();
      if (manual) this.report('O outro navegador não respondeu. Tente novamente.');
    }, 5000);
  }

  close(state: PeerHealth['state'] = 'closed'): void {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.pingTimer);
    clearInterval(this.heartbeat);
    clearTimeout(this.recovery);
    this.pingTimer = undefined;
    this.heartbeat = undefined;
    this.recovery = undefined;
    this.gatherCancel?.();
    this.poseHandler = undefined;
    this.worldHandler = undefined;
    this.presence?.close();
    this.channel?.close();
    this.peer.close();
    this.setState(state);
  }

  private async localSignal(description: RTCSessionDescriptionInit): Promise<string> {
    await this.peer.setLocalDescription(description);
    if (this.peer.iceGatheringState !== 'complete') {
      await new Promise<void>((resolve, reject) => {
        const finish = () => {
          clearTimeout(timeout);
          this.peer.removeEventListener('icegatheringstatechange', onGather);
          this.gatherCancel = undefined;
        };
        const onGather = () => {
          if (this.peer.iceGatheringState === 'complete') {
            finish();
            resolve();
          }
        };
        const timeout = setTimeout(() => {
          finish();
          // Com sinalização manual não haverá outra troca de candidatos.
          // Se um STUN demorou, ainda podemos usar os caminhos já coletados.
          if(this.peer.localDescription?.sdp.includes('a=candidate:'))resolve();
          else reject(new Error('Nenhum caminho de rede encontrado. Verifique a conexão ou use TURN.'));
        }, 15000);
        this.gatherCancel = () => {
          finish();
          reject(new Error('A conexão foi encerrada.'));
        };
        this.peer.addEventListener('icegatheringstatechange', onGather);
        onGather();
      });
    }
    const signal = this.peer.localDescription?.toJSON();
    if (!signal?.sdp || this.closed) throw new Error('A conexão foi encerrada.');
    if(!signal.sdp.includes('a=candidate:'))throw new Error('Nenhum caminho de rede disponível. Confira a rede e as opções TURN.');
    const code = JSON.stringify({ ...signal, version: 1 });
    if (code.length > MAX_SIGNAL_LENGTH) throw new Error('Convite grande demais. Tente outra rede.');
    return code;
  }

  private bindPresence(channel: RTCDataChannel): void {
    if (this.closed || this.presence || channel.label !== PRESENCE_LABEL) {
      channel.close();
      return;
    }
    this.presence = channel;
    channel.onopen = () => this.notify();
    channel.onclose = () => this.notify();
    channel.onmessage = ({ data }) => {
      if (this.closed) return;
      const pose = readPose(data);
      if (!pose || pose.seq <= this.lastSequence) return;
      this.lastSequence = pose.seq;
      this.poseHandler?.(pose);
    };
    if (channel.readyState === 'open') this.notify();
  }

  private bindChannel(channel: RTCDataChannel): void {
    if (channel.label !== LABEL || this.channel || this.closed) {
      channel.close();
      return;
    }
    this.channel = channel;
    channel.onopen = () => this.connected();
    channel.onclose = () => {
      if (this.closed) return;
      this.close();
      this.report('Conexão encerrada. Gere um novo convite para recuperação.');
    };
    channel.onmessage = ({ data }) => {
      if (this.closed || typeof data !== 'string') return;
      if (data.startsWith('world:')) {
        if (data.length > WORLD_LIMIT + 6) return;
        const p = readWorld(data.slice(6));
        const isClientPacket =
          p && (p.type === 'anchor' || p.type === 'economyRequest' || p.type === 'combatRequest' || p.type === 'exploreRequest');
        if (!p || p.seq <= this.worldSeq || (this.role === 'host' ? !isClientPacket : isClientPacket)) return;
        this.worldSeq = p.seq;
        this.worldHandler?.(p);
        return;
      }
      if (data.length > MAX_CHAT_LENGTH + 5) return;
      const ping = /^ping:(\d{1,10})$/.exec(data);
      if (ping) {
        this.send('pong:' + ping[1]);
        return;
      }
      if (data === 'pong:' + this.sequence && this.pingTimer) {
        clearTimeout(this.pingTimer);
        this.pingTimer = undefined;
        const rtt = Math.round(performance.now() - this.pingSentAt);
        if (this.health.rtt !== null) {
          const delta = Math.abs(rtt - this.health.rtt);
          this.health.jitter = Math.round((this.health.jitter ?? delta) * 0.75 + delta * 0.25);
        }
        this.health.rtt = rtt;
        this.health.received++;
        this.notify();
        return;
      }
      const message = readChat(data);
      if (message) this.onChat(message);
    };
    if (channel.readyState === 'open') this.connected();
  }
}
