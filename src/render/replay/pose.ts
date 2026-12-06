// Small pure helpers shared by the replay modules (no Three.js).
import type { HeightMap } from '../../sim/types';
import { blockTopY } from '../layout';
import type { ReplayUnitState } from './types';

/** World y of the ground under a replay unit: block heights of its step, blended by stepT. */
export function unitGroundY(map: HeightMap, u: ReplayUnitState): number {
  const a = blockTopY(map, u.fromX, u.fromY);
  if (u.stepT <= 0 || (u.fromX === u.toX && u.fromY === u.toY)) return a;
  const b = blockTopY(map, u.toX, u.toY);
  return a + (b - a) * Math.min(1, u.stepT);
}
