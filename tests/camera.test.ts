import { describe, expect, it } from 'vitest';
import { clampPitch, clampYaw, normaliseAngle } from '../src/render/camera';
import type { CameraMode } from '../src/render/camera';

const PI = Math.PI;
const A: CameraMode = { kind: 'setup', side: 'A' };
const B: CameraMode = { kind: 'setup', side: 'B' };
const R: CameraMode = { kind: 'replay' };
const deg = (d: number) => (d * PI) / 180;

describe('normaliseAngle', () => {
  it('maps to (-PI, PI]', () => {
    expect(normaliseAngle(PI)).toBeCloseTo(PI);
    expect(normaliseAngle(-PI)).toBeCloseTo(PI);
    expect(normaliseAngle(3 * PI)).toBeCloseTo(PI);
    expect(normaliseAngle(-3 * PI)).toBeCloseTo(PI);
    expect(normaliseAngle(-1.5 * PI)).toBeCloseTo(0.5 * PI);
    expect(normaliseAngle(0)).toBe(0);
    expect(normaliseAngle(2 * PI)).toBeCloseTo(0);
    expect(normaliseAngle(1)).toBe(1);
  });
});

describe('clampYaw', () => {
  it('setup A clamps to [-PI/2, PI/2]', () => {
    expect(clampYaw(0, A)).toBe(0);
    expect(clampYaw(1.0, A)).toBeCloseTo(1.0);
    expect(clampYaw(2.0, A)).toBeCloseTo(PI / 2);
    expect(clampYaw(-2.0, A)).toBeCloseTo(-PI / 2);
    expect(clampYaw(PI, A)).toBeCloseTo(PI / 2); // tie: goes to +PI/2
  });
  it('setup B clamps to within PI/2 of PI', () => {
    expect(clampYaw(PI, B)).toBeCloseTo(PI);
    expect(clampYaw(2.0, B)).toBeCloseTo(2.0);
    expect(clampYaw(1.0, B)).toBeCloseTo(PI / 2);
    expect(clampYaw(-2.0, B)).toBeCloseTo(-2.0); // 4.28 rad, inside arc
    expect(clampYaw(-1.0, B)).toBeCloseTo(-PI / 2); // 3PI/2 normalised
    // Tie at 0: always resolves to 3PI/2, i.e. -PI/2 normalised.
    expect(clampYaw(0, B)).toBeCloseTo(-PI / 2);
  });
  it('setup B results always lie in the arc', () => {
    for (let a = -7; a <= 7; a += 0.1) {
      const y = clampYaw(a, B);
      const d = Math.abs(normaliseAngle(y - PI));
      expect(d).toBeLessThanOrEqual(PI / 2 + 1e-9);
    }
  });
  it('replay is unclamped', () => {
    expect(clampYaw(0.3, R)).toBeCloseTo(0.3);
    expect(clampYaw(PI, R)).toBeCloseTo(PI);
    expect(clampYaw(3 * PI, R)).toBeCloseTo(PI);
    expect(clampYaw(-2.5, R)).toBeCloseTo(-2.5);
  });
});

describe('clampPitch', () => {
  it('setup 35..65 deg', () => {
    expect(clampPitch(deg(10), A)).toBeCloseTo(deg(35));
    expect(clampPitch(deg(50), B)).toBeCloseTo(deg(50));
    expect(clampPitch(deg(80), A)).toBeCloseTo(deg(65));
  });
  it('replay 20..80 deg', () => {
    expect(clampPitch(deg(5), R)).toBeCloseTo(deg(20));
    expect(clampPitch(deg(50), R)).toBeCloseTo(deg(50));
    expect(clampPitch(deg(89), R)).toBeCloseTo(deg(80));
  });
});
