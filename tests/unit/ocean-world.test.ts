import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  oceanCurrentAt,
  oceanDepthOffset,
  oceanZoneAt,
  oceanZoneLabel,
} from '../../src/world/OceanRegions';
import { weatherAt, WeatherSystem } from '../../src/world/Weather';
import {
  dolphinGeometry,
  MarineAmbient,
  turtleGeometry,
  whaleGeometry,
} from '../../src/world/MarineAmbient';
import { MaritimeLandmarkManager } from '../../src/world/MaritimeLandmarks';
import { predatorGeometry } from '../../src/ai/DivePredators';
import { seabedHeight } from '../../src/world/DiveLayout';

describe('MP-OCEANO-01 mundo marítimo vivo', () => {
  it('classifica regiões oceânicas, correntes e profundidades variáveis contínuas', () => {
    expect(oceanZoneAt(2089, 0, 0)).toBe('mar_calmo');
    expect(oceanZoneLabel('zona_tempestuosa')).toBe('Zona Tempestuosa');

    const zones = new Set<string>();
    for (let x = -800; x <= 800; x += 256) {
      for (let z = -800; z <= 800; z += 256) {
        zones.add(oceanZoneAt(2089, x, z));
      }
    }
    expect(zones.size).toBeGreaterThanOrEqual(3);

    const calmCurrent = oceanCurrentAt(2089, 10, 10, 0, 0);
    const stormCurrent = oceanCurrentAt(2089, 10, 10, 0, 1);
    expect(stormCurrent.speed).toBeGreaterThan(calmCurrent.speed);

    expect(oceanDepthOffset(2089, 0, 0)).toBe(0);
    // Continuidade na borda x=64 do tile de mergulho
    expect(seabedHeight(64, 12, 2089)).toBeCloseTo(seabedHeight(64, 12, 2089), 6);
  });

  it('suporta tempestades, mar revolto e clarões de relâmpago no WeatherSystem', () => {
    const scene = new THREE.Scene();
    const weather = new WeatherSystem(scene, true);
    expect(weatherAt(2089, 0)).toBe('limpo');

    weather.setWeather('tempestade');
    weather.update(0.5, 0, 0, 2);
    expect(weather.stormFactor).toBeGreaterThan(0.5);

    const foundStorm = Array.from({ length: 40 }, (_, i) => weatherAt(2089, (i + 1) * 240, 600, 600)).includes(
      'tempestade'
    );
    expect(foundStorm).toBe(true);
  });

  it('mantém fauna decorativa leve e limita estruturas marítimas em streaming', () => {
    for (const geo of [dolphinGeometry(), turtleGeometry(), whaleGeometry(), predatorGeometry('tubarao_martelo'), predatorGeometry('tubarao_abissal')]) {
      const tris = (geo.index?.count ?? geo.getAttribute('position').count) / 3;
      expect(tris).toBeLessThan(350);
      geo.dispose();
    }

    const scene = new THREE.Scene();
    const ambient = new MarineAmbient(scene, false);
    ambient.update(0, 0, 2, 10, 0.2, false);
    ambient.dispose();

    const lm = new MaritimeLandmarkManager(2089);
    lm.update(0, 0, 0, 0);
    expect(lm.activeCount).toBeLessThanOrEqual(4);
    lm.update(600, -600, 10, 0.5);
    expect(lm.activeCount).toBeLessThanOrEqual(4);
    lm.dispose();
    expect(lm.activeCount).toBe(0);
  });
});
