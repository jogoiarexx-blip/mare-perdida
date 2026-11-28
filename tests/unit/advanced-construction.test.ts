import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { RaftGrid } from '../../src/raft/Grid';
import { RaftRenderer } from '../../src/raft/RaftRenderer';
import {
  architectureBlocks,
  stairRampY,
  UPPER_Y,
  upperFloor,
} from '../../src/raft/Architecture';
import { evaluateBuild } from '../../src/raft/BuildTarget';
import { StructureGraph } from '../../src/raft/StructureGraph';

describe('MP-CONSTRUÇÃO-01 construção naval avançada', () => {
  it('suporta múltiplos andares, equipamentos no andar superior e colisão por nível', () => {
    const grid = new RaftGrid(64);
    expect(grid.placeModule('piso_superior', 0, 0, 0, 24, 0).ok).toBe(true);
    expect(grid.placeModule('telhado_plano', 0, 0, 0, 22, 1).ok).toBe(true);

    // Não permite equipamento no nível 1 sem piso superior abaixo
    expect(evaluateBuild(grid, 'cozinha', 1, 0, true, 0, 1).valid).toBe(false);
    // Permite equipamento e parede no nível 1 sobre piso_superior
    expect(evaluateBuild(grid, 'cozinha', 0, 0, true, 0, 1).valid).toBe(true);
    expect(grid.placeModule('parede', 0, 0, 0, 12, 1).ok).toBe(true);
    expect(grid.placeModule('cozinha', 0, 0, 0, 30, 1).ok).toBe(true);

    // Parede do nível 1 bloqueia no nível 1, não no térreo
    expect(architectureBlocks(grid, 0, 0.45, 0.5, 0, 0.0)).toBe(false);
    expect(architectureBlocks(grid, 0, 0.45, UPPER_Y + 0.5, 0, 0.0)).toBe(true);

    // Pisos de 2º e 3º andar detectados corretamente
    expect(upperFloor(grid, 0, 0, UPPER_Y)).toBeCloseTo(UPPER_Y);
    expect(upperFloor(grid, 0, 0, UPPER_Y * 2)).toBeCloseTo(UPPER_Y * 2);
  });

  it('calcula subida física contínua em escadas internas', () => {
    const grid = new RaftGrid(64);
    grid.placeModule('piso_superior', 1, 0, 0, 24, 0);
    grid.placeModule('escada_interna', 0, 0, 0, 15, 0);

    const lowY = stairRampY(grid, -0.45, 0, 0.3);
    const midY = stairRampY(grid, 0.0, 0, 1.2);
    const highY = stairRampY(grid, 0.45, 0, 2.2);

    expect(lowY).not.toBeNull();
    expect(midY).not.toBeNull();
    expect(highY).not.toBeNull();
    expect(midY!).toBeGreaterThan(lowY!);
    expect(highY!).toBeGreaterThan(midY!);
    expect(highY!).toBeLessThanOrEqual(UPPER_Y + 0.01);
  });

  it('calcula centro de massa, estabilidade e capacidade com reforço estrutural', () => {
    const grid = new RaftGrid(64);
    const base = StructureGraph.computeBuoyancy(grid);
    expect(base.stabilityRatio).toBeGreaterThan(0.8);

    grid.placeModule('reforco_estrutural', 0, 0, 0, 18, 0);
    const withReinforcement = StructureGraph.computeBuoyancy(grid);
    expect(withReinforcement.capacity).toBe(base.capacity + 50);

    // Renderiza novos módulos sem erros
    const scene = new THREE.Scene();
    const renderer = new RaftRenderer();
    scene.add(renderer.root);
    grid.placeModule('varanda', 1, 0, 0, 20, 0);
    grid.placeModule('estufa', 0, 1, 0, 28, 0);
    grid.placeModule('deposito', 1, 1, 0, 32, 0);
    renderer.syncWithGrid(grid);
    expect(renderer.root.children.length).toBeGreaterThan(3);
    renderer.dispose();
  });
});
