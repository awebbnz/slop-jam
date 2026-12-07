// Replay playback clock (render side, floats fine). Pure: no DOM, no Three.js.
import { TICKS_PER_SECOND } from '../../sim/fixed';

/** Seconds of effects (death puffs, damage numbers) still played after the last tick. */
export const END_TAIL_SECONDS = 1.5;
/** Largest wall-clock step accepted per frame (a background tab must not jump the battle). */
export const MAX_FRAME_SECONDS = 0.1;

/** Playback speed multipliers; toggleSpeed cycles 1 -> 2 -> 4 -> 1. */
export type ReplaySpeed = 1 | 2 | 4;

export interface ReplayClock {
  /** Playback time in ticks. Runs to endTick + the tail, then stops. */
  readonly t: number;
  readonly playing: boolean;
  readonly speed: ReplaySpeed;
  /** True once t has reached endTick (the result is decided). */
  readonly ended: boolean;
  /** Advance by a wall-clock step in seconds (clamped to MAX_FRAME_SECONDS). */
  advance(dtSeconds: number): void;
  togglePlay(): void;
  toggleSpeed(): void;
  /** t = 0 and playing. */
  restart(): void;
  /** Jump to the end (the result) and stop. */
  skip(): void;
  /** Jump to a tick (clamped); keeps play state. */
  seek(tick: number): void;
}

export function createReplayClock(endTick: number): ReplayClock {
  const limit = endTick + END_TAIL_SECONDS * TICKS_PER_SECOND;
  let t = 0;
  let playing = true;
  let speed: ReplaySpeed = 1;
  const clamp = (v: number): number => Math.min(limit, Math.max(0, v));
  return {
    get t() {
      return t;
    },
    get playing() {
      return playing;
    },
    get speed() {
      return speed;
    },
    get ended() {
      return t >= endTick;
    },
    advance(dt) {
      if (!playing) return;
      t = clamp(t + Math.min(MAX_FRAME_SECONDS, Math.max(0, dt)) * TICKS_PER_SECOND * speed);
      if (t >= limit) playing = false;
    },
    togglePlay() {
      if (!playing && t >= limit) t = 0; // play after the end watches again
      playing = !playing;
    },
    toggleSpeed() {
      speed = speed === 1 ? 2 : speed === 2 ? 4 : 1;
    },
    restart() {
      t = 0;
      playing = true;
    },
    skip() {
      t = limit;
      playing = false;
    },
    seek(tick) {
      t = clamp(tick);
    },
  };
}
