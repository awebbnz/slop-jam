import { describe, expect, it } from 'vitest';
import { arcHeightFor, clamp01, easeOut, hash01, lifeOpacity, orbitOffset, procColor, procRingRadius, shotProgress } from '../src/render/replay/effects';

describe('replay effects helpers', () => {
  it('arc heights increase with weapon weight', () => {
    expect(arcHeightFor('mg')).toBe(0);
    expect(arcHeightFor('melee')).toBe(0);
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
  it('procRingRadius grows monotonically to the radius and is never negative', () => {
    let prev = -1;
    for (let a = -3; a <= 30; a += 0.5) {
      const r = procRingRadius(a, 2);
      expect(r).toBeGreaterThanOrEqual(0);
      expect(r).toBeGreaterThanOrEqual(prev);
      expect(r).toBeLessThanOrEqual(2 + 1e-9);
      prev = r;
    }
    expect(procRingRadius(0, 2)).toBeCloseTo(0.3);
    expect(procRingRadius(10, 2)).toBeCloseTo(2);
    expect(procRingRadius(5, 0)).toBe(0);
    expect(procRingRadius(0, 0.1)).toBeCloseTo(0.1);
  });
  it('procColor knows the upgrade ids and falls back to white', () => {
    expect(procColor('earthquake')).toBe(0xc9a46a);
    expect(procColor('reactive_armour')).toBe(0xff6b3d);
    expect(procColor('emergency_repair')).toBe(0x7dff8a);
    expect(procColor('nope')).toBe(0xffffff);
  });
  it('orbitOffset gives n evenly spaced unit-length points', () => {
    const n = 3;
    const pts = [0, 1, 2].map((k) => ({ ...orbitOffset(7.5, k, n) }));
    for (const p of pts) expect(Math.hypot(p.x, p.z)).toBeCloseTo(1);
    for (let k = 0; k < n; k++) {
      const a = pts[k]!;
      const b = pts[(k + 1) % n]!;
      expect(a.x * b.x + a.z * b.z).toBeCloseTo(Math.cos((Math.PI * 2) / n));
    }
    expect(orbitOffset(0, 0, 3)).not.toEqual(orbitOffset(5, 0, 3));
  });
});
