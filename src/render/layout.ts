// Shared world-space layout for all render modules. Floats are fine here (render only).
import type { HeightMap } from '../sim/types';
import { heightAt } from '../sim/types';

/** World units per tile (x and z). */
export const TILE_SIZE = 0.5;
/** World units per height step (y). */
export const STEP_HEIGHT = 0.2;
/** World y of the bottom of every tile column. */
export const BOARD_FLOOR_Y = -0.8;

/**
 * Grid to world: tile (x, y) centre sits at world (x, z).
 * The board is centred on the origin. Grid y maps to world +z, so side A (y < 8) is at negative z.
 */
export function tileCenterX(map: HeightMap, x: number): number {
  return (x - (map.width - 1) / 2) * TILE_SIZE;
}
export function tileCenterZ(map: HeightMap, y: number): number {
  return (y - (map.height - 1) / 2) * TILE_SIZE;
}
/** World y of the top surface of tile (x, y). */
export function tileTopY(map: HeightMap, x: number, y: number): number {
  return heightAt(map, x, y) * STEP_HEIGHT;
}

/**
 * Camera yaw convention (radians), shared by camera.ts and units.ts:
 *   camera.position.x = target.x + dist * cos(pitch) * sin(yaw)
 *   camera.position.z = target.z - dist * cos(pitch) * cos(yaw)
 * so the camera looks along direction (-sin(yaw), 0, cos(yaw)).
 * yaw = 0 is behind side A (negative z) looking toward +z; yaw = PI is behind side B.
 * Setup arc for A: [-PI/2, +PI/2]. Setup arc for B: [PI/2, 3PI/2]. Replay neutral view: yaw = PI/2.
 *
 * A unit heading uses the same convention: heading yaw h means the unit faces (-sin(h), 0, cos(h)).
 * Sprite frame choice uses rel = normalise(h - cameraYaw):
 *   rel ~ 0 -> unit faces away from camera (back frame); rel ~ PI -> faces camera (front frame);
 *   otherwise side frame, mirrored by the sign of rel.
 */
export const YAW_BEHIND_A = 0;
export const YAW_BEHIND_B = Math.PI;
export const YAW_REPLAY_NEUTRAL = Math.PI / 2;

/** Facing (0..3) to world heading angle in the same convention as camera yaw (0 = looking toward +z). */
export function facingToYaw(facing: 0 | 1 | 2 | 3): number {
  // 0 = +y grid = +z world; 1 = +x; 2 = -z; 3 = -x.
  return [0, -Math.PI / 2, Math.PI, Math.PI / 2][facing]!;
}

/**
 * Replay positions use "tile-centre coordinates" (floats): tile x's centre is x, so a 2x2 block
 * with origin (x, y) has its centre at (x + 0.5, y + 0.5), and a sim millitile coordinate m maps
 * to m / 1000 - 0.5. tileCenterX/Z accept these floats directly.
 */
export function milliToTile(milli: number): number {
  return milli / 1000 - 0.5;
}

/** World y of the ground a 2x2 block with origin (x, y) stands on: its highest tile. */
export function blockTopY(map: HeightMap, x: number, y: number): number {
  let h = 0;
  for (let dy = 0; dy < 2; dy++)
    for (let dx = 0; dx < 2; dx++) {
      const tx = Math.min(map.width - 1, Math.max(0, x + dx));
      const ty = Math.min(map.height - 1, Math.max(0, y + dy));
      h = Math.max(h, heightAt(map, tx, ty));
    }
  return h * STEP_HEIGHT;
}

/** World y of the ground at a fractional tile-centre position (nearest tile, clamped to the board). */
export function groundYAt(map: HeightMap, cx: number, cy: number): number {
  const tx = Math.min(map.width - 1, Math.max(0, Math.round(cx)));
  const ty = Math.min(map.height - 1, Math.max(0, Math.round(cy)));
  return heightAt(map, tx, ty) * STEP_HEIGHT;
}
