import { describe, expect, it } from 'vitest';
import { TERRAIN } from '../src/data/terrain';
import { generateTerrain, hashHeightMap, lastGenerationRerolls, validateTerrain } from '../src/sim/terrain';
import type { HeightMap } from '../src/sim/types';

function flat(v: number): HeightMap {
  return {
    width: TERRAIN.width,
    height: TERRAIN.height,
    heights: new Int8Array(TERRAIN.width * TERRAIN.height).fill(v),
  };
}

describe('terrain', () => {
  it('same seed -> same hash', () => {
    for (let s = 0; s < 20; s++) {
      expect(hashHeightMap(generateTerrain(s))).toBe(hashHeightMap(generateTerrain(s)));
    }
  });

  it('1000 seeds all valid, distinct, asymmetric, fast', () => {
    const t0 = Date.now();
    const hashes = new Set<number>();
    let asym = 0;
    let totalRerolls = 0;
    let maxRerolls = 0;
    const W = TERRAIN.width;
    const H = TERRAIN.height;
    for (let s = 0; s < 1000; s++) {
      const map = generateTerrain(s);
      const r = lastGenerationRerolls();
      totalRerolls += r;
      if (r > maxRerolls) maxRerolls = r;
      expect(validateTerrain(map)).toEqual([]);
      hashes.add(hashHeightMap(map));
      let mirrored = true;
      for (let y = 0; y < H / 2 && mirrored; y++) {
        for (let x = 0; x < W; x++) {
          if (map.heights[y * W + x] !== map.heights[(H - 1 - y) * W + x]) {
            mirrored = false;
            break;
          }
        }
      }
      if (!mirrored) asym++;
    }
    const elapsed = Date.now() - t0;
    console.log(`mean rerolls ${totalRerolls / 1000}, max rerolls ${maxRerolls}, ${elapsed} ms`);
    expect(hashes.size).toBeGreaterThanOrEqual(950);
    expect(asym).toBeGreaterThanOrEqual(900);
    expect(elapsed).toBeLessThan(5000);
  });

  it('validateTerrain accepts nothing for a flat map (no high ground) but flags the right rule', () => {
    expect(validateTerrain(flat(0)).some((e) => e.includes('high ground'))).toBe(true);
  });

  it('detects cliffs', () => {
    const m = flat(0);
    m.heights[5 * TERRAIN.width + 5] = 3;
    expect(validateTerrain(m).some((e) => e.includes('differ by more'))).toBe(true);
  });

  it('detects fairness violation', () => {
    const m = flat(0);
    // Side A raised to maxHeight with a ramp down to the midline so slopes are legal; side B stays at 0.
    const W = TERRAIN.width;
    const half = TERRAIN.height / 2;
    for (let y = 0; y < half; y++) {
      const h = Math.min(TERRAIN.maxHeight, half - y);
      for (let x = 0; x < W; x++) m.heights[y * W + x] = h;
    }
    expect(validateTerrain(m).some((e) => e.includes('half averages'))).toBe(true);
  });

  it('detects 1x1 orphan peaks and holes', () => {
    const W = TERRAIN.width;
    const peak = flat(1);
    peak.heights[10 * W + 10] = 2;
    expect(validateTerrain(peak).some((e) => e.includes('orphan'))).toBe(true);
    const hole = flat(1);
    hole.heights[10 * W + 10] = 0;
    expect(validateTerrain(hole).some((e) => e.includes('orphan'))).toBe(true);
    const block = flat(1);
    for (const [x, y] of [[10, 10], [11, 10], [10, 11], [11, 11]] as const) block.heights[y * W + x] = 2;
    expect(validateTerrain(block).some((e) => e.includes('orphan'))).toBe(false);
  });

  it('detects out-of-range heights', () => {
    const m = flat(0);
    m.heights[0] = 9;
    expect(validateTerrain(m).length).toBeGreaterThan(0);
  });
});
