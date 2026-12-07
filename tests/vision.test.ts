import { describe, expect, it } from 'vitest';
import { COMBAT } from '../src/data/combat';
import { createPrng } from '../src/sim/prng';
import type { HeightMap, UnitState } from '../src/sim/types';
import { canSee, computeVisibility, effectiveRange, hasLineOfSight, inRange, sightRadius } from '../src/sim/vision';

function mapOf(width: number, height: number, fill: (x: number, y: number) => number = () => 0): HeightMap {
  const heights = new Int8Array(width * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) heights[y * width + x] = fill(x, y);
  return { width, height, heights };
}

function unit(o: { id: number; side: 'A' | 'B'; x: number; y: number; sight?: number; alive?: boolean }): UnitState {
  return {
    id: o.id,
    side: o.side,
    kind: 'zippy',
    stance: 'balanced',
    x: o.x,
    y: o.y,
    homeX: o.x,
    homeY: o.y,
    facing: 0,
    toX: o.x,
    toY: o.y,
    moveCost: 0,
    moveProgress: 0,
    hp: 10,
    alive: o.alive ?? true,
    killerId: 0,
    targetId: 0,
    repathAt: 0,
    stats: { maxHp: 10, armour: 0, speed: 50, range: 4, sight: o.sight ?? 6, damageBp: 10000, damageTakenBp: 10000, splashTakenBp: 10000, salvo: 0, flightBp: 10000, splash: 0, scatter: 0, plantTicks: 0, leadBp: 0, moveFireBp: 10000, evadeDelay: 4, tauntRange: 0, shield: 0, heal: 0, healTargets: 0, highRange: 0, retreatHpBp: 0, stun: 0 },
    plant: 0,
    primaryReadyAt: 0,
    secondaryReadyAt: 0,
    shield: 0,
    healTargetId: 0,
    kills: 0,
    xp: 0,
    pendingXp: [],
    effects: [],
  };
}

// Ridge column at x = 10 with the given height; units at (2, 5) and (18, 5).
const ridge = (h: number) => mapOf(24, 12, (x) => (x === 10 ? h : 0));

describe('hasLineOfSight', () => {
  it('is true on flat ground', () => {
    expect(hasLineOfSight(mapOf(24, 12), COMBAT, 2, 5, 18, 5)).toBe(true);
  });
  it('is true for identical and touching footprints even beside a wall', () => {
    const m = mapOf(24, 12, (x) => (x === 3 ? 5 : 0));
    expect(hasLineOfSight(m, COMBAT, 4, 4, 4, 4)).toBe(true);
    expect(hasLineOfSight(m, COMBAT, 2, 4, 4, 5)).toBe(true);
    expect(hasLineOfSight(m, COMBAT, 4, 5, 2, 4)).toBe(true);
  });
  it('is blocked by a ridge 2 steps above both units', () => {
    const m = ridge(2);
    expect(hasLineOfSight(m, COMBAT, 2, 5, 18, 5)).toBe(false);
    expect(hasLineOfSight(m, COMBAT, 18, 5, 2, 5)).toBe(false);
  });
  it('is not blocked by a ridge only 1 step above', () => {
    expect(hasLineOfSight(ridge(1), COMBAT, 2, 5, 18, 5)).toBe(true);
  });
  it('lets a unit on high ground see a low unit over a lower ridge, and back', () => {
    // High unit at height 3 (x 0..3 plateau), ridge 4 < 3 + 2 does not block, ridge 5 does.
    const mk = (r: number) => mapOf(24, 12, (x) => (x === 10 ? r : x <= 3 ? 3 : 0));
    expect(hasLineOfSight(mk(4), COMBAT, 2, 5, 18, 5)).toBe(true);
    expect(hasLineOfSight(mk(4), COMBAT, 18, 5, 2, 5)).toBe(true);
    expect(hasLineOfSight(mk(5), COMBAT, 2, 5, 18, 5)).toBe(false);
    expect(hasLineOfSight(mk(5), COMBAT, 18, 5, 2, 5)).toBe(false);
  });
  it('ignores tiles under either footprint', () => {
    // Tall tiles only under the footprints: a at (2,5) covers x 2..3; b at (8,5) covers x 8..9.
    const m = mapOf(24, 12, (x, y) => ((x === 2 || x === 3 || x === 8 || x === 9) && (y === 5 || y === 6) ? 0 : 0));
    // Raise a tile under footprint a only (its own height raises limit, so use a flanking low unit).
    const m2 = mapOf(24, 12, (x, y) => (x === 3 && y === 6 ? 1 : 0));
    expect(hasLineOfSight(m, COMBAT, 2, 5, 8, 5)).toBe(true);
    expect(hasLineOfSight(m2, COMBAT, 2, 5, 8, 5)).toBe(true);
    // A height-5 tile under the footprint raises the limit to 7 and never blocks.
    const m3 = mapOf(24, 12, (x, y) => (x === 9 && y === 6 ? 5 : 0));
    expect(hasLineOfSight(m3, COMBAT, 2, 5, 8, 5)).toBe(true);
  });
  it('is symmetric on a random map', () => {
    const rng = createPrng(12345);
    const m = mapOf(36, 24, () => rng.int(6));
    let blocked = 0;
    for (let k = 0; k < 500; k++) {
      const ax = rng.int(35);
      const ay = rng.int(23);
      const bx = rng.int(35);
      const by = rng.int(23);
      const f = hasLineOfSight(m, COMBAT, ax, ay, bx, by);
      if (!f) blocked++;
      expect(hasLineOfSight(m, COMBAT, bx, by, ax, ay)).toBe(f);
    }
    expect(blocked).toBeGreaterThan(0);
  });
});

describe('sightRadius', () => {
  it('adds sightPerStep per block height step', () => {
    const m = mapOf(10, 10, (x, y) => (x === 4 && y === 4 ? 3 : 0));
    expect(sightRadius(m, COMBAT, 6, 0, 0)).toBe(6);
    expect(sightRadius(m, COMBAT, 6, 3, 3)).toBe(6 + COMBAT.sightPerStep * 3);
  });
});

describe('canSee', () => {
  const flat = mapOf(40, 20);
  it('checks the exact radius boundary on flat ground', () => {
    const v = unit({ id: 1, side: 'A', x: 2, y: 2, sight: 6 });
    expect(canSee(flat, COMBAT, v, unit({ id: 2, side: 'B', x: 8, y: 2 }))).toBe(true);
    expect(canSee(flat, COMBAT, v, unit({ id: 2, side: 'B', x: 7, y: 6 }))).toBe(false);
    expect(canSee(flat, COMBAT, v, unit({ id: 2, side: 'B', x: 6, y: 5 }))).toBe(true); // 16 + 9 = 25
    expect(canSee(flat, COMBAT, v, unit({ id: 2, side: 'B', x: 9, y: 2 }))).toBe(false);
  });
  it('extends the radius with height', () => {
    const m = mapOf(40, 20, (x, y) => (x <= 3 && y <= 3 ? 2 : 0));
    const v = unit({ id: 1, side: 'A', x: 2, y: 2, sight: 6 }); // block height 2 -> radius 10
    expect(canSee(m, COMBAT, v, unit({ id: 2, side: 'B', x: 12, y: 2 }))).toBe(true);
    expect(canSee(m, COMBAT, v, unit({ id: 2, side: 'B', x: 13, y: 2 }))).toBe(false);
  });
  it('is false when line of sight is blocked', () => {
    const m = ridge(2);
    const v = unit({ id: 1, side: 'A', x: 6, y: 5, sight: 8 });
    expect(canSee(m, COMBAT, v, unit({ id: 2, side: 'B', x: 13, y: 5 }))).toBe(false);
    expect(canSee(flat, COMBAT, v, unit({ id: 2, side: 'B', x: 13, y: 5 }))).toBe(true);
  });
});

describe('computeVisibility', () => {
  const flat = mapOf(40, 20);
  it('marks enemies in sight for both sides', () => {
    const us = [unit({ id: 1, side: 'A', x: 2, y: 2 }), unit({ id: 2, side: 'B', x: 6, y: 2 })];
    const out = new Uint8Array(2);
    computeVisibility(flat, COMBAT, us, out);
    expect([...out]).toEqual([1, 1]);
  });
  it('marks a target seen by any enemy, and nothing out of sight', () => {
    const us = [
      unit({ id: 1, side: 'A', x: 2, y: 2 }),
      unit({ id: 2, side: 'A', x: 30, y: 15 }), // far ally, no enemies near it
      unit({ id: 3, side: 'B', x: 6, y: 2 }),
      unit({ id: 4, side: 'B', x: 20, y: 10 }), // unseen by anyone
    ];
    const out = new Uint8Array(4);
    computeVisibility(flat, COMBAT, us, out);
    expect([...out]).toEqual([1, 0, 1, 0]);
  });
  it('ignores dead units both ways and same-side units', () => {
    const us = [
      unit({ id: 1, side: 'A', x: 2, y: 2 }),
      unit({ id: 2, side: 'A', x: 4, y: 2 }),
      unit({ id: 3, side: 'B', x: 6, y: 2, alive: false }),
      unit({ id: 4, side: 'B', x: 30, y: 15 }),
    ];
    const out = new Uint8Array(4).fill(1);
    computeVisibility(flat, COMBAT, us, out);
    expect([...out]).toEqual([0, 0, 0, 0]);
  });
  it('leaves entries beyond units.length untouched', () => {
    const us = [unit({ id: 1, side: 'A', x: 2, y: 2 }), unit({ id: 2, side: 'B', x: 4, y: 2 })];
    const out = new Uint8Array(4).fill(7);
    computeVisibility(flat, COMBAT, us, out);
    expect([...out]).toEqual([1, 1, 7, 7]);
  });
});

describe('effectiveRange / inRange', () => {
  it('gives +2 per step above, capped at +4, no uphill penalty', () => {
    expect(effectiveRange(COMBAT, 6, 0, 0)).toBe(6);
    expect(effectiveRange(COMBAT, 6, 1, 0)).toBe(8);
    expect(effectiveRange(COMBAT, 6, 2, 0)).toBe(10);
    expect(effectiveRange(COMBAT, 6, 5, 0)).toBe(10);
    expect(effectiveRange(COMBAT, 6, 0, 3)).toBe(6);
  });
  it('checks boundaries on flat ground', () => {
    const m = mapOf(40, 20);
    expect(inRange(m, COMBAT, 6, 0, 0, 6, 0)).toBe(true);
    expect(inRange(m, COMBAT, 6, 0, 0, 7, 0)).toBe(false);
    expect(inRange(m, COMBAT, 6, 0, 0, 5, 4)).toBe(false); // 41 > 36
    expect(inRange(m, COMBAT, 6, 0, 0, 4, 4)).toBe(true); // 32 <= 36
  });
  it('uses the high-ground bonus', () => {
    const m = mapOf(40, 20, (x, y) => (x <= 1 && y <= 1 ? 1 : 0));
    expect(inRange(m, COMBAT, 6, 0, 0, 8, 0)).toBe(true);
    expect(inRange(m, COMBAT, 6, 0, 0, 9, 0)).toBe(false);
    // Target on the hill, shooter below: no bonus.
    expect(inRange(m, COMBAT, 6, 8, 0, 0, 0)).toBe(false);
    expect(inRange(m, COMBAT, 6, 6, 0, 0, 0)).toBe(true);
  });
});
