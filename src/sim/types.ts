// Shared simulation types. Pure TypeScript: no DOM, no Three.js.
// Determinism: whole numbers only in sim state (see docs/06-tech-architecture.md).

/** Player side. A owns rows y < height/2 (0..11 on the 36 x 24 board), B owns the rest (12..23). */
export type Side = 'A' | 'B';

/**
 * Grid facing. 0 = +y (toward side B), 1 = +x, 2 = -y (toward side A), 3 = -x.
 * Units on side A face 0 at battle start, units on side B face 2.
 */
export type Facing = 0 | 1 | 2 | 3;

/** Unit type keys for the MVP roster (docs/02-gameplay.md). */
export type UnitKind =
  | 'zippy'
  | 'pip'
  | 'patch'
  | 'shelly'
  | 'bruno'
  | 'sparky'
  | 'boomer'
  | 'stompy';

export const UNIT_KINDS: readonly UnitKind[] = [
  'zippy',
  'pip',
  'patch',
  'shelly',
  'bruno',
  'sparky',
  'boomer',
  'stompy',
];

/**
 * Terrain heights, 0..+5 steps (no pits). Index is y * width + x.
 * x runs 0..width-1 (columns), y runs 0..height-1 (rows, side A first).
 */
export interface HeightMap {
  readonly width: number;
  readonly height: number;
  readonly heights: Int8Array;
}

export function tileIndex(map: HeightMap, x: number, y: number): number {
  return y * map.width + x;
}

export function heightAt(map: HeightMap, x: number, y: number): number {
  return map.heights[y * map.width + x]!;
}

/** Which side owns row y. */
export function sideOfRow(map: HeightMap, y: number): Side {
  return y < map.height / 2 ? 'A' : 'B';
}
