// Whole-number conventions and helpers for the simulation.
//
// RULES (docs/05-networking.md, Deterministic simulation). Everything in src/sim follows these:
//  - Every value in sim state is a safe integer. No floats, no NaN, no undefined.
//  - Time is in ticks (TICKS_PER_SECOND per second). state.tick counts completed ticks.
//  - Tile coordinates are whole tiles. Sub-tile lengths are in millitiles (SUB per tile).
//  - Speeds are millitiles per tick. 1 tile/s = SUB / TICKS_PER_SECOND = 50 millitiles/tick.
//  - Percentages and multipliers are basis points (BP = 100%).
//  - Division always rounds toward negative infinity, through divFloor / mulBp.
//  - Distances: compare squared tile distances (distSq) where possible; use isqrt when a length
//    is needed. Never Math.sqrt, never trig, never Math.random.
//  - Iterate units and projectiles in ascending id order. Never iterate a Map/Set/object whose
//    insertion order depends on anything but ids.

export const TICKS_PER_SECOND = 20;
/** Millitiles per tile. */
export const SUB = 1000;
/** Basis points for 100%. */
export const BP = 10000;
/** Cost of an orthogonal one-tile step on level ground, in millitiles. */
export const STEP_ORTHO = 1000;
/** Cost of a diagonal one-tile step on level ground, in millitiles (floor(1000 * sqrt 2)). */
export const STEP_DIAG = 1414;

/** floor(a / b) for integers, b > 0. Correct for negative a (unlike `| 0` and Math.trunc). */
export function divFloor(a: number, b: number): number {
  return Math.floor(a / b);
}

/** floor(value * bp / BP). value * bp must stay below 2^53 (always true for sim ranges). */
export function mulBp(value: number, bp: number): number {
  return Math.floor((value * bp) / BP);
}

export function clampInt(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function absInt(v: number): number {
  return v < 0 ? -v : v;
}

/** Squared Euclidean distance between two integer points. */
export function distSq(ax: number, ay: number, bx: number, by: number): number {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy;
}

/** Chebyshev (king-move) distance between two integer points. */
export function chebyshev(ax: number, ay: number, bx: number, by: number): number {
  const dx = absInt(ax - bx);
  const dy = absInt(ay - by);
  return dx > dy ? dx : dy;
}

/**
 * Integer square root: the largest integer r with r * r <= n. n is an integer in 0 .. 2^52.
 * Pure integer Newton iteration; must not call Math.sqrt.
 */
export function isqrt(n: number): number {
  if (n < 0) throw new Error(`isqrt: negative input ${n}`);
  if (n < 2) return n;
  // Start above the root: 2^ceil(bits / 2).
  let bits = 0;
  for (let v = n; v > 0; v = Math.floor(v / 2)) bits++;
  let x = 2 ** ((bits + 1) >> 1);
  for (;;) {
    const y = Math.floor((x + Math.floor(n / x)) / 2);
    if (y >= x) return x;
    x = y;
  }
}

/** Euclidean length of an integer vector, rounded down. */
export function lengthInt(dx: number, dy: number): number {
  return isqrt(dx * dx + dy * dy);
}

/** Ticks needed to cover `distance` millitiles at `speed` millitiles per tick, rounded up. speed > 0. */
export function ticksToCover(distance: number, speed: number): number {
  return distance <= 0 ? 0 : Math.floor((distance + speed - 1) / speed);
}
