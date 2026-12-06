// Line of sight, sight range and shared team vision. Used for targeting only; nothing here is
// drawn (the replay has no fog of war). Pure integer maths, deterministic.
//
// All unit positions are block origins (x, y) of a 2x2 footprint. A unit stands at
// blockHeight(map, x, y).
//
// LINE OF SIGHT between block origins a and b (hasLineOfSight):
//   1. If a equals b, or the two footprints touch or overlap (|ax - bx| <= 2 and |ay - by| <= 2),
//      the answer is true.
//   2. Order the endpoints canonically so the result is symmetric: p is the one with the lower y,
//      or the lower x when y is equal; q is the other.
//   3. limit = max(blockHeight(a), blockHeight(b)) + tuning.losBlockSteps.
//   4. Walk the segment between the block centres in millitiles: P = ((px + 1) * SUB, (py + 1) * SUB),
//      Q likewise. n = 2 * max(|qx - px|, |qy - py|) (tile units). For i = 1 .. n - 1 the sample
//      point is S = P + divFloor((Q - P) * i, n) per axis, and its tile is
//      (divFloor(Sx, SUB), divFloor(Sy, SUB)).
//   5. Skip sample tiles inside either footprint. If any other sample tile has
//      heightAt(tile) >= limit, the line is blocked (false). Otherwise true.
//   Units never block line of sight. Note the limit uses the
//   HIGHER of the two units, so a unit on a hill and a unit below it see each other over
//   anything lower than hill + losBlockSteps.
//
// SIGHT: a viewer sees a target if
//   distSq(viewer, target) <= s * s, with s = viewer.stats.sight + tuning.sightPerStep * blockHeight(viewer)
//   and hasLineOfSight(viewer, target).
//
// TEAM VISION (computeVisibility): out[i] = 1 if units[i] is alive and at least one living unit
//   of the other side sees it, else 0. Dead units neither see nor are seen.
//
// EFFECTIVE RANGE (effectiveRange): range + min(tuning.highGroundRangeMax,
//   tuning.highGroundRangePerStep * max(0, shooterHeight - targetHeight)). No uphill penalty.
import type { CombatTuning, HeightMap, UnitState } from './types';

export function hasLineOfSight(map: HeightMap, tuning: CombatTuning, ax: number, ay: number, bx: number, by: number): boolean {
  void map; void tuning; void ax; void ay; void bx; void by;
  throw new Error('not implemented');
}

/** Sight radius in tiles of a viewer with base sight `sight` whose block origin is (x, y). */
export function sightRadius(map: HeightMap, tuning: CombatTuning, sight: number, x: number, y: number): number {
  void map; void tuning; void sight; void x; void y;
  throw new Error('not implemented');
}

/** True if `viewer` sees `target` (both must be alive; uses their x, y and viewer.stats.sight). */
export function canSee(map: HeightMap, tuning: CombatTuning, viewer: UnitState, target: UnitState): boolean {
  void map; void tuning; void viewer; void target;
  throw new Error('not implemented');
}

/** Team vision, see above. out.length >= units.length; entries beyond units.length are untouched. */
export function computeVisibility(map: HeightMap, tuning: CombatTuning, units: readonly UnitState[], out: Uint8Array): void {
  void map; void tuning; void units; void out;
  throw new Error('not implemented');
}

/** Range in tiles of a weapon with base `range` fired from height shooterHeight at targetHeight. */
export function effectiveRange(tuning: CombatTuning, range: number, shooterHeight: number, targetHeight: number): number {
  void tuning; void range; void shooterHeight; void targetHeight;
  throw new Error('not implemented');
}

/**
 * True if a shooter whose block origin is (sx, sy) has a target at (tx, ty) within `range`
 * tiles after the high-ground bonus: distSq <= effectiveRange squared.
 */
export function inRange(map: HeightMap, tuning: CombatTuning, range: number, sx: number, sy: number, tx: number, ty: number): boolean {
  void map; void tuning; void range; void sx; void sy; void tx; void ty;
  throw new Error('not implemented');
}
