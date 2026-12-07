import { describe, expect, it } from 'vitest';
import { smokePuff } from '../src/render/units';

describe('smokePuff', () => {
  it('is pure and loops', () => {
    expect(smokePuff(1.234, 1, 0.7)).toEqual(smokePuff(1.234, 1, 0.7));
    const a = smokePuff(0.5, 0, 0.3);
    const b = smokePuff(0.5 + 2.6, 0, 0.3);
    expect(b.rise).toBeCloseTo(a.rise, 6);
    expect(b.opacity).toBeCloseTo(a.opacity, 6);
  });

  it('stays in sane ranges and fades at both ends', () => {
    for (let i = 0; i < 3; i++) {
      let max = 0;
      for (let t = 0; t < 6; t += 0.05) {
        const p = smokePuff(t, i, 1.7);
        expect(p.rise).toBeGreaterThanOrEqual(0);
        expect(p.rise).toBeLessThanOrEqual(0.5 + 1e-9);
        expect(p.opacity).toBeGreaterThanOrEqual(0);
        expect(p.opacity).toBeLessThanOrEqual(0.55);
        expect(p.scale).toBeGreaterThan(0);
        expect(Number.isFinite(p.drift)).toBe(true);
        max = Math.max(max, p.opacity);
      }
      expect(max).toBeGreaterThan(0.2);
    }
  });

  it('staggers the puffs', () => {
    const r = [0, 1, 2].map((i) => smokePuff(0, i, 0).rise);
    expect(new Set(r).size).toBe(3);
  });

  it('rises over the loop', () => {
    expect(smokePuff(0.1, 0, 0).rise).toBeLessThan(smokePuff(1.5, 0, 0).rise);
  });
});
