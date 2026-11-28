/**
 * Limitador de largura de banda por janela deslizante de 1 segundo para canais WebRTC.
 * Prioriza pacotes críticos e descarta atualizações periódicas redundantes sob saturação.
 */
export class BandwidthLimiter {
  private readonly samples: Array<{ at: number; bytes: number }> = [];
  private windowBytes = 0;

  constructor(readonly maxBytesPerSec = 61_440) {}

  private prune(nowMs: number): void {
    const cutoff = nowMs - 1000;
    while (this.samples.length > 0 && this.samples[0].at < cutoff) {
      const old = this.samples.shift()!;
      this.windowBytes = Math.max(0, this.windowBytes - old.bytes);
    }
  }

  canSend(bytes: number, critical = false, nowMs = performance.now()): boolean {
    this.prune(nowMs);
    // Pacotes críticos têm reserva de até 25% acima do teto contínuo para não travar ACK/transações.
    const limit = critical ? Math.round(this.maxBytesPerSec * 1.25) : this.maxBytesPerSec;
    return this.windowBytes + bytes <= limit;
  }

  record(bytes: number, nowMs = performance.now()): void {
    this.prune(nowMs);
    this.samples.push({ at: nowMs, bytes });
    this.windowBytes += bytes;
  }

  bytesPerSec(nowMs = performance.now()): number {
    this.prune(nowMs);
    return this.windowBytes;
  }
}
