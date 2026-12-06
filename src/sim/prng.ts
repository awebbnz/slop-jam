// Seeded PRNG (mulberry32). Pure integer maths, deterministic across engines.

export interface Prng {
  /** Next uint32 (0 .. 2^32-1). */
  nextU32(): number;
  /** Integer in [0, maxExclusive). maxExclusive is a positive integer <= 2^31. */
  int(maxExclusive: number): number;
  /** Integer in [minInclusive, maxInclusive]. */
  range(minInclusive: number, maxInclusive: number): number;
}

/** mulberry32. seed is any integer; it is coerced with >>> 0. */
export function createPrng(seed: number): Prng {
  let state = seed >>> 0;

  function nextU32(): number {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  }

  function int(maxExclusive: number): number {
    // Rejection sampling avoids modulo bias.
    const limit = 4294967296 - (4294967296 % maxExclusive);
    let v = nextU32();
    while (v >= limit) v = nextU32();
    return v % maxExclusive;
  }

  function range(minInclusive: number, maxInclusive: number): number {
    return minInclusive + int(maxInclusive - minInclusive + 1);
  }

  return { nextU32, int, range };
}

// --- State-based variant for the battle sim -------------------------------------------------
// The sim keeps its PRNG state inside SimState (rngState, a uint32) so that it is hashed and a
// battle can be resumed from any state. These functions produce exactly the same sequence as
// createPrng(seed) when rngState starts at seed >>> 0.

export interface RngHolder {
  rngState: number;
}

/** Next uint32; advances holder.rngState. */
export function rngU32(holder: RngHolder): number {
  const state = (holder.rngState + 0x6d2b79f5) >>> 0;
  holder.rngState = state;
  let t = state;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return (t ^ (t >>> 14)) >>> 0;
}

/** Integer in [0, maxExclusive), no modulo bias. maxExclusive is a positive integer <= 2^31. */
export function rngInt(holder: RngHolder, maxExclusive: number): number {
  const limit = 4294967296 - (4294967296 % maxExclusive);
  let v = rngU32(holder);
  while (v >= limit) v = rngU32(holder);
  return v % maxExclusive;
}

/** Integer in [minInclusive, maxInclusive]. */
export function rngRange(holder: RngHolder, minInclusive: number, maxInclusive: number): number {
  return minInclusive + rngInt(holder, maxInclusive - minInclusive + 1);
}
