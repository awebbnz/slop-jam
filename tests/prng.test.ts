import { describe, expect, it } from 'vitest';
import { createPrng } from '../src/sim/prng';

describe('prng', () => {
  it('same seed gives same sequence', () => {
    const a = createPrng(123);
    const b = createPrng(123);
    for (let i = 0; i < 100; i++) expect(a.nextU32()).toBe(b.nextU32());
  });
  it('different seeds differ', () => {
    const a = createPrng(1);
    const b = createPrng(2);
    const sa = Array.from({ length: 10 }, () => a.nextU32());
    const sb = Array.from({ length: 10 }, () => b.nextU32());
    expect(sa).not.toEqual(sb);
  });
  it('int stays in range and hits every value', () => {
    const p = createPrng(7);
    const seen = new Set<number>();
    for (let i = 0; i < 10000; i++) {
      const v = p.int(6);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(6);
      seen.add(v);
    }
    expect(seen.size).toBe(6);
  });
  it('range is inclusive on both ends', () => {
    const p = createPrng(9);
    const seen = new Set<number>();
    for (let i = 0; i < 2000; i++) {
      const v = p.range(-2, 3);
      expect(v).toBeGreaterThanOrEqual(-2);
      expect(v).toBeLessThanOrEqual(3);
      seen.add(v);
    }
    expect([...seen].sort((a, b) => a - b)).toEqual([-2, -1, 0, 1, 2, 3]);
  });
  it('all outputs are integers', () => {
    const p = createPrng(-5);
    for (let i = 0; i < 1000; i++) {
      expect(Number.isInteger(p.nextU32())).toBe(true);
      expect(Number.isInteger(p.int(1000))).toBe(true);
      expect(Number.isInteger(p.range(-10, 10))).toBe(true);
    }
  });
  it('nextU32 stays in uint32 range', () => {
    const p = createPrng(0);
    for (let i = 0; i < 1000; i++) {
      const v = p.nextU32();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(0xffffffff);
    }
  });
});
