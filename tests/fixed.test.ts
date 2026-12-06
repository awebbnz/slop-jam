import { describe, expect, it } from 'vitest';
import {
  BP,
  STEP_DIAG,
  STEP_ORTHO,
  SUB,
  TICKS_PER_SECOND,
  absInt,
  chebyshev,
  clampInt,
  distSq,
  divFloor,
  isqrt,
  lengthInt,
  mulBp,
  ticksToCover,
} from '../src/sim/fixed';
import { createPrng, rngInt, rngRange, rngU32 } from '../src/sim/prng';

describe('constants', () => {
  it('have expected values', () => {
    expect(TICKS_PER_SECOND).toBe(20);
    expect(SUB).toBe(1000);
    expect(BP).toBe(10000);
    expect(STEP_ORTHO).toBe(1000);
    expect(STEP_DIAG).toBe(1414);
  });
});

describe('isqrt', () => {
  const ok = (n: number, r: number) => r * r <= n && n < (r + 1) * (r + 1);
  it('is exact for 0..10000', () => {
    for (let n = 0; n <= 10000; n++) {
      const r = isqrt(n);
      let b = 0;
      while ((b + 1) * (b + 1) <= n) b++;
      expect(r).toBe(b);
      expect(ok(n, r)).toBe(true);
    }
  });
  it('is exact for k*k and k*k-1 (sampled, k up to 2^26)', () => {
    const lim = 2 ** 26;
    const ks = new Set<number>([1, 2, 3, lim - 1, lim]);
    for (let k = 1; k <= lim; k += 40009) ks.add(k);
    for (let k = 1; k < 2000; k++) ks.add(k * 31337 % lim || 1);
    for (const k of ks) {
      expect(isqrt(k * k)).toBe(k);
      expect(isqrt(k * k - 1)).toBe(k - 1);
      expect(isqrt(k * k + 1)).toBe(k);
    }
  });
  it('handles 2^52', () => {
    expect(isqrt(2 ** 52)).toBe(2 ** 26);
    expect(isqrt(2 ** 52 - 1)).toBe(2 ** 26 - 1);
  });
  it('throws on negative', () => {
    expect(() => isqrt(-1)).toThrow();
  });
});

describe('integer helpers', () => {
  it('divFloor rounds toward -infinity', () => {
    expect(divFloor(7, 2)).toBe(3);
    expect(divFloor(-7, 2)).toBe(-4);
    expect(divFloor(-8, 2)).toBe(-4);
    expect(divFloor(-1, 1000)).toBe(-1);
    expect(divFloor(0, 5)).toBe(0);
  });
  it('mulBp rounds down incl. negatives', () => {
    expect(mulBp(100, 10000)).toBe(100);
    expect(mulBp(100, 5000)).toBe(50);
    expect(mulBp(3, 5000)).toBe(1);
    expect(mulBp(-3, 5000)).toBe(-2);
    expect(mulBp(-1, 1)).toBe(-1);
    expect(mulBp(1, 9999)).toBe(0);
    expect(mulBp(1000, 12500)).toBe(1250);
  });
  it('clampInt', () => {
    expect(clampInt(5, 0, 10)).toBe(5);
    expect(clampInt(-5, 0, 10)).toBe(0);
    expect(clampInt(15, 0, 10)).toBe(10);
    expect(clampInt(0, 0, 10)).toBe(0);
    expect(clampInt(10, 0, 10)).toBe(10);
  });
  it('absInt', () => {
    expect(absInt(-3)).toBe(3);
    expect(absInt(3)).toBe(3);
    expect(absInt(0)).toBe(0);
  });
  it('distSq', () => {
    expect(distSq(0, 0, 3, 4)).toBe(25);
    expect(distSq(-1, -1, 1, 1)).toBe(8);
    expect(distSq(2, 2, 2, 2)).toBe(0);
  });
  it('chebyshev', () => {
    expect(chebyshev(0, 0, 3, 4)).toBe(4);
    expect(chebyshev(0, 0, -5, 2)).toBe(5);
    expect(chebyshev(1, 1, 1, 1)).toBe(0);
  });
  it('lengthInt', () => {
    expect(lengthInt(3, 4)).toBe(5);
    expect(lengthInt(-3, -4)).toBe(5);
    expect(lengthInt(1, 1)).toBe(1);
    expect(lengthInt(0, 0)).toBe(0);
  });
  it('ticksToCover', () => {
    expect(ticksToCover(0, 50)).toBe(0);
    expect(ticksToCover(-10, 50)).toBe(0);
    expect(ticksToCover(100, 50)).toBe(2);
    expect(ticksToCover(101, 50)).toBe(3);
    expect(ticksToCover(1, 50)).toBe(1);
    expect(ticksToCover(49, 50)).toBe(1);
    expect(ticksToCover(50, 50)).toBe(1);
  });
});

describe('state-based PRNG matches createPrng', () => {
  for (const seed of [0, 1, 42, -1, -123456, 2 ** 32, 2 ** 32 + 7, 2 ** 40 + 12345, 0xdeadbeef]) {
    it(`seed ${seed}`, () => {
      const a = createPrng(seed);
      const h = { rngState: seed >>> 0 };
      for (let i = 0; i < 1000; i++) {
        switch (i % 3) {
          case 0:
            expect(rngU32(h)).toBe(a.nextU32());
            break;
          case 1:
            expect(rngInt(h, 1 + (i % 97))).toBe(a.int(1 + (i % 97)));
            break;
          default:
            expect(rngRange(h, -5, i % 11)).toBe(a.range(-5, i % 11));
        }
        expect(Number.isInteger(h.rngState)).toBe(true);
        expect(h.rngState).toBeGreaterThanOrEqual(0);
        expect(h.rngState).toBeLessThanOrEqual(0xffffffff);
      }
    });
  }
});
