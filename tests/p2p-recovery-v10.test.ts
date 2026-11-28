import { describe, expect, it } from 'vitest';
import { BandwidthLimiter } from '../src/net/BandwidthLimiter';
import { computeInstability } from '../src/net/PeerLink';

describe('MP-P2P-V10 conexão, banda e recuperação', () => {
  it('limita tráfego não-crítico por janela de 1s mantendo reserva para operações críticas', () => {
    const limiter = new BandwidthLimiter(1000);
    expect(limiter.canSend(600, false, 100)).toBe(true);
    limiter.record(600, 100);
    expect(limiter.bytesPerSec(200)).toBe(600);

    // Excede 1000 B/s para pacote periódico
    expect(limiter.canSend(500, false, 300)).toBe(false);
    // Pacote crítico ainda cabe na reserva de +25%
    expect(limiter.canSend(500, true, 300)).toBe(true);

    // Após 1 segundo, janela é liberada
    expect(limiter.bytesPerSec(1200)).toBe(0);
    expect(limiter.canSend(900, false, 1200)).toBe(true);
  });

  it('classifica estabilidade de rede por RTT, jitter, perdas e estado', () => {
    expect(computeInstability({ state: 'connected', rtt: 35, jitter: 8, timeouts: 0 })).toBe('estavel');
    expect(computeInstability({ state: 'connected', rtt: 130, jitter: 12, timeouts: 0 })).toBe('oscilando');
    expect(computeInstability({ state: 'connected', rtt: 40, jitter: 10, timeouts: 1 })).toBe('oscilando');
    expect(computeInstability({ state: 'connected', rtt: 260, jitter: 20, timeouts: 0 })).toBe('instavel');
    expect(computeInstability({ state: 'interrupted', rtt: 40, jitter: 5, timeouts: 0 })).toBe('instavel');
  });
});
