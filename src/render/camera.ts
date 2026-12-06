// Orbit camera controller for laptops (mouse/trackpad + keyboard). Render only: floats are fine.
// Yaw convention is defined in layout.ts:
//   position.x = target.x + dist * cos(pitch) * sin(yaw)
//   position.y = target.y + dist * sin(pitch)
//   position.z = target.z - dist * cos(pitch) * cos(yaw)
import * as THREE from 'three';
import type { Side } from '../sim/types';
import { YAW_BEHIND_A, YAW_BEHIND_B } from './layout';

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
  /** Call once per frame. Applies held keys, smoothing, and writes camera.position / lookAt. */
  update(dtSeconds: number): void;
  dispose(): void;
}

// ---- Tuning constants -------------------------------------------------------------------------
const DEG = Math.PI / 180;
export const DEFAULT_PITCH = 50 * DEG;
/** Default zoom for setup mode. Replay zoom comes from the REPLAY_VIEWS presets. */
export const DEFAULT_DISTANCE_SETUP = 22;
export const MIN_DISTANCE = 10;
export const MAX_DISTANCE = 44;
export const SETUP_PITCH_MIN = 35 * DEG;
export const SETUP_PITCH_MAX = 65 * DEG;
export const REPLAY_PITCH_MIN = 20 * DEG;
export const REPLAY_PITCH_MAX = 80 * DEG;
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

/** Ordered by increasing yaw; swinging steps through this list with wrap-around. */
export const REPLAY_VIEWS: readonly ReplayView[] = [
  { id: 'corner-b-west', label: 'Corner B-W', yaw: -135 * DEG, pitch: 40 * DEG, distance: 35 },
  { id: 'side-west', label: 'Side W', yaw: -90 * DEG, pitch: 60 * DEG, distance: 32 },
  { id: 'corner-a-west', label: 'Corner A-W', yaw: -45 * DEG, pitch: 40 * DEG, distance: 35 },
  { id: 'corner-a-east', label: 'Corner A-E', yaw: 45 * DEG, pitch: 40 * DEG, distance: 35 },
  { id: 'side-east', label: 'Side E', yaw: 90 * DEG, pitch: 60 * DEG, distance: 32 },
  { id: 'corner-b-east', label: 'Corner B-E', yaw: 135 * DEG, pitch: 40 * DEG, distance: 35 },
];
export const DEFAULT_REPLAY_VIEW_ID = 'side-east';
const DEFAULT_REPLAY_INDEX = Math.max(
  0,
  REPLAY_VIEWS.findIndex((v) => v.id === DEFAULT_REPLAY_VIEW_ID),
);

/** Index reached by stepping +-1 from `index` in a list of `count`, wrapping around. */
export function nextReplayViewIndex(index: number, step: 1 | -1, count: number): number {
  return (((index + step) % count) + count) % count;
}

function defaultYaw(mode: CameraMode): number {
  if (mode.kind === 'replay') return REPLAY_VIEWS[DEFAULT_REPLAY_INDEX]!.yaw;
  return setupCentre(mode.side);
}

function clampDistance(d: number): number {
  return Math.max(MIN_DISTANCE, Math.min(MAX_DISTANCE, d));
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
): CameraController {
  let mode: CameraMode = { kind: 'setup', side: 'A' };

  // Unwrapped angles (see clampYawUnwrapped). Desired is clamped; current eases toward it.
  let desiredYaw = defaultYaw(mode);
  let desiredPitch = DEFAULT_PITCH;
  let replayIndex = DEFAULT_REPLAY_INDEX;
  let desiredDist = DEFAULT_DISTANCE_SETUP;
  let yaw = desiredYaw;
  let pitch = desiredPitch;
  let dist = desiredDist;

  const keys = new Set<string>();
  let dragging: { id: number; kind: 'yaw' | 'pitch'; x: number; y: number; acc: number } | null = null;

  const clampDesired = (): void => {
    desiredYaw = clampYawUnwrapped(desiredYaw, mode);
    desiredPitch = clampPitch(desiredPitch, mode);
    desiredDist = clampDistance(desiredDist);
  };

  const applyDefaults = (): void => {
    desiredYaw = defaultYaw(mode);
    if (mode.kind === 'replay') {
      replayIndex = DEFAULT_REPLAY_INDEX;
      const v = REPLAY_VIEWS[replayIndex]!;
      desiredPitch = v.pitch;
      desiredDist = v.distance;
    } else {
      desiredPitch = DEFAULT_PITCH;
      desiredDist = DEFAULT_DISTANCE_SETUP;
    }
  };

  /** Replay: target a preset; current yaw is re-based so smoothing takes the shortest angular path. */
  const goToReplayView = (index: number): void => {
    if (mode.kind !== 'replay') return;
    replayIndex = ((Math.trunc(index) % REPLAY_VIEWS.length) + REPLAY_VIEWS.length) % REPLAY_VIEWS.length;
    const v = REPLAY_VIEWS[replayIndex]!;
    desiredYaw = v.yaw;
    desiredPitch = v.pitch;
    desiredDist = v.distance;
    yaw = desiredYaw + normaliseAngle(yaw - desiredYaw);
  };

  // --- pointer ---
  const onContextMenu = (e: Event): void => e.preventDefault();
  const onPointerDown = (e: PointerEvent): void => {
    if (dragging) return;
    const isPitch = e.button === 2 || (e.button === 0 && e.shiftKey);
    if (e.button !== 0 && e.button !== 2) return;
    dragging = { id: e.pointerId, kind: isPitch ? 'pitch' : 'yaw', x: e.clientX, y: e.clientY, acc: 0 };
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
    if (dragging.kind === 'yaw') {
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
    if (['q', 'e', 'r', 'f', '+', '=', '-', '_'].includes(k)) {
      keys.add(k === '=' ? '+' : k === '_' ? '-' : k);
      e.preventDefault();
    }
  };
  const onKeyUp = (e: KeyboardEvent): void => {
    const k = e.key.toLowerCase();
    keys.delete(k === '=' ? '+' : k === '_' ? '-' : k);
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
    const cp = Math.cos(pitch);
    camera.position.set(
      target.x + dist * cp * Math.sin(yaw),
      target.y + dist * Math.sin(pitch),
      target.z - dist * cp * Math.cos(yaw),
    );
    camera.lookAt(target);
  };

  const controller: CameraController = {
    setMode(next: CameraMode): void {
      mode = next;
      applyDefaults();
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
      const dir = (pos: string, neg: string): number => (keys.has(pos) ? 1 : 0) - (keys.has(neg) ? 1 : 0);
      // Replay yaw only changes through presets (Q/E are single-press swings there).
      if (mode.kind === 'setup') desiredYaw += dir('e', 'q') * KEY_YAW_SPEED * dt;
      desiredPitch += dir('r', 'f') * KEY_PITCH_SPEED * dt;
      desiredDist *= Math.exp(-dir('+', '-') * KEY_ZOOM_SPEED * dt);
      clampDesired();

      const k = 1 - Math.exp(-SMOOTHING_RATE * dt);
      const ky = mode.kind === 'replay' ? 1 - Math.exp(-REPLAY_YAW_SMOOTHING_RATE * dt) : k;
      yaw += (desiredYaw - yaw) * ky;
      pitch += (desiredPitch - pitch) * k;
      dist += (desiredDist - dist) * k;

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
