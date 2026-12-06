// Scripted battles for tests and the debug page: terrain from the seed, two random squads.
// Pure, whole numbers only, deterministic.

import { createPrng } from './prng';
import { generateTerrain } from './terrain';
import { UNIT_KINDS } from './types';
import type { EffectRef, SimInput, Side, Stance, UnitSetup } from './types';

export interface ScriptedBattleOptions {
  /** Units per side, 1..12. Default 12. */
  readonly perSide?: number;
  /** Overrides the battle length. Default 600 ticks. */
  readonly maxTicks?: number;
}

const STANCES: readonly Stance[] = ['aggressive', 'balanced', 'defensive'];

/**
 * A deterministic battle: terrain = generateTerrain(seed), then two random squads.
 *
 * One PRNG, createPrng((seed ^ 0x5eed5eed) >>> 0), is used for everything. Units are made in id
 * order 1, 2, 3, ... (odd ids are side A, even ids side B). For each unit the draws are, in order:
 *   1. kind:   rng.int(UNIT_KINDS.length)
 *   2. stance: rng.int(3) into ['aggressive', 'balanced', 'defensive']
 *   3. block origin: x = rng.int(width - 1), then y = rng.int(rows) (+ height / 2 for side B), re-drawn
 *      (x then y again) until the 2x2 block overlaps no earlier unit's block
 *   4. effects: rng.int(4); 0 gives [{ id: 'wrecked', stacks: 1 }], otherwise []
 * roundSeed = (seed * 31 + 7) >>> 0.
 */
export function scriptedBattle(seed: number, options: ScriptedBattleOptions = {}): SimInput {
  const perSide = options.perSide ?? 12;
  const map = generateTerrain(seed);
  const rng = createPrng((seed ^ 0x5eed5eed) >>> 0);
  const half = map.height / 2;
  const units: UnitSetup[] = [];

  for (let n = 0; n < perSide * 2; n++) {
    const id = n + 1;
    const side: Side = id % 2 === 1 ? 'A' : 'B';
    const kind = UNIT_KINDS[rng.int(UNIT_KINDS.length)]!;
    const stance = STANCES[rng.int(STANCES.length)]!;
    const yBase = side === 'A' ? 0 : half;
    let x = 0;
    let y = 0;
    for (;;) {
      x = rng.int(map.width - 1); // 0 .. width - 2
      y = yBase + rng.int(half - 1); // yBase .. yBase + half - 2
      if (!units.some((u) => Math.abs(u.x - x) < 2 && Math.abs(u.y - y) < 2)) break;
    }
    const effects: EffectRef[] = rng.int(4) === 0 ? [{ id: 'wrecked', stacks: 1 }] : [];
    units.push({ id, side, kind, x, y, stance, effects });
  }

  return {
    map,
    roundSeed: (seed * 31 + 7) >>> 0,
    units,
    maxTicks: options.maxTicks ?? 600,
  };
}
