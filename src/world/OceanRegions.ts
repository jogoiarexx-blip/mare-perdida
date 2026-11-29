export type OceanZone = 'mar_calmo' | 'recife' | 'mar_aberto' | 'zona_tempestuosa';

export interface OceanCurrent {
  vx: number;
  vz: number;
  speed: number;
  directionDeg: number;
}

const ZONE_LABELS: Record<OceanZone, string> = {
  mar_calmo: 'Águas Calmas',
  recife: 'Recifes de Coral',
  mar_aberto: 'Mar Aberto Profundo',
  zona_tempestuosa: 'Zona Tempestuosa',
};

function hash2D(seed: number, ix: number, iz: number): number {
  let h = (seed ^ Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return (h ^ (h >>> 16)) / 4294967296;
}

export function oceanZoneLabel(zone: OceanZone): string {
  return ZONE_LABELS[zone];
}

/**
 * Classificação determinística da região oceânica.
 * Mantém a área inicial (< 90 m) calma e alterna biomas marítimos em macro-setores de 256 m.
 */
export function oceanZoneAt(seed: number, x: number, z: number): OceanZone {
  const dist = Math.hypot(x, z);
  if (dist < 90) return 'mar_calmo';
  const sx = Math.floor(x / 256);
  const sz = Math.floor(z / 256);
  const r = hash2D(seed + 17, sx, sz);
  if (dist < 220) {
    return r < 0.45 ? 'recife' : r < 0.85 ? 'mar_calmo' : 'mar_aberto';
  }
  if (r < 0.22) return 'recife';
  if (r < 0.45) return 'mar_calmo';
  if (r < 0.78) return 'mar_aberto';
  return 'zona_tempestuosa';
}

/**
 * Corrente marítima contínua e suave influenciada pela região e pelo clima.
 */
export function oceanCurrentAt(
  seed: number,
  x: number,
  z: number,
  timeSec: number,
  stormFactor = 0
): OceanCurrent {
  const zone = oceanZoneAt(seed, x, z);
  const baseSpeed =
    zone === 'zona_tempestuosa'
      ? 1.55
      : zone === 'mar_aberto'
        ? 0.95
        : zone === 'recife'
          ? 0.42
          : 0.55;
  const speed = baseSpeed + stormFactor * 0.65;
  const p = (seed % 360) * (Math.PI / 180);
  const angle = p + Math.sin(x * 0.004 + timeSec * 0.015) * 0.75 + Math.cos(z * 0.004) * 0.55;
  const vx = Math.sin(angle) * speed;
  const vz = Math.cos(angle) * speed;
  const directionDeg = ((Math.atan2(vx, -vz) * 180) / Math.PI + 360) % 360;
  return { vx, vz, speed, directionDeg };
}

/**
 * Deslocamento contínuo de profundidade para variar o fundo entre recifes rasos (~5m)
 * e fossas de mar aberto (~18m), preservando a continuidade nas bordas de tiles.
 */
export function oceanDepthOffset(seed: number, x: number, z: number): number {
  const dist = Math.hypot(x, z);
  if (dist <= 80) return 0;
  const ramp = Math.min(1, (dist - 80) / 180);
  const p = (seed % 733) * 0.017;
  const basin = Math.sin(x * 0.007 + p) * Math.cos(z * 0.007 - p);
  // basin > 0 -> recife mais raso (+1.8m); basin < 0 -> fossa profunda (até -10m)
  return ramp * (basin > 0 ? basin * 1.8 : basin * 10.0);
}
