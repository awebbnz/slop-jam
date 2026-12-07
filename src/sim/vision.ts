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
//   tuning.highGroundRangePerStep * max(0, shooterHeight - targetHeight)), plus highRange (the
//   Spotter upgrade, stats.highRange) when shooterHeight > targetHeight. No uphill penalty.
import { SUB, absInt, distSq, divFloor } from './fixed';
import { blockHeight, heightAt } from './types';
import type { CombatTuning, HeightMap, UnitState } from './types';

export function hasLineOfSight(map: HeightMap, tuning: CombatTuning, ax: number, ay: number, bx: number, by: number): boolean {
  const adx = absInt(ax - bx);
  const ady = absInt(ay - by);
  if (adx <= 2 && ady <= 2) return true;
  let px = ax;
  let py = ay;
  let qx = bx;
  let qy = by;
  if (by < ay || (by === ay && bx < ax)) {
    px = bx;
    py = by;
    qx = ax;
    qy = ay;
  }
  const ha = blockHeight(map, ax, ay);
  const hb = blockHeight(map, bx, by);
  const limit = (ha > hb ? ha : hb) + tuning.losBlockSteps;
  const pxm = (px + 1) * SUB;
  const pym = (py + 1) * SUB;
  const dxm = (qx + 1) * SUB - pxm;
  const dym = (qy + 1) * SUB - pym;
  const n = 2 * (adx > ady ? adx : ady);
  for (let i = 1; i < n; i++) {
    const tx = divFloor(pxm + divFloor(dxm * i, n), SUB);
    const ty = divFloor(pym + divFloor(dym * i, n), SUB);
    if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) continue;
    if (tx >= ax && tx <= ax + 1 && ty >= ay && ty <= ay + 1) continue;
    if (tx >= bx && tx <= bx + 1 && ty >= by && ty <= by + 1) continue;
    if (heightAt(map, tx, ty) >= limit) return false;
  }
  return true;
}

/** Sight radius in tiles of a viewer with base sight `sight` whose block origin is (x, y). */
export function sightRadius(map: HeightMap, tuning: CombatTuning, sight: number, x: number, y: number): number {
  return sight + tuning.sightPerStep * blockHeight(map, x, y);
}

/** True if `viewer` sees `target` (both must be alive; uses their x, y and viewer.stats.sight). */
export function canSee(map: HeightMap, tuning: CombatTuning, viewer: UnitState, target: UnitState): boolean {
  const s = sightRadius(map, tuning, viewer.stats.sight, viewer.x, viewer.y);
  if (distSq(viewer.x, viewer.y, target.x, target.y) > s * s) return false;
  return hasLineOfSight(map, tuning, viewer.x, viewer.y, target.x, target.y);
}

/** Team vision, see above. out.length >= units.length; entries beyond units.length are untouched. */
export function computeVisibility(map: HeightMap, tuning: CombatTuning, units: readonly UnitState[], out: Uint8Array): void {
  for (let i = 0; i < units.length; i++) {
    const t = units[i]!;
    let seen = 0;
    if (t.alive) {
      for (let j = 0; j < units.length; j++) {
        const v = units[j]!;
        if (!v.alive || v.side === t.side) continue;
        if (canSee(map, tuning, v, t)) {
          seen = 1;
          break;
        }
      }
    }
    out[i] = seen;
  }
}

/** Range in tiles of a weapon with base `range` fired from height shooterHeight at targetHeight. */
export function effectiveRange(tuning: CombatTuning, range: number, shooterHeight: number, targetHeight: number, highRange = 0): number {
  const diff = shooterHeight - targetHeight;
  const bonus = Math.min(tuning.highGroundRangeMax, tuning.highGroundRangePerStep * (diff > 0 ? diff : 0));
  return range + bonus + (diff > 0 ? highRange : 0);
}

/**
 * True if a shooter whose block origin is (sx, sy) has a target at (tx, ty) within `range`
 * tiles after the high-ground bonus: distSq <= effectiveRange squared. highRange as in
 * effectiveRange (0 for anything but a primary weapon).
 */
export function inRange(map: HeightMap, tuning: CombatTuning, range: number, sx: number, sy: number, tx: number, ty: number, highRange = 0): boolean {
  const r = effectiveRange(tuning, range, blockHeight(map, sx, sy), blockHeight(map, tx, ty), highRange);
  return distSq(sx, sy, tx, ty) <= r * r;
}
