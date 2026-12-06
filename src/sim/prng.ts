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
