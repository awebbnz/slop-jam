import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { generateTerrain } from '../src/sim/terrain';
import { createBoard } from '../src/render/board';
import { THEMES, THEME_IDS } from '../src/data/themes';
import { tileCenterZ } from '../src/render/layout';

function fnv(arr: ArrayLike<number>): number {
  const b = new Uint8Array(new Float32Array(Array.from(arr as ArrayLike<number>)).buffer);
  let h = 0x811c9dc5;
  for (const v of b) h = Math.imul(h ^ v, 0x01000193) >>> 0;
  return h;
}
type View = ReturnType<typeof createBoard>;
function meshes(view: View): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  view.object.traverse((o) => { if ((o as THREE.Mesh).isMesh) out.push(o as THREE.Mesh); });
  return out;
}
const attr = (m: THREE.Mesh, n: string): Float32Array => m.geometry.getAttribute(n).array as Float32Array;

describe('classic board', () => {
  it('is unchanged by the v2 work', () => {
    const map = generateTerrain(1);
    const a = createBoard(map), b = createBoard(map, { style: 'classic' });
    const ga = meshes(a)[0]!, gb = meshes(b)[0]!;
    expect(Array.from(attr(ga, 'position'))).toEqual(Array.from(attr(gb, 'position')));
    expect(Array.from(attr(ga, 'color'))).toEqual(Array.from(attr(gb, 'color')));
    // Recorded BEFORE the v2 work, from the original classic code (seed 1).
    expect(attr(ga, 'position').length).toBe(92142);
    expect(attr(ga, 'color').length).toBe(92142);
    expect(fnv(attr(ga, 'position'))).toBe(2750232888);
    expect(fnv(attr(ga, 'color'))).toBe(3315979149);
  });
});

/** Mean colour of the flat up-facing triangles whose centroid lies in the given tile row. */
function rowTopMean(m: THREE.Mesh, z: number): THREE.Color {
  const p = attr(m, 'position'), c = attr(m, 'color');
  let r = 0, g = 0, b = 0, n = 0;
  for (let t = 0; t + 8 < p.length; t += 9) {
    const y0 = p[t + 1]!;
    if (Math.abs(p[t + 4]! - y0) > 1e-6 || Math.abs(p[t + 7]! - y0) > 1e-6) continue;
    const cz = (p[t + 2]! + p[t + 5]! + p[t + 8]!) / 3;
    if (Math.abs(cz - z) > 0.2) continue;
    const xs = [p[t]!, p[t + 3]!, p[t + 6]!];
    if (Math.max(...xs) - Math.min(...xs) < 0.4) continue; // tile tops only (skips stones)
    r += c[t]!; g += c[t + 1]!; b += c[t + 2]!; n++;
  }
  expect(n).toBeGreaterThan(0);
  return new THREE.Color(r / n, g / n, b / n);
}

describe('v2 board', () => {
  for (const id of THEME_IDS) {
    for (const seed of [1, 2]) {
      it(`builds for ${id} seed ${seed}`, () => {
        const theme = THEMES[id];
        const map = generateTerrain(seed);
        const v = createBoard(map, { style: 'v2', theme });
        const ms = meshes(v);
        expect(ms.length).toBeLessThanOrEqual(2);
        expect(v.object.name).toBe('board');
        const board = ms[0]!;
        expect(board.castShadow && board.receiveShadow).toBe(true);
        expect((board.material as THREE.MeshStandardMaterial).vertexColors).toBe(true);
        // Stable colours.
        const v2 = createBoard(map, { style: 'v2', theme });
        expect(Array.from(attr(meshes(v2)[0]!, 'color'))).toEqual(Array.from(attr(board, 'color')));
        // Team tint: row 0 warmer than the last row, which is cooler (r-b).
        const rb = (c: THREE.Color): number => c.r - c.b;
        const a = rowTopMean(board, tileCenterZ(map, 0));
        const b = rowTopMean(board, tileCenterZ(map, map.height - 1));
        expect(rb(a)).toBeGreaterThan(rb(b));
        const grass = new THREE.Color(theme.grass);
        expect(a.r).toBeGreaterThan(grass.r * 0.98);
        expect(b.b).toBeGreaterThan(grass.b * 0.98);
        // River bank is sand-ish: brighter blue-less than grass? compare to sand within tolerance.
        const sand = new THREE.Color(theme.sand);
        const bank = rowTopMean(board, tileCenterZ(map, map.height / 2 - 1));
        expect(Math.abs(bank.r - sand.r)).toBeLessThan(0.08);
        expect(Math.abs(bank.g - sand.g)).toBeLessThan(0.08);
        expect(Math.abs(bank.b - sand.b)).toBeLessThan(0.08);
        // Water animates in place.
        const water = ms[1]!;
        const before = Array.from(attr(water, 'position'));
        v.update?.(1.3);
        expect(Array.from(attr(water, 'position'))).not.toEqual(before);
        expect(() => v.dispose()).not.toThrow();
        v2.dispose();
      });
    }
  }
});
