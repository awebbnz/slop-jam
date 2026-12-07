import { afterEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  DEFAULT_DISTANCE_SETUP,
  DEFAULT_PITCH,
  DEFAULT_REPLAY_VIEW_ID,
  MAX_DISTANCE,
  MIN_DISTANCE,
  REPLAY_PITCH_MAX,
  REPLAY_PITCH_MIN,
  REPLAY_VIEWS,
  SETUP_PANEL_SHARE,
  SETUP_VIEW_SHIFT,
  SETUP_VIEW_SHIFT_X,
  clampPitch,
  clampYaw,
  createCameraController,
  defaultBoardSize,
  fitDistance,
  nextReplayViewIndex,
  normaliseAngle,
  replayFitDistance,
  setupFitDistance,
  setupLook,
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

// ---- Fitting and setup pan --------------------------------------------------------------------

const FOV = 35;
const ASPECTS = [1366 / 768, 1920 / 1080];
type Pt = [number, number, number];

/** Project world points through a real camera placed with the layout.ts yaw convention. */
function project(
  pts: readonly Pt[],
  look: { x: number; y: number; z: number },
  yaw: number,
  pitch: number,
  dist: number,
  aspect: number,
): THREE.Vector3[] {
  const cam = new THREE.PerspectiveCamera(FOV, aspect, 0.1, 1000);
  cam.position.set(
    look.x + dist * Math.cos(pitch) * Math.sin(yaw),
    look.y + dist * Math.sin(pitch),
    look.z - dist * Math.cos(pitch) * Math.cos(yaw),
  );
  cam.lookAt(look.x, look.y, look.z);
  cam.updateMatrixWorld(true);
  cam.updateProjectionMatrix();
  return pts.map(([x, y, z]) => new THREE.Vector3(x, y, z).project(cam));
}

function corners(width: number, z0: number, z1: number): Pt[] {
  const pts: Pt[] = [];
  for (const y of [0, 1]) for (const x of [-width / 2, width / 2]) for (const z of [z0, z1]) pts.push([x, y, z]);
  return pts;
}

describe('fitDistance', () => {
  const board = defaultBoardSize();
  const wide = corners(board.width, -board.depth / 2, board.depth / 2);
  const scattered: Pt[] = [
    [-17, 0, -11],
    [16, 1, 5],
    [3, 0.5, 11],
    [-9, 1, 2],
    [12, 0, -7],
  ];
  const sets: Pt[][] = [wide, scattered, [[10, 0, 0], [-10, 1, 3]]];
  const yawPitch: [number, number][] = [
    [0, DEFAULT_PITCH],
    [Math.PI, deg(35)],
    [deg(40), deg(50)],
    [deg(-90), deg(60)],
    [deg(135), deg(25)],
    [deg(70), deg(75)],
  ];
  const bounds = { xLimit: 0.9, yMin: -0.6, yMax: 0.8 };

  it('keeps every point inside the bounds and touches one of them', () => {
    const look = { x: 1, y: 0, z: -2 };
    for (const pts of sets)
      for (const [yaw, pitch] of yawPitch)
        for (const aspect of ASPECTS) {
          const d = fitDistance(pts, look, yaw, pitch, aspect, FOV, bounds);
          const ndc = project(pts, look, yaw, pitch, d, aspect);
          let touch = Infinity;
          for (const p of ndc) {
            expect(Math.abs(p.x)).toBeLessThanOrEqual(bounds.xLimit + 1e-6);
            expect(p.y).toBeGreaterThanOrEqual(bounds.yMin - 1e-6);
            expect(p.y).toBeLessThanOrEqual(bounds.yMax + 1e-6);
            touch = Math.min(touch, bounds.xLimit - Math.abs(p.x), p.y - bounds.yMin, bounds.yMax - p.y);
          }
          expect(touch).toBeLessThan(1e-3);
        }
  });
});

describe('setupFitDistance', () => {
  const board = defaultBoardSize();
  for (const side of ['A', 'B'] as const)
    for (const aspect of ASPECTS)
      it(`fits side ${side} half at aspect ${aspect.toFixed(3)} with the app view offsets`, () => {
        const sign = side === 'A' ? -1 : 1;
        const yaw = side === 'A' ? 0 : Math.PI;
        const d = setupFitDistance(board, side, aspect, FOV);
        const z0 = sign * board.depth / 2;
        const pts = corners(board.width, Math.min(z0, 0), Math.max(z0, 0));
        const ndc = project(pts, setupLook(board, side), yaw, DEFAULT_PITCH, d, aspect);
        let nearest = Infinity;
        for (const p of ndc) {
          const x = p.x - 2 * SETUP_VIEW_SHIFT_X;
          const y = p.y + 2 * SETUP_VIEW_SHIFT;
          expect(x).toBeGreaterThanOrEqual(-1);
          expect(x).toBeLessThanOrEqual(1 - 2 * SETUP_PANEL_SHARE);
          expect(y).toBeGreaterThanOrEqual(-1);
          expect(y).toBeLessThanOrEqual(1);
          nearest = Math.min(nearest, y);
        }
        expect(nearest).toBeGreaterThanOrEqual(-0.4 - 1e-6);
      });
});

describe('replayFitDistance', () => {
  const board = defaultBoardSize();
  const pts = corners(board.width, -board.depth / 2, board.depth / 2);
  for (const v of REPLAY_VIEWS)
    for (const aspect of ASPECTS)
      it(`fits the whole board for ${v.id} at aspect ${aspect.toFixed(3)}`, () => {
        const d = replayFitDistance(board, v.yaw, v.pitch, aspect, FOV);
        for (const p of project(pts, { x: 0, y: 0, z: 0 }, v.yaw, v.pitch, d, aspect)) {
          expect(Math.abs(p.x)).toBeLessThanOrEqual(1);
          expect(p.y).toBeGreaterThanOrEqual(-0.7);
          expect(p.y).toBeLessThanOrEqual(0.85);
        }
      });
});

describe('distance limits', () => {
  it('MAX_DISTANCE exceeds every default and MIN_DISTANCE is below the setup default', () => {
    for (const v of REPLAY_VIEWS) expect(MAX_DISTANCE).toBeGreaterThan(v.distance);
    expect(MAX_DISTANCE).toBeGreaterThan(DEFAULT_DISTANCE_SETUP);
    expect(MIN_DISTANCE).toBeLessThan(DEFAULT_DISTANCE_SETUP);
  });
});

describe('controller setup pan', () => {
  const g = globalThis as unknown as { window?: unknown };
  const hadWindow = 'window' in g;
  const oldWindow = g.window;
  afterEach(() => {
    if (hadWindow) g.window = oldWindow;
    else delete g.window;
  });

  function make() {
    const listeners = new Map<string, ((e: unknown) => void)[]>();
    g.window = {
      addEventListener: (t: string, f: (e: unknown) => void) => listeners.set(t, [...(listeners.get(t) ?? []), f]),
      removeEventListener: () => {},
    };
    const dom = {
      addEventListener: () => {},
      removeEventListener: () => {},
      setPointerCapture: () => {},
      releasePointerCapture: () => {},
      clientWidth: 1366,
    } as unknown as HTMLElement;
    const camera = new THREE.PerspectiveCamera(FOV, 16 / 9, 0.1, 1000);
    const ctl = createCameraController(camera, dom);
    const key = (type: 'keydown' | 'keyup', k: string) =>
      listeners.get(type)!.forEach((f) =>
        f({ key: k, target: null, ctrlKey: false, metaKey: false, altKey: false, repeat: false, preventDefault() {} }),
      );
    return { ctl, key };
  }

  it('pans while a key is held, never beyond the max, and clamps', () => {
    const { ctl, key } = make();
    expect(ctl.getPan()).toBe(0);
    key('keydown', 'd');
    for (let i = 0; i < 3; i++) {
      ctl.update(0.1);
      expect(Math.abs(ctl.getPan())).toBeLessThanOrEqual(ctl.getMaxPan() + 1e-9);
    }
    key('keyup', 'd');
    expect(Math.abs(ctl.getPan())).toBeGreaterThan(0.1);
    key('keydown', 'd');
    for (let i = 0; i < 300; i++) {
      ctl.update(0.1);
      expect(Math.abs(ctl.getPan())).toBeLessThanOrEqual(ctl.getMaxPan() + 1e-9);
    }
    expect(Math.abs(ctl.getPan())).toBeGreaterThan(ctl.getMaxPan() - 1e-3);
    key('keyup', 'd');
    ctl.resetView();
    for (let i = 0; i < 30; i++) ctl.update(0.1);
    expect(Math.abs(ctl.getPan())).toBeLessThan(1e-3);
  });

  it('does not pan in replay mode', () => {
    const { ctl, key } = make();
    ctl.setMode({ kind: 'replay' });
    key('keydown', 'd');
    for (let i = 0; i < 20; i++) ctl.update(0.1);
    key('keyup', 'd');
    expect(ctl.getPan()).toBe(0);
  });
});
