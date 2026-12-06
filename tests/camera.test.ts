import { describe, expect, it } from 'vitest';
import {
  DEFAULT_REPLAY_VIEW_ID,
  MAX_DISTANCE,
  MIN_DISTANCE,
  REPLAY_PITCH_MAX,
  REPLAY_PITCH_MIN,
  REPLAY_VIEWS,
  clampPitch,
  clampYaw,
  nextReplayViewIndex,
  normaliseAngle,
} from '../src/render/camera';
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

describe('REPLAY_VIEWS', () => {
  it('has 6 presets in strictly increasing yaw order with unique ids', () => {
    expect(REPLAY_VIEWS).toHaveLength(6);
    for (let i = 1; i < REPLAY_VIEWS.length; i++) expect(REPLAY_VIEWS[i]!.yaw).toBeGreaterThan(REPLAY_VIEWS[i - 1]!.yaw);
    expect(new Set(REPLAY_VIEWS.map((v) => v.id)).size).toBe(6);
  });
  it('contains the default view', () => {
    expect(REPLAY_VIEWS.some((v) => v.id === DEFAULT_REPLAY_VIEW_ID)).toBe(true);
  });
  it('corners sit at +-45/+-135 deg and sides at +-90 deg', () => {
    const yawDeg = (id: string) => (REPLAY_VIEWS.find((v) => v.id === id)!.yaw * 180) / PI;
    expect(yawDeg('corner-b-west')).toBeCloseTo(-135);
    expect(yawDeg('side-west')).toBeCloseTo(-90);
    expect(yawDeg('corner-a-west')).toBeCloseTo(-45);
    expect(yawDeg('corner-a-east')).toBeCloseTo(45);
    expect(yawDeg('side-east')).toBeCloseTo(90);
    expect(yawDeg('corner-b-east')).toBeCloseTo(135);
  });
  it('pitch and distance lie within the replay limits', () => {
    for (const v of REPLAY_VIEWS) {
      expect(v.pitch).toBeGreaterThanOrEqual(REPLAY_PITCH_MIN);
      expect(v.pitch).toBeLessThanOrEqual(REPLAY_PITCH_MAX);
      expect(v.distance).toBeGreaterThanOrEqual(MIN_DISTANCE);
      expect(v.distance).toBeLessThanOrEqual(MAX_DISTANCE);
    }
  });
});

describe('nextReplayViewIndex', () => {
  it('steps and wraps', () => {
    expect(nextReplayViewIndex(0, 1, 6)).toBe(1);
    expect(nextReplayViewIndex(5, 1, 6)).toBe(0);
    expect(nextReplayViewIndex(0, -1, 6)).toBe(5);
    expect(nextReplayViewIndex(3, -1, 6)).toBe(2);
  });
});
