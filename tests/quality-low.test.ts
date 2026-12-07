// Visual v2 low quality tier (style.ts, bake.ts): tier choice, baked lighting, and the low paths
// of the kit, board and environment.
import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { THEMES } from '../src/data/themes';
import { acesFilmic, bakedColor, bakeTurningGeometry } from '../src/render/bake';
import { createBoard } from '../src/render/board';
import { createEnvironment } from '../src/render/environment';
import { disposeKitCache } from '../src/render/models/kit';
import { buildPip } from '../src/render/models/pip';
import { chooseQuality, setActiveTheme, setOutlinesEnabled, setQuality } from '../src/render/style';
import { generateTerrain } from '../src/sim/terrain';

afterEach(() => {
  setQuality('high');
  setOutlinesEnabled(true);
  setActiveTheme(THEMES.valley);
  disposeKitCache();
});

describe('chooseQuality', () => {
  it('picks low on software renderers and high on GPUs; the override wins', () => {
    expect(chooseQuality('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)', null)).toBe('low');
    expect(chooseQuality('llvmpipe (LLVM 15.0.7, 256 bits)', null)).toBe('low');
    expect(chooseQuality('ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11)', null)).toBe('high');
    expect(chooseQuality('Apple M1', null)).toBe('high');
    expect(chooseQuality('', null)).toBe('high');
    expect(chooseQuality('SwiftShader', 'high')).toBe('high');
    expect(chooseQuality('Apple M1', 'low')).toBe('low');
  });
});

describe('bake', () => {
  it('acesFilmic maps black to black, stays in 0..1 and is monotonic on grey', () => {
    expect(acesFilmic(0, 0, 0).every((v) => Math.abs(v) < 1e-3)).toBe(true);
    let prev = -1;
    for (const v of [0.01, 0.1, 0.3, 1, 3, 10]) {
      const [r, g, b] = acesFilmic(v, v, v);
      expect(r).toBeGreaterThan(prev);
      expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeLessThan(0.02);
      expect(r).toBeLessThanOrEqual(1);
      prev = r;
    }
  });

  it('bakedColor: a face toward the sun is brighter than one away from it; up matches the formula', () => {
    for (const theme of Object.values(THEMES)) {
      const toward = bakedColor(theme, 0.5, 0.5, 0.5, 0, 1, 0);
      const away = bakedColor(theme, 0.5, 0.5, 0.5, 0, -1, 0);
      expect(toward[1]).toBeGreaterThan(away[1]);
      const sun = new THREE.Color(theme.sun.color).multiplyScalar(theme.sun.intensity);
      const sky = new THREE.Color(theme.hemi.sky).multiplyScalar(theme.hemi.intensity);
      const ny = Math.sin(THREE.MathUtils.degToRad(theme.sun.elevation));
      expect(toward[0]).toBeCloseTo((0.5 * (ny * sun.r + sky.r)) / Math.PI, 5);
    }
  });

  it('bakeTurningGeometry gives the same colours whatever the heading', () => {
    const make = (yaw: number): THREE.BufferGeometry => {
      const g = new THREE.BoxGeometry(1, 0.5, 0.7).toNonIndexed().rotateY(yaw);
      const n = g.getAttribute('position').count;
      g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(0.4), 3));
      return bakeTurningGeometry(g, THEMES.golden, 0.12);
    };
    const a = make(0).getAttribute('color').array;
    const b = make(1.234).getAttribute('color').array;
    for (let i = 0; i < a.length; i++) expect(b[i]).toBeCloseTo(a[i]!, 5);
  });
});

describe('low tier paths', () => {
  it('unit models: unlit baked material, no outlines, no shadows, flash uniform', () => {
    setQuality('low');
    setOutlinesEnabled(false);
    setActiveTheme(THEMES.golden);
    const model = buildPip('B', false, { teamHex: THEMES.golden.teamPaint.B, emissive: THEMES.golden.unitEmissive });
    const meshes: THREE.Mesh[] = [];
    model.object.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
    });
    expect(meshes.some((m) => (m.material as THREE.Material).side === THREE.BackSide)).toBe(false);
    expect(meshes.some((m) => (m.material as THREE.Material).type === 'MeshStandardMaterial')).toBe(false);
    const body = meshes.find((m) => (m.material as THREE.MeshBasicMaterial).vertexColors && !m.castShadow);
    expect(body).toBeDefined();
    expect((body!.material as THREE.Material).toneMapped).toBe(false);
    model.update(0.016, 1, { moving: false, recoil: 0, flash: 1, shieldFrac: 0 });
    // Lit and glow merged into one mesh per group: no MeshBasic glow mesh with tone-mapping defaults left over,
    // and fewer meshes than the high tier.
    expect(meshes.every((m) => (m.material as THREE.Material).toneMapped === false)).toBe(true);
    const vc = meshes.filter((m) => (m.material as THREE.MeshBasicMaterial).vertexColors);
    expect(vc.length).toBeGreaterThan(0);
    expect(vc.every((m) => (m.material as THREE.Material).customProgramCacheKey() === 'kit-baked-flash')).toBe(true);
    const lowCount = meshes.length;
    model.dispose();
    setQuality('high');
    setOutlinesEnabled(true);
    const high = buildPip('B', false, { teamHex: THEMES.golden.teamPaint.B, emissive: THEMES.golden.unitEmissive });
    let highCount = 0;
    high.object.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) highCount++;
    });
    expect(lowCount).toBeLessThan(highCount);
    high.dispose();
  });

  it('high-tier models keep the lit material and outlines', () => {
    const model = buildPip('A', false);
    const types = new Set<string>();
    model.object.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) types.add((o as THREE.Mesh).material instanceof THREE.Material ? ((o as THREE.Mesh).material as THREE.Material).type : '');
    });
    expect(types.has('MeshStandardMaterial')).toBe(true);
    model.dispose();
  });

  it('board and environment: unlit board, lights only in the environment', () => {
    setQuality('low');
    const map = generateTerrain(3);
    const board = createBoard(map, { style: 'v2', theme: THEMES.valley });
    board.object.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        const mat = (o as THREE.Mesh).material as THREE.Material;
        expect(mat.type).toBe('MeshBasicMaterial');
        expect(mat.toneMapped).toBe(false);
      }
    });
    board.dispose();
    const env = createEnvironment(map, THEMES.valley);
    const meshes: THREE.Object3D[] = [];
    env.object.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) meshes.push(o);
    });
    expect(meshes).toHaveLength(0);
    expect(env.object.children.filter((o) => (o as THREE.Light).isLight)).toHaveLength(2);
    env.dispose();
  });
});
