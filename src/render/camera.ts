// Orbit camera controller for laptops (mouse/trackpad + keyboard). Render only: floats are fine.
// Yaw convention is defined in layout.ts:
//   position.x = target.x + dist * cos(pitch) * sin(yaw)
//   position.y = target.y + dist * sin(pitch)
//   position.z = target.z - dist * cos(pitch) * cos(yaw)
import * as THREE from 'three';
import type { Side } from '../sim/types';
import { TERRAIN } from '../data/terrain';
import { TILE_SIZE, YAW_BEHIND_A, YAW_BEHIND_B } from './layout';

export type CameraMode = { kind: 'setup'; side: Side } | { kind: 'replay' };

export interface CameraController {
  /** Switch mode. Setup: yaw resets to behind that side, pitch 50 deg. Replay: goes to DEFAULT_REPLAY_VIEW_ID. Transition is smoothed. */
  setMode(mode: CameraMode): void;
  getMode(): CameraMode;
  /** Current (smoothed) yaw in radians, layout.ts convention, normalised to (-PI, PI]. */
  getYaw(): number;
  /** Reset to the current mode's default view. */
  resetView(): void;
  /** Replay mode only: swing to the next (+1) or previous (-1) preset, wrapping. No-op in setup mode. */
  swingReplayView(step: 1 | -1): void;
  /** Replay mode only: jump (smoothly) to a preset by index into REPLAY_VIEWS. */
  setReplayView(index: number): void;
  /** Index of the current (target) replay preset. */
  getReplayViewIndex(): number;
  /** Board size in world units (x width, z depth). Defaults to the terrain size; refits default distances and limits. */
  setBoardSize(width: number, depth: number): void;
  /** Setup pan: current (smoothed) sideways offset of the view centre along the board's x axis, world units. */
  getPan(): number;
  /** Largest allowed |pan| (half the board width). */
  getMaxPan(): number;
  /** Call once per frame. Applies held keys, smoothing, and writes camera.position / lookAt. */
  update(dtSeconds: number): void;
  dispose(): void;
}

// ---- Tuning constants -------------------------------------------------------------------------
const DEG = Math.PI / 180;
export const DEFAULT_PITCH = 50 * DEG;
/** Closest zoom: about 10 tiles of board height on screen, enough to read a unit's sprite and bars. */
export const MIN_DISTANCE = 8;
export const SETUP_PITCH_MIN = 35 * DEG;
export const SETUP_PITCH_MAX = 65 * DEG;
export const REPLAY_PITCH_MIN = 20 * DEG;
export const REPLAY_PITCH_MAX = 80 * DEG;
/** Vertical field of view (degrees) assumed when the camera's own fov is not at hand (module-level presets). */
const FOV_DEG = 35;
/** Aspect ratio the module-level presets and MAX_DISTANCE are computed for (16:9). */
const PRESET_ASPECT = 16 / 9;
/** Share of screen height (setup) the app shifts the picture up by so the near rows clear the card tray. */
export const SETUP_VIEW_SHIFT = 0.13;
/**
 * Share of screen width the setup side panel (stance buttons, Ready) covers at 1366 px (about 184 px).
 * The app shifts the setup picture left by half of it, and the half is fitted into the remaining
 * width, so the panel does not cover the right end of the player's half.
 */
export const SETUP_PANEL_SHARE = 0.14;
/** Share of screen width (setup) the app shifts the picture left by. */
export const SETUP_VIEW_SHIFT_X = SETUP_PANEL_SHARE / 2;
/** Fit margins in NDC (-1..1): horizontal limit, and the vertical band of the *screen* the board must stay inside. */
const FIT_X = 0.95;
/** Setup: the nearest row must stay above the message line (186 px + ~35 px from the bottom, ~29% of 768). */
const SETUP_FIT_Y_MIN = -0.4;
const SETUP_FIT_Y_MAX = 0.9;
/** Replay: leave room for the top bar and the transport bar. */
// Transport bar about 103 px (0.27 of half the height at 768 px), top bar about 68 px; margins included.
const REPLAY_FIT_Y_MIN = -0.68;
const REPLAY_FIT_Y_MAX = 0.8;
/** Extra world units shown past the midline in the setup view, and the tallest terrain (height 5 * 0.2). */
const SETUP_MIDLINE_EXTRA = 1;
const TERRAIN_TOP = 1;
/** MAX_DISTANCE is this much more than the largest whole-board fit, so every preset can be zoomed out a bit. */
const MAX_ZOOM_SLACK = 1.15;
/** Keyboard pan rate in screen widths of the setup view per second, and drag/wheel unaffected. */
export const KEY_PAN_SPEED = 0.35;
/** Half-width of the setup yaw arc around "behind my side". */
export const SETUP_YAW_HALF_ARC = Math.PI / 2;
/** Keyboard rates (per second). */
export const KEY_YAW_SPEED = 90 * DEG;
export const KEY_PITCH_SPEED = 40 * DEG;
/** Zoom speed for held keys, as a distance multiplier exponent per second. */
export const KEY_ZOOM_SPEED = 0.9;
/** Mouse sensitivities. */
export const DRAG_YAW_PER_PX = 0.006;
export const DRAG_PITCH_PER_PX = 0.004;
/** Wheel: distance *= exp(deltaPixels * WHEEL_ZOOM_PER_PX). Line-mode deltas are scaled by WHEEL_LINE_PX. */
export const WHEEL_ZOOM_PER_PX = 0.0012;
export const WHEEL_LINE_PX = 16;
/** Exponential smoothing rate (1/s): current approaches desired by 1 - exp(-rate*dt) per update. */
export const SMOOTHING_RATE = 14;
/** Yaw smoothing rate in replay: slower than SMOOTHING_RATE so a preset swing reads as a deliberate camera move. */
export const REPLAY_YAW_SMOOTHING_RATE = 5;
/** Horizontal left-drag distance (px) in replay that swings one preset. */
export const REPLAY_DRAG_SWING_PX = 80;
/** Largest dt accepted by update(), to survive tab switches. */
export const MAX_DT = 0.1;

const TWO_PI = Math.PI * 2;

// ---- Fitting ----------------------------------------------------------------------------------

export interface BoardSize {
  /** World units along x. */
  readonly width: number;
  /** World units along z. */
  readonly depth: number;
}

export function defaultBoardSize(): BoardSize {
  return { width: TERRAIN.width * TILE_SIZE, depth: TERRAIN.height * TILE_SIZE };
}

export interface FitBounds {
  readonly xLimit: number;
  readonly yMin: number;
  readonly yMax: number;
}

/**
 * Smallest camera distance at which every point (x, y, z) projects inside the bounds, for a camera
 * looking at `look` from (yaw, pitch) with vertical fov `fovDeg`. Closed form: the camera sits at
 * look - d * forward, so a point q (relative to look) has depth q.f + d and screen x = q.r / (depth * tanH).
 */
export function fitDistance(
  points: readonly (readonly [number, number, number])[],
  look: { x: number; y: number; z: number },
  yaw: number,
  pitch: number,
  aspect: number,
  fovDeg: number,
  b: FitBounds,
): number {
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const f = [-cp * Math.sin(yaw), -sp, cp * Math.cos(yaw)] as const;
  // forward x up, normalised (its length is cos(pitch)); then up = right x forward is unit length too.
  const r = [-f[2] / cp, 0, f[0] / cp] as const;
  const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]] as const;
  const tanV = Math.tan((fovDeg * DEG) / 2);
  const tanH = tanV * aspect;
  let d = 0;
  for (const [px, py, pz] of points) {
    const q = [px - look.x, py - look.y, pz - look.z] as const;
    const qf = q[0] * f[0] + q[1] * f[1] + q[2] * f[2];
    const qr = q[0] * r[0] + q[1] * r[1] + q[2] * r[2];
    const qu = q[0] * u[0] + q[1] * u[1] + q[2] * u[2];
    d = Math.max(d, Math.abs(qr) / (b.xLimit * tanH) - qf);
    d = Math.max(d, qu >= 0 ? qu / (b.yMax * tanV) - qf : qu / (b.yMin * tanV) - qf);
  }
  return d;
}

/** The four board corners at ground level and at the tallest terrain. */
function boardPoints(board: BoardSize): [number, number, number][] {
  const pts: [number, number, number][] = [];
  for (const y of [0, TERRAIN_TOP])
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) pts.push([(sx * board.width) / 2, y, (sz * board.depth) / 2]);
  return pts;
}

/** The player's half (plus a little past the midline) at ground level and at the tallest terrain. */
function halfPoints(board: BoardSize, side: Side): [number, number, number][] {
  const sign = side === 'A' ? -1 : 1;
  const pts: [number, number, number][] = [];
  for (const y of [0, TERRAIN_TOP])
    for (const sx of [-1, 1]) {
      pts.push([(sx * board.width) / 2, y, (sign * board.depth) / 2]);
      pts.push([(sx * board.width) / 2, y, -sign * SETUP_MIDLINE_EXTRA]);
    }
  return pts;
}

/** Where the setup camera looks: the middle of the player's half (z), shifted sideways by `pan`. */
export function setupLook(board: BoardSize, side: Side, pan = 0): { x: number; y: number; z: number } {
  return { x: pan, y: 0, z: ((side === 'A' ? -1 : 1) * board.depth) / 4 };
}

/** Distance at which the player's whole half (and the midline) fits at the default setup angle. */
export function setupFitDistance(board: BoardSize, side: Side, aspect: number, fovDeg = FOV_DEG): number {
  const shift2 = 2 * SETUP_VIEW_SHIFT; // the app moves the picture up by this much NDC
  return fitDistance(halfPoints(board, side), setupLook(board, side), setupCentre(side), DEFAULT_PITCH, aspect, fovDeg, {
    // Free width is NDC [-1, 1 - 2 * share]; the app centres the picture in it (SETUP_VIEW_SHIFT_X).
    xLimit: FIT_X * (1 - SETUP_PANEL_SHARE),
    yMin: SETUP_FIT_Y_MIN - shift2,
    yMax: SETUP_FIT_Y_MAX - shift2,
  });
}

/** Distance at which the whole board fits at a replay angle. */
export function replayFitDistance(
  board: BoardSize,
  yaw: number,
  pitch: number,
  aspect: number,
  fovDeg = FOV_DEG,
): number {
  return fitDistance(boardPoints(board), { x: 0, y: 0, z: 0 }, yaw, pitch, aspect, fovDeg, {
    xLimit: FIT_X,
    yMin: REPLAY_FIT_Y_MIN,
    yMax: REPLAY_FIT_Y_MAX,
  });
}

// ---- Pure helpers -----------------------------------------------------------------------------

/** Normalise an angle to (-PI, PI]. */
export function normaliseAngle(a: number): number {
  let r = a % TWO_PI; // (-2PI, 2PI)
  if (r <= -Math.PI) r += TWO_PI;
  else if (r > Math.PI) r -= TWO_PI;
  // Avoid returning -0.
  return r === 0 ? 0 : r;
}

function setupCentre(side: Side): number {
  return side === 'A' ? YAW_BEHIND_A : YAW_BEHIND_B;
}

/**
 * Like clampYaw but returns an unwrapped value that lies on the arc's own number line:
 * A: [-PI/2, PI/2], B: [PI/2, 3PI/2]. Used internally so smoothing never wraps across the arc.
 * Replay: returned unchanged (no clamping, no wrapping).
 */
function clampYawUnwrapped(yaw: number, mode: CameraMode): number {
  if (mode.kind === 'replay') return yaw;
  const c = setupCentre(mode.side);
  const d = normaliseAngle(yaw - c);
  return c + Math.max(-SETUP_YAW_HALF_ARC, Math.min(SETUP_YAW_HALF_ARC, d));
}

/**
 * Clamp a desired yaw for the mode, result normalised to (-PI, PI].
 * Setup A: [-PI/2, PI/2]. Setup B: [PI/2, 3PI/2] (within PI/2 of PI; B's arc crosses +-PI).
 * Replay: unclamped (returns normaliseAngle(yaw)).
 * Tie-break: a yaw exactly opposite the arc centre (A at +-PI is PI away; B at 0) is equidistant
 * from both edges; it always goes to the +PI/2 side of the arc (A: PI/2, B: 3PI/2 which normalises to -PI/2).
 */
export function clampYaw(yaw: number, mode: CameraMode): number {
  return normaliseAngle(clampYawUnwrapped(yaw, mode));
}

/** Clamp pitch (radians above horizontal) for the mode. Setup: [35deg, 65deg]. Replay: [20deg, 80deg]. */
export function clampPitch(pitch: number, mode: CameraMode): number {
  const lo = mode.kind === 'setup' ? SETUP_PITCH_MIN : REPLAY_PITCH_MIN;
  const hi = mode.kind === 'setup' ? SETUP_PITCH_MAX : REPLAY_PITCH_MAX;
  return Math.max(lo, Math.min(hi, pitch));
}

// ---- Replay presets ---------------------------------------------------------------------------

export interface ReplayView {
  readonly id: string;
  readonly label: string;
  /** Radians, layout.ts convention. */
  readonly yaw: number;
  /** Radians above horizontal. */
  readonly pitch: number;
  readonly distance: number;
}

const PRESET_BOARD = defaultBoardSize();
const presetView = (id: string, label: string, yawDeg: number, pitchDeg: number): ReplayView => ({
  id,
  label,
  yaw: yawDeg * DEG,
  pitch: pitchDeg * DEG,
  // Whole board at 16:9 (rounded up to a quarter unit). The controller refits for the real aspect.
  distance: Math.ceil(replayFitDistance(PRESET_BOARD, yawDeg * DEG, pitchDeg * DEG, PRESET_ASPECT) * 4) / 4,
});

/** Ordered by increasing yaw; swinging steps through this list with wrap-around. */
export const REPLAY_VIEWS: readonly ReplayView[] = [
  presetView('corner-b-west', 'Corner B-W', -135, 40),
  presetView('side-west', 'Side W', -90, 60),
  presetView('corner-a-west', 'Corner A-W', -45, 40),
  presetView('corner-a-east', 'Corner A-E', 45, 40),
  presetView('side-east', 'Side E', 90, 60),
  presetView('corner-b-east', 'Corner B-E', 135, 40),
];
export const DEFAULT_REPLAY_VIEW_ID = 'side-east';
const DEFAULT_REPLAY_INDEX = Math.max(
  0,
  REPLAY_VIEWS.findIndex((v) => v.id === DEFAULT_REPLAY_VIEW_ID),
);

/** Default setup distance for the preset board at 16:9. */
export const DEFAULT_DISTANCE_SETUP = Math.ceil(setupFitDistance(PRESET_BOARD, 'A', PRESET_ASPECT) * 4) / 4;
/** Farthest zoom at 16:9: a little beyond the whole-board fit of every preset. The controller scales it for other aspects and boards. */
export const MAX_DISTANCE =
  Math.ceil(Math.max(DEFAULT_DISTANCE_SETUP, ...REPLAY_VIEWS.map((v) => v.distance)) * MAX_ZOOM_SLACK);

/** Index reached by stepping +-1 from `index` in a list of `count`, wrapping around. */
export function nextReplayViewIndex(index: number, step: 1 | -1, count: number): number {
  return (((index + step) % count) + count) % count;
}

function defaultYaw(mode: CameraMode): number {
  if (mode.kind === 'replay') return REPLAY_VIEWS[DEFAULT_REPLAY_INDEX]!.yaw;
  return setupCentre(mode.side);
}


function isEditable(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el || typeof el.tagName !== 'string') return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable === true;
}

// ---- Controller -------------------------------------------------------------------------------

export function createCameraController(
  camera: THREE.PerspectiveCamera,
  dom: HTMLElement,
  target: THREE.Vector3 = new THREE.Vector3(0, 0, 0),
  boardSize: BoardSize = defaultBoardSize(),
): CameraController {
  let mode: CameraMode = { kind: 'setup', side: 'A' };
  let board = boardSize;
  let fitAspect = camera.aspect;
  let fitFov = camera.fov;
  const look = new THREE.Vector3();
  let desiredPan = 0;
  let pan = 0;

  const maxPan = (): number => board.width / 2;
  /** Distance that shows the whole current default view (half or board) for this camera and board. */
  const modeFitDistance = (m: CameraMode, view: ReplayView | null): number =>
    m.kind === 'setup'
      ? setupFitDistance(board, m.side, fitAspect, fitFov)
      : replayFitDistance(board, view!.yaw, view!.pitch, fitAspect, fitFov);
  const currentFit = (): number =>
    modeFitDistance(mode, mode.kind === 'replay' ? REPLAY_VIEWS[replayIndex]! : null);
  const maxDistance = (): number => {
    const fits = REPLAY_VIEWS.map((v) => replayFitDistance(board, v.yaw, v.pitch, fitAspect, fitFov));
    fits.push(setupFitDistance(board, 'A', fitAspect, fitFov), setupFitDistance(board, 'B', fitAspect, fitFov));
    return Math.max(MIN_DISTANCE + 1, Math.max(...fits) * MAX_ZOOM_SLACK);
  };
  const clampDistance = (d: number): number => Math.max(MIN_DISTANCE, Math.min(maxDistance(), d));
  const screenRightX = (): number => (mode.kind === 'setup' && mode.side === 'B' ? 1 : -1);

  // Unwrapped angles (see clampYawUnwrapped). Desired is clamped; current eases toward it.
  let desiredYaw = defaultYaw(mode);
  let desiredPitch = DEFAULT_PITCH;
  let replayIndex = DEFAULT_REPLAY_INDEX;
  let desiredDist = setupFitDistance(board, 'A', fitAspect, fitFov);
  let yaw = desiredYaw;
  let pitch = desiredPitch;
  let dist = desiredDist;
  let appliedFit = desiredDist;

  /** Re-derive the fitted default distance when the aspect, fov or board size changed; keeps the user's zoom ratio. */
  const refit = (): void => {
    const next = currentFit();
    if (appliedFit > 0 && next > 0) {
      const ratio = next / appliedFit;
      desiredDist *= ratio;
      dist *= ratio;
    }
    appliedFit = next;
  };

  const keys = new Set<string>();
  let dragging: { id: number; kind: 'yaw' | 'pitch' | 'pan'; x: number; y: number; acc: number } | null = null;

  const clampDesired = (): void => {
    desiredYaw = clampYawUnwrapped(desiredYaw, mode);
    desiredPitch = clampPitch(desiredPitch, mode);
    desiredDist = clampDistance(desiredDist);
    desiredPan = mode.kind === 'setup' ? Math.max(-maxPan(), Math.min(maxPan(), desiredPan)) : 0;
  };

  const applyDefaults = (): void => {
    desiredYaw = defaultYaw(mode);
    desiredPan = 0;
    if (mode.kind === 'replay') {
      replayIndex = DEFAULT_REPLAY_INDEX;
      const v = REPLAY_VIEWS[replayIndex]!;
      desiredPitch = v.pitch;
    } else {
      desiredPitch = DEFAULT_PITCH;
    }
    desiredDist = currentFit();
    appliedFit = desiredDist;
  };

  /** Replay: target a preset; current yaw is re-based so smoothing takes the shortest angular path. */
  const goToReplayView = (index: number): void => {
    if (mode.kind !== 'replay') return;
    replayIndex = ((Math.trunc(index) % REPLAY_VIEWS.length) + REPLAY_VIEWS.length) % REPLAY_VIEWS.length;
    const v = REPLAY_VIEWS[replayIndex]!;
    desiredYaw = v.yaw;
    desiredPitch = v.pitch;
    desiredDist = currentFit();
    appliedFit = desiredDist;
    yaw = desiredYaw + normaliseAngle(yaw - desiredYaw);
  };

  // --- pointer ---
  const onContextMenu = (e: Event): void => e.preventDefault();
  const onPointerDown = (e: PointerEvent): void => {
    if (dragging) return;
    if (e.button !== 0 && e.button !== 1 && e.button !== 2) return;
    // Middle button or alt + left drag pans the setup view; right or shift + left tilts; left orbits.
    const kind = e.button === 1 || (e.button === 0 && e.altKey) ? 'pan' : e.button === 2 || (e.button === 0 && e.shiftKey) ? 'pitch' : 'yaw';
    dragging = { id: e.pointerId, kind, x: e.clientX, y: e.clientY, acc: 0 };
    try {
      dom.setPointerCapture(e.pointerId);
    } catch {
      /* pointer may already be gone */
    }
    e.preventDefault();
  };
  const onPointerMove = (e: PointerEvent): void => {
    if (!dragging || e.pointerId !== dragging.id) return;
    const dx = e.clientX - dragging.x;
    const dy = e.clientY - dragging.y;
    dragging.x = e.clientX;
    dragging.y = e.clientY;
    if (dragging.kind === 'pan') {
      if (mode.kind === 'setup') {
        const worldPerPx = (2 * dist * Math.tan((camera.fov * DEG) / 2) * camera.aspect) / Math.max(1, dom.clientWidth);
        desiredPan -= dx * worldPerPx * screenRightX(); // the board follows the pointer
      }
    } else if (dragging.kind === 'yaw') {
      if (mode.kind === 'replay') {
        dragging.acc += dx;
        if (Math.abs(dragging.acc) >= REPLAY_DRAG_SWING_PX) {
          controller.swingReplayView(dragging.acc > 0 ? 1 : -1);
          dragging.acc = 0; // reset the origin so a long drag can swing several presets
        }
      } else desiredYaw += dx * DRAG_YAW_PER_PX;
    } else desiredPitch += dy * DRAG_PITCH_PER_PX;
    clampDesired();
  };
  const endDrag = (e: PointerEvent): void => {
    if (!dragging || e.pointerId !== dragging.id) return;
    try {
      dom.releasePointerCapture(e.pointerId);
    } catch {
      /* already released */
    }
    dragging = null;
  };
  const onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    const px = e.deltaMode === 1 ? e.deltaY * WHEEL_LINE_PX : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
    desiredDist = clampDistance(desiredDist * Math.exp(px * WHEEL_ZOOM_PER_PX));
  };

  // --- keyboard ---
  const onKeyDown = (e: KeyboardEvent): void => {
    if (isEditable(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === 'home') {
      controller.resetView();
      e.preventDefault();
      return;
    }
    if (mode.kind === 'replay') {
      if (k === 'q' || k === 'e') {
        if (!e.repeat) controller.swingReplayView(k === 'e' ? 1 : -1);
        e.preventDefault();
        return;
      }
      if (/^[1-9]$/.test(k)) {
        const i = Number(k) - 1;
        if (i < REPLAY_VIEWS.length) controller.setReplayView(i);
        e.preventDefault();
        return;
      }
    }
    if (mode.kind === 'setup' && ['a', 'd', 'arrowleft', 'arrowright'].includes(k)) {
      keys.add(k === 'arrowleft' ? 'a' : k === 'arrowright' ? 'd' : k);
      e.preventDefault();
      return;
    }
    if (['q', 'e', 'r', 'f', '+', '=', '-', '_'].includes(k)) {
      keys.add(k === '=' ? '+' : k === '_' ? '-' : k);
      e.preventDefault();
    }
  };
  const onKeyUp = (e: KeyboardEvent): void => {
    const k = e.key.toLowerCase();
    keys.delete(k === 'arrowleft' ? 'a' : k === 'arrowright' ? 'd' : k === '=' ? '+' : k === '_' ? '-' : k);
    // Shift released while holding '+' reports '=' on keyup; clear both forms.
    if (k === '=' || k === '+') keys.delete('+');
    if (k === '-' || k === '_') keys.delete('-');
  };
  const onBlur = (): void => keys.clear();

  dom.addEventListener('contextmenu', onContextMenu);
  dom.addEventListener('pointerdown', onPointerDown);
  dom.addEventListener('pointermove', onPointerMove);
  dom.addEventListener('pointerup', endDrag);
  dom.addEventListener('pointercancel', endDrag);
  dom.addEventListener('wheel', onWheel, { passive: false });
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);

  const writeCamera = (): void => {
    if (mode.kind === 'setup') {
      const l = setupLook(board, mode.side, pan);
      look.set(target.x + l.x, target.y + l.y, target.z + l.z);
    } else look.copy(target);
    const cp = Math.cos(pitch);
    camera.position.set(
      look.x + dist * cp * Math.sin(yaw),
      look.y + dist * Math.sin(pitch),
      look.z - dist * cp * Math.cos(yaw),
    );
    camera.lookAt(look);
  };

  const controller: CameraController = {
    setMode(next: CameraMode): void {
      mode = next;
      applyDefaults();
      pan = 0;
      if (mode.kind === 'setup') {
        // Snap into the arc so the transition never sweeps through the enemy end.
        yaw = clampYawUnwrapped(yaw, mode);
      } else {
        // Shortest path to the neutral view.
        yaw = desiredYaw + normaliseAngle(yaw - desiredYaw);
      }
      pitch = clampPitch(pitch, mode);
      writeCamera();
    },
    setBoardSize(width: number, depth: number): void {
      board = { width, depth };
      refit();
      clampDesired();
    },
    getPan(): number {
      return pan;
    },
    getMaxPan(): number {
      return maxPan();
    },
    getMode(): CameraMode {
      return mode;
    },
    getYaw(): number {
      return normaliseAngle(yaw);
    },
    resetView(): void {
      applyDefaults();
      if (mode.kind === 'replay') yaw = desiredYaw + normaliseAngle(yaw - desiredYaw);
    },
    swingReplayView(step: 1 | -1): void {
      if (mode.kind !== 'replay') return;
      goToReplayView(nextReplayViewIndex(replayIndex, step, REPLAY_VIEWS.length));
    },
    setReplayView(index: number): void {
      goToReplayView(index);
    },
    getReplayViewIndex(): number {
      return replayIndex;
    },
    update(dtSeconds: number): void {
      const dt = Math.max(0, Math.min(MAX_DT, dtSeconds));
      if (camera.aspect !== fitAspect || camera.fov !== fitFov) {
        fitAspect = camera.aspect;
        fitFov = camera.fov;
        refit();
      }
      const dir = (pos: string, neg: string): number => (keys.has(pos) ? 1 : 0) - (keys.has(neg) ? 1 : 0);
      // Replay yaw only changes through presets (Q/E are single-press swings there).
      if (mode.kind === 'setup') desiredYaw += dir('e', 'q') * KEY_YAW_SPEED * dt;
      if (mode.kind === 'setup') {
        const viewWidth = 2 * dist * Math.tan((camera.fov * DEG) / 2) * camera.aspect;
        desiredPan += dir('d', 'a') * screenRightX() * KEY_PAN_SPEED * viewWidth * dt;
      }
      desiredPitch += dir('r', 'f') * KEY_PITCH_SPEED * dt;
      desiredDist *= Math.exp(-dir('+', '-') * KEY_ZOOM_SPEED * dt);
      clampDesired();

      const k = 1 - Math.exp(-SMOOTHING_RATE * dt);
      const ky = mode.kind === 'replay' ? 1 - Math.exp(-REPLAY_YAW_SMOOTHING_RATE * dt) : k;
      yaw += (desiredYaw - yaw) * ky;
      pitch += (desiredPitch - pitch) * k;
      dist += (desiredDist - dist) * k;
      pan += (desiredPan - pan) * k;

      writeCamera();
    },
    dispose(): void {
      dom.removeEventListener('contextmenu', onContextMenu);
      dom.removeEventListener('pointerdown', onPointerDown);
      dom.removeEventListener('pointermove', onPointerMove);
      dom.removeEventListener('pointerup', endDrag);
      dom.removeEventListener('pointercancel', endDrag);
      dom.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      keys.clear();
      dragging = null;
    },
  };

  clampDesired();
  writeCamera();
  return controller;
}
