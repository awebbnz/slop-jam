import { describe, expect, it } from 'vitest';
import { DEFAULT_RULES } from '../src/sim/rules';
import { computeStats } from '../src/sim/effects';
import { rngInt } from '../src/sim/prng';
import { BP, SUB } from '../src/sim/fixed';
import {
  canAttackFrom,
  flightTicks,
  knownThreats,
  leadOffset,
  planAttack,
  shelterOf,
  splashAmount,
  unitCenter,
  weaponSlotFor,
} from '../src/sim/combat';
import type { HeightMap, Projectile, Side, SimContext, UnitKind, UnitState } from '../src/sim/types';

const R = DEFAULT_RULES;

function mapOf(width: number, height: number, fill: (x: number, y: number) => number = () => 0): HeightMap {
  const heights = new Int8Array(width * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) heights[y * width + x] = fill(x, y);
  return { width, height, heights };
}

function mk(id: number, kind: UnitKind, side: Side, x: number, y: number): UnitState {
  const stats = computeStats(R.units[kind], [], R);
  return {
    id,
    side,
    kind,
    stance: 'balanced',
    x,
    y,
    homeX: x,
    homeY: y,
    facing: 0,
    toX: x,
    toY: y,
    moveCost: 0,
    moveProgress: 0,
    hp: stats.maxHp,
    alive: true,
    killerId: 0,
    targetId: 0,
    repathAt: 0,
    plant: 0,
    primaryReadyAt: 0,
    secondaryReadyAt: 0,
    shield: stats.shield,
    healTargetId: 0,
    kills: 0,
    xp: 0,
    pendingXp: [],
    stats,
    effects: [],
  };
}

function ctxOf(map: HeightMap, holder: { rngState: number }): SimContext {
  const no = () => {
    throw new Error('unused');
  };
  return {
    map,
    rules: R,
    state: undefined as never,
    unit: no,
    rngInt: (n: number) => rngInt(holder, n),
    emit: no,
    damage: no,
    heal: no,
    applyEffect: no,
    removeEffect: no,
    spawnProjectile: no,
  } as SimContext;
}

describe('unitCenter', () => {
  it('is the block centre at rest', () => {
    expect(unitCenter(mk(1, 'zippy', 'A', 3, 4))).toEqual({ x: 4000, y: 5000 });
  });
  it('interpolates mid-step, orthogonal', () => {
    const u = mk(1, 'zippy', 'A', 3, 4);
    u.toX = 4;
    u.moveCost = 1000;
    u.moveProgress = 500;
    expect(unitCenter(u)).toEqual({ x: 4500, y: 5000 });
  });
  it('interpolates mid-step, diagonal', () => {
    const u = mk(1, 'zippy', 'A', 3, 4);
    u.toX = 2;
    u.toY = 5;
    u.moveCost = 1414;
    u.moveProgress = 707;
    expect(unitCenter(u)).toEqual({ x: 3500, y: 5500 });
  });
});

describe('weaponSlotFor', () => {
  it('Boomer switches to the secondary inside min range', () => {
    const b = mk(1, 'boomer', 'A', 0, 0);
    expect(weaponSlotFor(R, b, 36)).toBe('primary');
    expect(weaponSlotFor(R, b, 35)).toBe('secondary');
  });
  it('Zippy always primary; Patch (no primary) always its melee secondary', () => {
    expect(weaponSlotFor(R, mk(1, 'zippy', 'A', 0, 0), 0)).toBe('primary');
    expect(weaponSlotFor(R, mk(1, 'patch', 'A', 0, 0), 0)).toBe('secondary');
    expect(weaponSlotFor(R, mk(1, 'patch', 'A', 0, 0), 100)).toBe('secondary');
  });
});

describe('canAttackFrom', () => {
  const flat = mapOf(40, 30);
  it('respects range', () => {
    const z = mk(1, 'zippy', 'A', 0, 0);
    expect(canAttackFrom(flat, R, z, 0, 0, 4, 0)).toBe(true);
    expect(canAttackFrom(flat, R, z, 0, 0, 5, 0)).toBe(false);
  });
  it('high ground extends range', () => {
    const m = mapOf(40, 30, (x, y) => (x <= 1 && y <= 1 ? 1 : 0));
    const z = mk(1, 'zippy', 'A', 0, 0);
    expect(canAttackFrom(m, R, z, 0, 0, 6, 0)).toBe(true); // 4 + 2
    expect(canAttackFrom(m, R, z, 0, 0, 7, 0)).toBe(false);
    expect(canAttackFrom(flat, R, z, 0, 0, 6, 0)).toBe(false);
  });
  it('mg needs LOS, artillery and bomb do not', () => {
    const ridge = mapOf(40, 30, (x) => (x === 5 || x === 6 ? 5 : 0));
    const pip = mk(1, 'pip', 'A', 0, 10);
    expect(canAttackFrom(ridge, R, pip, 0, 10, 8, 10)).toBe(false);
    expect(canAttackFrom(flat, R, pip, 0, 10, 6, 10)).toBe(true);
    const boomer = mk(2, 'boomer', 'A', 0, 10);
    expect(canAttackFrom(ridge, R, boomer, 0, 10, 8, 10)).toBe(true);
    const sparky = mk(3, 'sparky', 'A', 0, 10);
    expect(canAttackFrom(ridge, R, sparky, 0, 10, 8, 10)).toBe(true);
    const bruno = mk(4, 'bruno', 'A', 0, 10);
    expect(canAttackFrom(ridge, R, bruno, 0, 10, 8, 10)).toBe(false); // missile needs LOS
  });
  it('uses the secondary MG range inside min range', () => {
    const b = mk(1, 'boomer', 'A', 0, 0);
    expect(canAttackFrom(flat, R, b, 0, 0, 4, 0)).toBe(true); // d2 16 < 36: secondary, range 4
    expect(canAttackFrom(flat, R, b, 0, 0, 5, 0)).toBe(false); // d2 25 < 36, beyond MG range 4
    expect(canAttackFrom(flat, R, b, 0, 0, 6, 0)).toBe(true); // primary
  });
});

describe('flightTicks', () => {
  const art = R.weapons.artillery;
  it('artillery 30..36 clamped', () => {
    expect(flightTicks(art, 0, 16, BP)).toBe(30);
    expect(flightTicks(art, 16 * SUB, 16, BP)).toBe(36);
    expect(flightTicks(art, 99 * SUB, 16, BP)).toBe(36);
    expect(flightTicks(art, 8 * SUB, 16, BP)).toBe(33);
  });
  it('flightBp shortens', () => {
    expect(flightTicks(art, 16 * SUB, 16, 8000)).toBe(28);
  });
  it('mg 0..2', () => {
    const mg = R.weapons.mg;
    expect(flightTicks(mg, 0, 4, BP)).toBe(0);
    expect(flightTicks(mg, 4 * SUB, 4, BP)).toBe(2);
  });
  it('lobbed minimum 1', () => {
    expect(flightTicks(art, 0, 16, 1)).toBe(1);
    expect(flightTicks(R.weapons.missile, 0, 8, 0)).toBe(1);
  });
});

describe('leadOffset', () => {
  it('is zero when still or leadBp 0', () => {
    const t = mk(1, 'zippy', 'B', 10, 10);
    expect(leadOffset(t, 30, 5000)).toEqual({ x: 0, y: 0 });
    t.toX = 11;
    t.moveCost = 1000;
    t.stats.speed = 100;
    expect(leadOffset(t, 30, 0)).toEqual({ x: 0, y: 0 });
  });
  it('leads along the step', () => {
    const t = mk(1, 'zippy', 'B', 10, 10);
    t.toX = 11;
    t.moveCost = 1000;
    t.moveProgress = 500;
    t.stats.speed = 100;
    expect(leadOffset(t, 30, 5000)).toEqual({ x: 1500, y: 0 });
  });
});

describe('planAttack', () => {
  const map = mapOf(40, 30);
  it('MG shot uses no rng', () => {
    const h = { rngState: 123 };
    const s = mk(1, 'zippy', 'A', 10, 10);
    const t = mk(2, 'zippy', 'B', 13, 10);
    const plan = planAttack(ctxOf(map, h), s, t, 'primary');
    expect(h.rngState).toBe(123);
    expect(plan.shots).toHaveLength(1);
    const sh = plan.shots[0]!;
    expect(sh).toMatchObject({ ownerId: 1, weapon: 'mg', fromX: 11000, fromY: 11000, toX: 14000, toY: 11000, splashRadius: 0, targetId: 2, damage: 3, gen: 0, source: '' });
    expect(sh.flightTicks).toBe(1); // 3000/4000*2 = 1
  });
  it('Bruno missile salvo of 3, 6 draws', () => {
    const h = { rngState: 7 };
    const ref = { rngState: 7 };
    const s = mk(1, 'bruno', 'A', 10, 10);
    const t = mk(2, 'zippy', 'B', 16, 10);
    const plan = planAttack(ctxOf(map, h), s, t, 'primary');
    expect(plan.shots).toHaveLength(3);
    const sc = s.stats.scatter;
    expect(sc).toBeGreaterThan(0);
    for (const sh of plan.shots) {
      const sx = rngInt(ref, 2 * sc + 1) - sc;
      const sy = rngInt(ref, 2 * sc + 1) - sc;
      expect(sh.toX).toBe(17000 + sx);
      expect(sh.toY).toBe(11000 + sy);
      expect(Math.abs(sh.toX - 17000)).toBeLessThanOrEqual(sc);
      expect(sh.flightTicks).toBe(plan.shots[0]!.flightTicks);
      expect(sh.splashRadius).toBe(s.stats.splash);
    }
    expect(h.rngState).toBe(ref.rngState);
  });
  it('is reproducible from the same rng state', () => {
    const s = mk(1, 'boomer', 'A', 10, 10);
    const t = mk(2, 'zippy', 'B', 20, 10);
    const a = planAttack(ctxOf(map, { rngState: 99 }), s, t, 'primary');
    const b = planAttack(ctxOf(map, { rngState: 99 }), s, t, 'primary');
    expect(a).toEqual(b);
  });
  it('artillery applies leadBp', () => {
    const s = mk(1, 'boomer', 'A', 10, 10);
    s.stats.leadBp = BP;
    s.stats.scatter = 0;
    const t = mk(2, 'zippy', 'B', 20, 10);
    t.toX = 21;
    t.moveCost = 1000;
    t.stats.speed = 100;
    const h = { rngState: 5 };
    const plan = planAttack(ctxOf(map, h), s, t, 'primary');
    const f = plan.shots[0]!.flightTicks;
    expect(h.rngState).toBe(5);
    expect(plan.shots[0]!.toX).toBe(21000 + 100 * f);
  });
  it('secondary MG slot is direct fire', () => {
    const s = mk(1, 'boomer', 'A', 10, 10);
    const t = mk(2, 'zippy', 'B', 12, 10);
    const h = { rngState: 5 };
    const plan = planAttack(ctxOf(map, h), s, t, 'secondary');
    expect(plan.slot).toBe('secondary');
    expect(plan.shots[0]).toMatchObject({ weapon: 'mg', splashRadius: 0, toX: 13000 });
    expect(h.rngState).toBe(5);
  });
  it('clamps at the board edge', () => {
    const s = mk(1, 'boomer', 'A', 0, 0);
    s.stats.scatter = 5000;
    const t = mk(2, 'zippy', 'B', 0, 0);
    for (let seed = 1; seed < 30; seed++) {
      const plan = planAttack(ctxOf(map, { rngState: seed }), s, t, 'primary');
      const sh = plan.shots[0]!;
      expect(sh.toX).toBeGreaterThanOrEqual(0);
      expect(sh.toY).toBeGreaterThanOrEqual(0);
      expect(sh.toX).toBeLessThanOrEqual(40 * SUB - 1);
    }
    const small = mapOf(4, 4);
    s.stats.scatter = 20000;
    const t2 = mk(2, 'zippy', 'B', 2, 2);
    for (let seed = 1; seed < 30; seed++) {
      const sh = planAttack(ctxOf(small, { rngState: seed }), s, t2, 'primary').shots[0]!;
      expect(sh.toX).toBeLessThanOrEqual(4 * SUB - 1);
      expect(sh.toY).toBeLessThanOrEqual(4 * SUB - 1);
      expect(sh.toX).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('splashAmount', () => {
  it('falls off linearly', () => {
    expect(splashAmount(100, 0, 2000, 5000)).toBe(100);
    expect(splashAmount(100, 1999, 2000, 5000)).toBe(50);
    expect(splashAmount(100, 2000, 2000, 5000)).toBe(0);
    expect(splashAmount(100, 1000, 2000, 5000)).toBe(75);
  });
});

function proj(o: Partial<Projectile>): Projectile {
  return {
    id: 1, ownerId: 9, side: 'A', weapon: 'artillery', fromX: 0, fromY: 0, toX: 0, toY: 0,
    firedTick: 10, landTick: 40, damage: 10, splashRadius: 2000, targetId: 0, gen: 0, source: '', ...o,
  };
}

describe('knownThreats', () => {
  const u = mk(1, 'zippy', 'B', 0, 0);
  const d = u.stats.evadeDelay;
  it('filters', () => {
    const ps = [
      proj({ id: 1 }),
      proj({ id: 2, side: 'B' }),
      proj({ id: 3, splashRadius: 0 }),
      proj({ id: 4, landTick: 20 }),
      proj({ id: 5 }),
    ];
    expect(knownThreats(ps, u, 20).map((p) => p.id)).toEqual([1, 5]);
  });
  it('reaction delay boundary', () => {
    const ps = [proj({ id: 1 })];
    expect(knownThreats(ps, u, 10 + d - 1)).toHaveLength(0);
    expect(knownThreats(ps, u, 10 + d)).toHaveLength(1);
  });
  it('landed shells are not threats', () => {
    const ps = [proj({ id: 1 })];
    expect(knownThreats(ps, u, 39)).toHaveLength(1);
    expect(knownThreats(ps, u, 40)).toHaveLength(0);
  });
});

describe('shelterOf', () => {
  it('radius boundary, lowest id, shield and death', () => {
    const target = mk(5, 'zippy', 'A', 10, 10);
    const s1 = mk(2, 'shelly', 'A', 14, 10); // distance 4 = radius
    const s0 = mk(1, 'shelly', 'A', 15, 10); // distance 5
    const s3 = mk(3, 'shelly', 'A', 10, 12);
    expect(shelterOf(R, [s0, s1, s3, target], target)).toBe(s1);
    s1.shield = 0;
    expect(shelterOf(R, [s0, s1, s3, target], target)).toBe(s3);
    s3.alive = false;
    expect(shelterOf(R, [s0, s1, s3, target], target)).toBeUndefined();
    s3.alive = true;
    s3.hp = 0;
    expect(shelterOf(R, [s0, s1, s3, target], target)).toBeUndefined();
  });
  it('enemy shields do not cover; a carrier covers itself', () => {
    const t = mk(5, 'zippy', 'A', 10, 10);
    const e = mk(1, 'shelly', 'B', 10, 10);
    expect(shelterOf(R, [e, t], t)).toBeUndefined();
    expect(shelterOf(R, [e], e)).toBe(e);
  });
});
