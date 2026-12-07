// Visual v2 unit models: the shared interface (see docs/10-visual-v2-handover.md, V2).
// Render only. Models are authored with forward = +x, origin at the block centre on the ground.
import type * as THREE from 'three';
import type { Side } from '../../sim/types';

/** Per-frame state a model animates from (mapped from UnitPose by units.ts). */
export interface ModelState {
  /** Stepping: wheels, treads and walk cycles run; Boomer unplants. */
  readonly moving: boolean;
  /** 0..1 fire recoil (1 = just fired): barrel/pod kick and the muzzle flash. */
  readonly recoil: number;
  /** 0..1 white hit flash (1 = just hit). */
  readonly flash: number;
  /** 0..1 shield pool; Shelly shows her dome while > 0. */
  readonly shieldFrac: number;
}

export interface UnitModel {
  /** Origin at the block centre on the ground, forward +x, unscaled (units.ts scales and rotates it). */
  readonly object: THREE.Group;
  /** Model-space size used to scale to unitScale(kind): scale = unitScale(kind) / footprint. */
  readonly footprint: number;
  /** dt and t in seconds (t = wall clock plus a per-unit phase). */
  update(dt: number, t: number, s: ModelState): void;
  /** Per-instance materials only; shared geometry stays cached. */
  dispose(): void;
}

export interface ModelOptions {
  /** Team paint for the current theme (ThemeDef.teamPaint[side]); default the canonical team colour. */
  readonly teamHex?: number;
  /** Self-light on the paint (ThemeDef.unitEmissive); default 0. */
  readonly emissive?: number;
}

export type ModelBuilder = (side: Side, wrecked: boolean, opts?: ModelOptions) => UnitModel;

/**
 * Model yaw for a heading in the layout.ts convention (heading h faces (-sin h, 0, cos h)).
 * A model authored facing +x gets object.rotation.y = modelYaw(h).
 */
export function modelYaw(headingYaw: number): number {
  return -(headingYaw + Math.PI / 2);
}
