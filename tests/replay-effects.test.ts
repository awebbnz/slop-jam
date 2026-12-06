import { describe, expect, it } from 'vitest';
import { arcHeightFor, clamp01, easeOut, hash01, lifeOpacity, shotProgress } from '../src/render/replay/effects';

describe('replay effects helpers', () => {
  it('arc heights increase with weapon weight', () => {
    expect(arcHeightFor('mg')).toBe(0);
    expect(arcHeightFor('missile')).toBeLessThan(arcHeightFor('bomb'));
    expect(arcHeightFor('bomb')).toBeLessThan(arcHeightFor('artillery'));
  });
  it('shotProgress clamps and handles zero-length flights', () => {
    expect(shotProgress(5, 10, 20)).toBe(0);
    expect(shotProgress(15, 10, 20)).toBeCloseTo(0.5);
    expect(shotProgress(30, 10, 20)).toBe(1);
    expect(shotProgress(10.5, 10, 10)).toBe(0.5);
  });
  it('hash01 is deterministic and in range', () => {
    expect(hash01(1, 2, 3)).toBe(hash01(1, 2, 3));
    for (let i = 0; i < 100; i++) {
      const h = hash01(i, 7, -3);
      expect(h).toBeGreaterThanOrEqual(0);
      expect(h).toBeLessThan(1);
    }
  });
  it('easing and fades behave', () => {
    expect(easeOut(0)).toBe(0);
    expect(easeOut(1)).toBe(1);
    expect(clamp01(-1)).toBe(0);
    expect(lifeOpacity(0, 24)).toBe(1);
    expect(lifeOpacity(24, 24)).toBe(0);
  });
});
