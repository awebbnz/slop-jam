import { describe, expect, it } from 'vitest';
import { splashAmount, unitCenter } from '../src/sim/combat';
import { clampInt, divFloor, isqrt, mulBp } from '../src/sim/fixed';
import { hashState } from '../src/sim/hash';
import { rngInt } from '../src/sim/prng';
import { DEFAULT_RULES } from '../src/sim/rules';
import { createBattle, simulate, step } from '../src/sim/sim';
import { barrage, clusterShot, delayedFuse, homing } from '../src/sim/upgrades/projectiles';
import type {
  EffectDef,
  EffectRef,
  HeightMap,
  Projectile,
  Side,
  SimEvent,
  SimRules,
  SimState,
  UnitKind,
  UnitSetup,
  UnitState,
} from '../src/sim/types';

// ---- helpers ---------------------------------------------------------------------------------

function flatMap(): HeightMap {
  return { width: 36, height: 24, heights: new Int8Array(36 * 24) };
}

function unit(id: number, side: Side, kind: UnitKind, x: number, y: number, effects: EffectRef[] = []): UnitSetup {
  return { id, side, kind, x, y, stance: 'balanced', effects };
}

const ref = (id: string, stacks = 1): EffectRef => ({ id, stacks });

const STILL: EffectDef = { id: 'still', mods: [{ stat: 'speed', addBp: -10000 }] };
const FAT: EffectDef = { id: 'fat', mods: [{ stat: 'maxHp', addBp: 100000 }] };

function rulesWith(...defs: EffectDef[]): SimRules {
  const effects: Record<string, EffectDef> = { ...DEFAULT_RULES.effects, still: STILL, fat: FAT };
  for (const d of defs) effects[d.id] = d;
  return { ...DEFAULT_RULES, effects };
}

function ofType<T extends SimEvent['type']>(events: readonly SimEvent[], type: T): Extract<SimEvent, { type: T }>[] {
  return events.filter((e): e is Extract<SimEvent, { type: T }> => e.type === type);
}

function unitById(state: SimState, id: number): UnitState {
  const u = state.units.find((x) => x.id === id);
  if (u === undefined) throw new Error(`no unit ${id}`);
  return u;
}

function projById(state: SimState, id: number): Projectile {
  const p = state.projectiles.find((x) => x.id === id);
  if (p === undefined) throw new Error(`no projectile ${id}`);
  return p;
}

type Fire = Extract<SimEvent, { type: 'fire' }>;

interface Battle {
  world: ReturnType<typeof createBattle>['world'];
  state: SimState;
  events: SimEvent[];
}

function start(rules: SimRules, units: UnitSetup[], roundSeed = 1): Battle {
  const { world, state, events } = createBattle({ map: flatMap(), roundSeed, units, maxTicks: 5000 }, rules);
  return { world, state, events: [...events] };
}

/** Steps one tick and returns that tick's events (also appended to b.events). */
function tick(b: Battle): SimEvent[] {
  const ev = step(b.world, b.state);
  b.events.push(...ev);
  return ev;
}

/** Steps until a tick produces a 'fire' event of `weapon`; returns the fire events of that tick. */
function stepToFire(b: Battle, weapon: string, limit = 300): Fire[] {
  for (let i = 0; i < limit; i++) {
    const fires = ofType(tick(b), 'fire').filter((f) => f.weapon === weapon);
    if (fires.length > 0) return fires;
  }
  throw new Error(`no ${weapon} fire within ${limit} ticks`);
}

const rot = (o: { x: number; y: number }, q: number): { x: number; y: number } => {
  let x = o.x;
  let y = o.y;
  for (let i = 0; i < q; i++) [x, y] = [-y, x];
  return { x, y };
};

/** Boomer (id 1, side A) shelling a fat, stationary patch (id 2, side B) 8 tiles away. */
function artilleryDuel(aEffects: EffectRef[], targetX = 10, targetY = 14): UnitSetup[] {
  return [unit(1, 'A', 'boomer', 10, 6, [ref('still'), ...aEffects]), unit(2, 'B', 'patch', targetX, targetY, [ref('still'), ref('fat')])];
}

const OFFSETS = [
  { x: 0, y: -900 },
  { x: 780, y: 450 },
  { x: -780, y: 450 },
];
const CLUSTER: EffectDef = { id: 'cl', hooks: clusterShot({ id: 'cl', weapon: 'artillery', offsets: OFFSETS, damageBp: 4500, radiusBp: 7500 }) };
const BARRAGE: EffectDef = { id: 'bar', hooks: barrage({ id: 'bar', weapon: 'artillery', extraShells: 2, gapTicks: 8, damageBp: 5000 }) };

// ---- Cluster Shot ----------------------------------------------------------------------------

describe('clusterShot', () => {
  it('splits one shell into offsets.length children around the un-upgraded landing point', () => {
    const qs = new Set<number>();
    for (let seed = 1; seed <= 16; seed++) {
      const plain = start(rulesWith(), artilleryDuel([]), seed);
      const base = stepToFire(plain, 'artillery');
      expect(base).toHaveLength(1);
      const p = base[0]!;

      const b = start(rulesWith(CLUSTER), artilleryDuel([ref('cl')]), seed);
      const fires = stepToFire(b, 'artillery');
      expect(fires).toHaveLength(3);
      expect(fires.every((f) => f.gen === 1)).toBe(true);

      // The quarter turn is the draw after the two scatter draws.
      const replay = { rngState: seed };
      rngInt(replay, 1001);
      rngInt(replay, 1001);
      const q = rngInt(replay, 4);
      qs.add(q);
      expect(b.state.rngState).toBe(replay.rngState);

      fires.forEach((f, i) => {
        const r = rot(OFFSETS[i]!, q);
        expect(f.toMilliX).toBe(p.toMilliX + r.x);
        expect(f.toMilliY).toBe(p.toMilliY + r.y);
        expect(f.landTick).toBe(p.landTick);
        expect(f.fromMilliX).toBe(p.fromMilliX);
        expect(f.fromMilliY).toBe(p.fromMilliY);
        expect(f.ownerId).toBe(1);
        expect(f.targetId).toBe(2);
        expect(f.splashRadiusMilli).toBe(mulBp(p.splashRadiusMilli, 7500));
        expect(projById(b.state, f.projectileId).damage).toBe(mulBp(70, 4500));
        expect(projById(b.state, f.projectileId).source).toBe('cl');
      });
    }
    expect(qs.size).toBeGreaterThan(1);
    expect(mulBp(70, 4500)).toBe(31);
    expect(mulBp(2000, 7500)).toBe(1500);
  });

  it('draws exactly one extra number per split shell and leaves the secondary MG alone', () => {
    // Target 3 tiles away: inside the artillery minimum range, so the boomer uses its machine gun.
    const duel = [unit(1, 'A', 'boomer', 10, 10, [ref('still'), ref('cl')]), unit(2, 'B', 'patch', 10, 13, [ref('still'), ref('fat')])];
    const b = start(rulesWith(CLUSTER), duel, 5);
    const fires = stepToFire(b, 'mg');
    expect(fires).toHaveLength(1);
    expect(fires[0]!.gen).toBe(0);
    expect(b.state.rngState).toBe(5); // MG: no scatter, no hook draw
  });

  it('leaves shots of another weapon alone (no split, no draw)', () => {
    const other: EffectDef = { id: 'clb', hooks: clusterShot({ id: 'clb', weapon: 'bomb', offsets: OFFSETS, damageBp: 4500, radiusBp: 7500 }) };
    const b = start(rulesWith(other), artilleryDuel([ref('clb')]), 3);
    const fires = stepToFire(b, 'artillery');
    expect(fires).toHaveLength(1);
    expect(fires[0]!.gen).toBe(0);
    const replay = { rngState: 3 };
    rngInt(replay, 1001);
    rngInt(replay, 1001);
    expect(b.state.rngState).toBe(replay.rngState);
  });

  it('clamps child landing points to the board', () => {
    const big: EffectDef = {
      id: 'clbig',
      hooks: clusterShot({ id: 'clbig', weapon: 'artillery', offsets: [{ x: 5000, y: 5000 }, { x: 0, y: 0 }], damageBp: 5000, radiusBp: 10000 }),
    };
    const b = start(rulesWith(big), [unit(1, 'A', 'boomer', 28, 10, [ref('still'), ref('clbig')]), unit(2, 'B', 'patch', 34, 22, [ref('still'), ref('fat')])], 2);
    const plain = start(rulesWith(), [unit(1, 'A', 'boomer', 28, 10, [ref('still')]), unit(2, 'B', 'patch', 34, 22, [ref('still'), ref('fat')])], 2);
    const p = stepToFire(plain, 'artillery')[0]!;
    const fires = stepToFire(b, 'artillery');
    expect(fires).toHaveLength(2);
    const replay = { rngState: 2 };
    rngInt(replay, 1001);
    rngInt(replay, 1001);
    const q = rngInt(replay, 4);
    const r = rot({ x: 5000, y: 5000 }, q);
    expect(fires[0]!.toMilliX).toBe(clampInt(p.toMilliX + r.x, 0, 35999));
    expect(fires[0]!.toMilliY).toBe(clampInt(p.toMilliY + r.y, 0, 23999));
    // For every q at least one axis of this offset leaves the board here.
    expect(fires[0]!.toMilliX === p.toMilliX + r.x && fires[0]!.toMilliY === p.toMilliY + r.y).toBe(false);
    expect(fires[1]!.toMilliX).toBe(p.toMilliX);
    expect(fires[1]!.toMilliY).toBe(p.toMilliY);
  });
});

// ---- Barrage ---------------------------------------------------------------------------------

describe('barrage', () => {
  it('follows each shell with extra shells on the same spot, spaced by gapTicks, with no extra draws', () => {
    for (const seed of [1, 2, 3, 4]) {
      const plain = start(rulesWith(), artilleryDuel([]), seed);
      const base = stepToFire(plain, 'artillery')[0]!;
      const b = start(rulesWith(BARRAGE), artilleryDuel([ref('bar')]), seed);
      const fires = stepToFire(b, 'artillery');
      expect(fires).toHaveLength(3);
      expect(b.state.rngState).toBe(plain.state.rngState);
      fires.forEach((f, k) => {
        expect(f.toMilliX).toBe(base.toMilliX);
        expect(f.toMilliY).toBe(base.toMilliY);
        expect(f.landTick).toBe(base.landTick + 8 * k);
        expect(f.gen).toBe(k === 0 ? 0 : 1);
        expect(f.splashRadiusMilli).toBe(base.splashRadiusMilli);
        const proj = projById(b.state, f.projectileId);
        expect(proj.damage).toBe(k === 0 ? 70 : mulBp(70, 5000));
        expect(proj.source).toBe(k === 0 ? '' : 'bar');
      });
    }
  });

  it('follow-ups of a barrage shell do not trigger a second barrage', () => {
    const b = start(rulesWith(BARRAGE), artilleryDuel([ref('bar')]), 1);
    stepToFire(b, 'artillery');
    for (let i = 0; i < 40; i++) tick(b);
    const fires = ofType(b.events, 'fire').filter((f) => f.weapon === 'artillery');
    // Next original shell comes 60 ticks after the first; none before.
    expect(fires).toHaveLength(3);
  });
});

// ---- Cluster + barrage -----------------------------------------------------------------------

describe('cluster and barrage together', () => {
  it('cluster first: 3 children, barrage sees no gen-0 shot', () => {
    const b = start(rulesWith(CLUSTER, BARRAGE), artilleryDuel([ref('cl'), ref('bar')]), 4);
    const fires = stepToFire(b, 'artillery');
    expect(fires).toHaveLength(3);
    expect(fires.every((f) => f.gen === 1)).toBe(true);
    for (const f of fires) expect(projById(b.state, f.projectileId).source).toBe('cl');
    const replay = { rngState: 4 };
    rngInt(replay, 1001);
    rngInt(replay, 1001);
    rngInt(replay, 4);
    expect(b.state.rngState).toBe(replay.rngState);
  });

  it('barrage first: the original splits, the follow-ups stay whole', () => {
    const plain = start(rulesWith(), artilleryDuel([]), 4);
    const base = stepToFire(plain, 'artillery')[0]!;
    const b = start(rulesWith(CLUSTER, BARRAGE), artilleryDuel([ref('bar'), ref('cl')]), 4);
    const fires = stepToFire(b, 'artillery');
    expect(fires).toHaveLength(5);
    const projs = fires.map((f) => projById(b.state, f.projectileId));
    expect(projs.map((p) => p.source)).toEqual(['cl', 'cl', 'cl', 'bar', 'bar']);
    expect(projs.map((p) => p.damage)).toEqual([31, 31, 31, 35, 35]);
    expect(fires[3]!.toMilliX).toBe(base.toMilliX);
    expect(fires[3]!.toMilliY).toBe(base.toMilliY);
    expect(fires[4]!.toMilliX).toBe(base.toMilliX);
    expect(fires.map((f) => f.landTick - base.landTick)).toEqual([0, 0, 0, 8, 16]);
    expect(fires.map((f) => f.splashRadiusMilli)).toEqual([1500, 1500, 1500, 2000, 2000]);
    const replay = { rngState: 4 };
    rngInt(replay, 1001);
    rngInt(replay, 1001);
    rngInt(replay, 4);
    expect(b.state.rngState).toBe(replay.rngState);
  });
});

// ---- Delayed Fuse ----------------------------------------------------------------------------

const FUSE: EffectDef = { id: 'fuse', hooks: delayedFuse({ id: 'fuse', weapon: 'bomb', delayTicks: 20, damageBp: 5000 }) };

function bombDuel(extra: UnitSetup[] = []): UnitSetup[] {
  return [unit(1, 'A', 'sparky', 10, 6, [ref('still'), ref('fuse')]), unit(2, 'B', 'patch', 10, 14, [ref('still'), ref('fat')]), ...extra];
}

describe('delayedFuse', () => {
  it('spawns a gen-1 projectile on the landing point that lands delayTicks later at reduced damage', () => {
    const b = start(rulesWith(FUSE), bombDuel(), 1);
    const first = stepToFire(b, 'bomb')[0]!;
    const orig = projById(b.state, first.projectileId);
    const origDamage = orig.damage;
    expect(origDamage).toBe(30);
    // Run through the first landing.
    while (b.state.tick < first.landTick) tick(b);
    const lands = ofType(b.events, 'land').filter((l) => l.projectileId === first.projectileId);
    expect(lands).toHaveLength(1);
    const second = ofType(b.events, 'fire').filter((f) => f.gen === 1);
    expect(second).toHaveLength(1);
    const s = second[0]!;
    expect(s.tick).toBe(first.landTick);
    expect(s.fromMilliX).toBe(first.toMilliX);
    expect(s.fromMilliY).toBe(first.toMilliY);
    expect(s.toMilliX).toBe(first.toMilliX);
    expect(s.toMilliY).toBe(first.toMilliY);
    expect(s.landTick).toBe(first.landTick + 20);
    expect(s.splashRadiusMilli).toBe(first.splashRadiusMilli);
    expect(s.targetId).toBe(2);
    const sp = projById(b.state, s.projectileId);
    expect(sp.damage).toBe(15);
    expect(sp.source).toBe('fuse');
    expect(sp.gen).toBe(1);

    // Both explosions hurt the patch standing there (amounts from the splash formula, armour 0).
    const patch = unitById(b.state, 2);
    const c = unitCenter(patch);
    const dist = isqrt((c.x - first.toMilliX) ** 2 + (c.y - first.toMilliY) ** 2);
    const hit1 = splashAmount(30, dist, 2000, DEFAULT_RULES.tuning.splashEdgeBp);
    const hit2 = splashAmount(15, dist, 2000, DEFAULT_RULES.tuning.splashEdgeBp);
    while (b.state.tick < s.landTick) tick(b);
    const dmg = ofType(b.events, 'damage').filter((d) => d.targetId === 2 && d.weapon === 'bomb');
    expect(dmg.map((d) => d.amount)).toEqual([Math.max(1, hit1), Math.max(1, hit2)]);
    expect(dmg.map((d) => d.tick)).toEqual([first.landTick, s.landTick]);

    // The re-explosion does not spawn a third projectile.
    expect(ofType(b.events, 'fire').filter((f) => f.gen === 1)).toHaveLength(1);
    expect(b.state.projectiles.filter((p) => p.gen === 1)).toHaveLength(0);
  });

  it('still explodes again if the owner died while the bomb was in the air', () => {
    const b = start(rulesWith(FUSE), bombDuel([unit(3, 'A', 'patch', 2, 2, [ref('still')])]), 1);
    const first = stepToFire(b, 'bomb')[0]!;
    unitById(b.state, 1).hp = 0;
    tick(b);
    expect(unitById(b.state, 1).alive).toBe(false);
    while (b.state.tick < first.landTick) tick(b);
    const second = ofType(b.events, 'fire').filter((f) => f.gen === 1);
    expect(second).toHaveLength(1);
    expect(second[0]!.ownerId).toBe(1);
    expect(second[0]!.landTick).toBe(first.landTick + 20);
    while (b.state.tick < second[0]!.landTick) tick(b);
    const dmg = ofType(b.events, 'damage').filter((d) => d.targetId === 2 && d.sourceId === 1);
    expect(dmg).toHaveLength(2);
  });

  it('does not trigger on machine-gun shots', () => {
    // Patch 3 tiles away: inside the bomb minimum range, so the sparky uses its machine gun.
    const b = start(rulesWith(FUSE), [unit(1, 'A', 'sparky', 10, 10, [ref('still'), ref('fuse')]), unit(2, 'B', 'patch', 10, 13, [ref('still'), ref('fat')])], 1);
    stepToFire(b, 'mg');
    for (let i = 0; i < 30; i++) tick(b);
    expect(ofType(b.events, 'land').length).toBeGreaterThan(0);
    expect(ofType(b.events, 'fire').filter((f) => f.weapon === 'bomb')).toHaveLength(0);
    expect(ofType(b.events, 'fire').filter((f) => f.gen === 1)).toHaveLength(0);
  });
});

// ---- Homing ----------------------------------------------------------------------------------

const HOME: EffectDef = { id: 'home', hooks: homing({ weapon: 'missile', turnMilli: 80 }) };

/** Bruno (A, standing) against a zippy (B) that walks toward it. */
function missileDuel(targetEffects: EffectRef[], effectId = 'home'): UnitSetup[] {
  return [unit(1, 'A', 'bruno', 10, 6, [ref('still'), ref(effectId)]), unit(2, 'B', 'zippy', 10, 14, targetEffects)];
}

/** Expected landing point after one homing tick toward centre c with turn t. */
function bend(toX: number, toY: number, c: { x: number; y: number }, t: number): { x: number; y: number } {
  const dx = c.x - toX;
  const dy = c.y - toY;
  const d = isqrt(dx * dx + dy * dy);
  if (d === 0) return { x: toX, y: toY };
  if (d <= t) return { x: c.x, y: c.y };
  return { x: toX + divFloor(dx * t, d), y: toY + divFloor(dy * t, d) };
}

describe('homing', () => {
  it('bends missiles toward a target that is mid-step, at most turnMilli per tick, landTick unchanged', () => {
    const b = start(rulesWith(HOME), missileDuel([]), 1);
    const fires = stepToFire(b, 'missile');
    expect(fires.length).toBe(3);
    const landTicks = new Map(fires.map((f) => [f.projectileId, f.landTick]));
    let aims = 0;
    let bentTicks = 0;
    for (let i = 0; i < 12; i++) {
      const before = new Map(b.state.projectiles.map((p) => [p.id, { x: p.toX, y: p.toY }]));
      const ev = tick(b);
      const t = unitById(b.state, 2);
      const c = unitCenter(t);
      const aimEv = ofType(ev, 'aim');
      for (const [id, pt] of before) {
        const p = b.state.projectiles.find((x) => x.id === id);
        const landTick = landTicks.get(id)!;
        if (p === undefined) {
          // Landed this tick: no aim for a projectile that was already due.
          expect(landTick).toBeLessThanOrEqual(b.state.tick);
          continue;
        }
        expect(p.landTick).toBe(landTick);
        const exp = t.moveCost > 0 ? bend(pt.x, pt.y, c, 80) : pt;
        expect([p.toX, p.toY]).toEqual([exp.x, exp.y]);
        const moved = exp.x !== pt.x || exp.y !== pt.y;
        const e = aimEv.filter((a) => a.projectileId === id);
        expect(e).toHaveLength(moved ? 1 : 0);
        if (moved) {
          bentTicks++;
          aims++;
          expect(e[0]!.toMilliX).toBe(exp.x);
          expect(e[0]!.toMilliY).toBe(exp.y);
          expect(e[0]!.landTick).toBe(landTick);
          const step2 = (p.toX - pt.x) ** 2 + (p.toY - pt.y) ** 2;
          // divFloor on a negative component can add up to 1 millitile per axis.
          expect(Math.abs(p.toX - pt.x)).toBeLessThanOrEqual(80);
          expect(Math.abs(p.toY - pt.y)).toBeLessThanOrEqual(80);
          expect(isqrt(step2)).toBeLessThanOrEqual(81);
        }
      }
    }
    expect(aims).toBeGreaterThan(0);
    expect(bentTicks).toBe(aims);
  });

  it('does nothing against a standing target', () => {
    const b = start(rulesWith(HOME), missileDuel([ref('still')]), 1);
    const fires = stepToFire(b, 'missile');
    for (let i = 0; i < 12; i++) {
      for (const f of fires) {
        const p = b.state.projectiles.find((x) => x.id === f.projectileId);
        if (p !== undefined) expect([p.toX, p.toY]).toEqual([f.toMilliX, f.toMilliY]);
      }
      tick(b);
    }
    expect(ofType(b.events, 'aim')).toHaveLength(0);
  });

  it('snaps onto the target centre when it is within turnMilli', () => {
    const snap: EffectDef = { id: 'snap', hooks: homing({ weapon: 'missile', turnMilli: 100000 }) };
    const b = start(rulesWith(snap), missileDuel([], 'snap'), 1);
    const fires = stepToFire(b, 'missile');
    let checked = 0;
    for (let i = 0; i < 6; i++) {
      const ev = tick(b);
      const t = unitById(b.state, 2);
      if (t.moveCost <= 0) continue;
      const c = unitCenter(t);
      for (const f of fires) {
        const p = b.state.projectiles.find((x) => x.id === f.projectileId);
        if (p === undefined) continue;
        expect([p.toX, p.toY]).toEqual([c.x, c.y]);
        expect(p.landTick).toBe(f.landTick);
        checked++;
      }
      void ev;
    }
    expect(checked).toBeGreaterThan(0);
  });

  it('stops bending once the target is dead', () => {
    const b = start(rulesWith(HOME), missileDuel([]), 1);
    const fires = stepToFire(b, 'missile');
    // Let the first bend happen, then kill the target.
    tick(b);
    const t = unitById(b.state, 2);
    t.hp = 0;
    const before = new Map(b.state.projectiles.map((p) => [p.id, { x: p.toX, y: p.toY }]));
    const ev = tick(b);
    expect(unitById(b.state, 2).alive).toBe(false);
    expect(ofType(ev, 'aim')).toHaveLength(0);
    for (const f of fires) {
      const p = b.state.projectiles.find((x) => x.id === f.projectileId);
      if (p !== undefined) expect([p.toX, p.toY]).toEqual([before.get(f.projectileId)!.x, before.get(f.projectileId)!.y]);
    }
  });
});

// ---- Determinism -----------------------------------------------------------------------------

describe('determinism', () => {
  it('the same battle twice gives identical events and state hash', () => {
    const units = (): UnitSetup[] => [
      unit(1, 'A', 'boomer', 8, 4, [ref('cluster_shot')]),
      unit(2, 'A', 'boomer', 14, 4, [ref('barrage')]),
      unit(3, 'A', 'sparky', 20, 6, [ref('delayed_fuse')]),
      unit(4, 'A', 'bruno', 12, 8, [ref('homing')]),
      unit(5, 'B', 'zippy', 8, 14),
      unit(6, 'B', 'bruno', 14, 16),
      unit(7, 'B', 'stompy', 20, 18),
      unit(8, 'B', 'patch', 16, 20),
    ];
    const run = (): { events: SimEvent[]; hash: number; state: SimState } => {
      const { world, state, events } = createBattle({ map: flatMap(), roundSeed: 77, units: units(), maxTicks: 600 }, DEFAULT_RULES);
      const all = [...events];
      for (let i = 0; i < 400; i++) all.push(...step(world, state));
      return { events: all, hash: hashState(state), state };
    };
    const a = run();
    const c = run();
    expect(a.events).toEqual(c.events);
    expect(a.hash).toBe(c.hash);
    expect(ofType(a.events, 'fire').some((f) => f.gen === 1)).toBe(true);
    const r1 = simulate({ map: flatMap(), roundSeed: 77, units: units(), maxTicks: 600 }, DEFAULT_RULES);
    const r2 = simulate({ map: flatMap(), roundSeed: 77, units: units(), maxTicks: 600 }, DEFAULT_RULES);
    expect(r1.events).toEqual(r2.events);
    expect(r1.finalHash).toBe(r2.finalHash);
  });
});
