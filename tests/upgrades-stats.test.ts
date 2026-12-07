// Stat-only upgrades and the core mechanics behind them, through real battles (DEFAULT_RULES plus
// a few test-only effects). Hook-based upgrades (cluster_shot, hot_rounds, ...) are not tested here.
import { describe, expect, it } from 'vitest';
import { COMBAT } from '../src/data/combat';
import { UNITS } from '../src/data/units';
import { flightTicks, splashAmount } from '../src/sim/combat';
import { BP, mulBp } from '../src/sim/fixed';
import { DEFAULT_RULES } from '../src/sim/rules';
import { scriptedBattle } from '../src/sim/scenario';
import { createBattle, simulate, step } from '../src/sim/sim';
import { effectiveRange } from '../src/sim/vision';
import { UPGRADES } from '../src/data/upgrades';
import type { EffectDef, EffectRef, HeightMap, SimEvent, SimRules, SimState, Side, Stance, UnitKind, UnitSetup, UnitState } from '../src/sim/types';

// ---- helpers ---------------------------------------------------------------------------------

function flatMap(): HeightMap {
  return { width: 36, height: 24, heights: new Int8Array(36 * 24) };
}

const ref = (id: string, stacks = 1): EffectRef => ({ id, stacks });

function unit(id: number, side: Side, kind: UnitKind, x: number, y: number, effects: (string | EffectRef)[] = [], stance: Stance = 'balanced'): UnitSetup {
  return { id, side, kind, x, y, stance, effects: effects.map((e) => (typeof e === 'string' ? ref(e) : e)) };
}

const STILL: EffectDef = { id: 'still', mods: [{ stat: 'speed', addBp: -10000 }] };
const HOLDFIRE: EffectDef = {
  id: 'holdfire',
  hooks: {
    onFire: (_c, _s, _f, plan) => {
      plan.shots = [];
    },
  },
};
const NOSCATTER: EffectDef = { id: 'noscatter', mods: [{ stat: 'scatter', addBp: -10000 }] };
/** Test-only: the carrier takes `amount` damage at tick 0. */
const hurt = (amount: number): EffectDef => ({
  id: `hurt${amount}`,
  hooks: { onBattleStart: (ctx, self) => void ctx.damage({ sourceId: self.id, targetId: self.id, amount, weapon: 'effect' }) },
});
/** Test-only: the carrier takes 25 damage once, at tick 60 (a zippy: 31 -> 6, below 30%). */
const HURT_LATE: EffectDef = {
  id: 'hurt_late',
  periodTicks: 60,
  hooks: {
    onPeriodic: (ctx, self, fx) => {
      if (fx.counter !== 0) return;
      fx.counter = 1;
      ctx.damage({ sourceId: self.id, targetId: self.id, amount: 25, weapon: 'effect' });
    },
  },
};
/** Test-only: the carrier is stunned for 20 ticks from tick 0. */
const STUN_START: EffectDef = {
  id: 'stun_start',
  hooks: { onBattleStart: (ctx, self) => ctx.applyEffect(self.id, 'stunned', 1, 20) },
};

const RULES: SimRules = (() => {
  const effects: Record<string, EffectDef> = { ...DEFAULT_RULES.effects };
  for (const d of [STILL, HOLDFIRE, NOSCATTER, HURT_LATE, STUN_START, hurt(5), hurt(10), hurt(20), hurt(30), hurt(40)]) effects[d.id] = d;
  return { ...DEFAULT_RULES, effects };
})();

function ofType<T extends SimEvent['type']>(events: readonly SimEvent[], type: T): Extract<SimEvent, { type: T }>[] {
  return events.filter((e): e is Extract<SimEvent, { type: T }> => e.type === type);
}

function unitById(state: SimState, id: number): UnitState {
  const u = state.units.find((x) => x.id === id);
  if (u === undefined) throw new Error(`no unit ${id}`);
  return u;
}

interface Run {
  readonly world: ReturnType<typeof createBattle>['world'];
  readonly state: SimState;
  readonly events: SimEvent[];
}

function run(units: UnitSetup[], ticks: number, roundSeed = 1, map: HeightMap = flatMap()): Run {
  const { world, state, events } = createBattle({ map, roundSeed, units, maxTicks: 2000 }, RULES);
  const all = [...events];
  for (let i = 0; i < ticks && !state.ended; i++) all.push(...step(world, state));
  return { world, state, events: all };
}

const fires = (events: readonly SimEvent[], owner: number, weapon?: string) =>
  ofType(events, 'fire').filter((e) => e.ownerId === owner && (weapon === undefined || e.weapon === weapon));
const hits = (events: readonly SimEvent[], source: number, target: number, weapon?: string) =>
  ofType(events, 'damage').filter((e) => e.sourceId === source && e.targetId === target && (weapon === undefined || e.weapon === weapon));

/** The unit with id 1 (side A) with the given upgrades, facing a far pip; its battle-start state. */
function startOf(kind: UnitKind, effects: (string | EffectRef)[]): UnitState {
  const { state } = createBattle({ map: flatMap(), roundSeed: 1, units: [unit(1, 'A', kind, 4, 2, effects), unit(2, 'B', 'pip', 4, 20)] }, RULES);
  return unitById(state, 1);
}

// ---- 1. stats at battle start ----------------------------------------------------------------

describe('stat-only upgrades: stats at battle start', () => {
  it('hp_up: +20% max hp, and hp starts at the new max', () => {
    for (const kind of ['zippy', 'pip', 'bruno'] as const) {
      const base = UNITS[kind].maxHp;
      const up = Math.floor((base * 12000) / 10000);
      expect(startOf(kind, []).stats.maxHp).toBe(base);
      const u = startOf(kind, ['hp_up']);
      expect(u.stats.maxHp).toBe(up);
      expect(u.hp).toBe(up);
    }
  });
  it('damage_up: no damageBp stat mod any more (Bigger Guns is a hook: +15%, machine guns +1 flat)', () => {
    expect(startOf('zippy', []).stats.damageBp).toBe(10000);
    expect(startOf('zippy', ['damage_up']).stats.damageBp).toBe(10000);
  });
  it('speed_up: +30 millitiles per tick', () => {
    expect(startOf('zippy', ['speed_up']).stats.speed).toBe(350);
    expect(startOf('bruno', ['speed_up']).stats.speed).toBe(110);
  });
  it('range_up: range and sight +2', () => {
    const base = startOf('pip', []).stats;
    const u = startOf('pip', ['range_up']).stats;
    expect(base.range).toBe(6);
    expect(base.sight).toBe(8);
    expect(u.range).toBe(8);
    expect(u.sight).toBe(10);
  });
  it('damage_reduction: damageTakenBp 9000', () => {
    expect(startOf('pip', ['damage_reduction']).stats.damageTakenBp).toBe(9000);
  });
  it('quick_reflexes: evadeDelay halved (8 -> 4)', () => {
    expect(startOf('pip', []).stats.evadeDelay).toBe(COMBAT.evadeDelayTicks);
    expect(startOf('pip', ['quick_reflexes']).stats.evadeDelay).toBe(Math.floor(COMBAT.evadeDelayTicks / 2));
  });
  it('tough_plating: splashTakenBp 8500', () => {
    expect(startOf('pip', ['tough_plating']).stats.splashTakenBp).toBe(8500);
  });
  it('lead ranks 1, 2, 3: leadBp 2500, 5000, 7500', () => {
    expect(startOf('bruno', []).stats.leadBp).toBe(0);
    expect(startOf('bruno', [ref('lead', 1)]).stats.leadBp).toBe(2500);
    expect(startOf('bruno', [ref('lead', 2)]).stats.leadBp).toBe(5000);
    expect(startOf('bruno', [ref('lead', 3)]).stats.leadBp).toBe(7500);
  });
  it('faster_shells: flightBp 8000', () => {
    expect(startOf('boomer', ['faster_shells']).stats.flightBp).toBe(8000);
  });
  it('wide_blast and big_bang: splash +1000', () => {
    expect(startOf('boomer', []).stats.splash).toBe(2000);
    expect(startOf('boomer', ['wide_blast']).stats.splash).toBe(3000);
    expect(startOf('stompy', ['wide_blast']).stats.splash).toBe(3000);
    expect(startOf('sparky', []).stats.splash).toBe(2000);
    expect(startOf('sparky', ['big_bang']).stats.splash).toBe(3000);
  });
  it('quick_plant: plantTicks 10 -> 5', () => {
    expect(startOf('boomer', []).stats.plantTicks).toBe(10);
    expect(startOf('boomer', ['quick_plant']).stats.plantTicks).toBe(5);
  });
  it('spotter: highRange 2', () => {
    expect(startOf('boomer', []).stats.highRange).toBe(0);
    expect(startOf('boomer', ['spotter']).stats.highRange).toBe(2);
  });
  it('run_and_gun: moveFireBp 20000 -> 10000', () => {
    expect(startOf('sparky', []).stats.moveFireBp).toBe(20000);
    expect(startOf('sparky', ['run_and_gun']).stats.moveFireBp).toBe(10000);
  });
  it('extra_missile: salvo 4', () => {
    expect(startOf('bruno', []).stats.salvo).toBe(3);
    expect(startOf('bruno', ['extra_missile']).stats.salvo).toBe(4);
  });
  it('loud_horn: tauntRange 8', () => {
    expect(startOf('bruno', []).stats.tauntRange).toBe(6);
    expect(startOf('bruno', ['loud_horn']).stats.tauntRange).toBe(8);
  });
  it('hit_and_run: retreatHpBp 3000', () => {
    expect(startOf('zippy', []).stats.retreatHpBp).toBe(0);
    expect(startOf('zippy', ['hit_and_run']).stats.retreatHpBp).toBe(3000);
  });
  it('thick_bubble: shield 100', () => {
    expect(startOf('shelly', []).shield).toBe(60);
    const u = startOf('shelly', ['thick_bubble']);
    expect(u.shield).toBe(100);
    expect(u.stats.shield).toBe(100);
  });
  it('group_hug: healTargets 2; repair_bot: heal 3', () => {
    expect(startOf('patch', []).stats.healTargets).toBe(1);
    expect(startOf('patch', ['group_hug']).stats.healTargets).toBe(2);
    expect(startOf('patch', []).stats.heal).toBe(2);
    expect(startOf('patch', ['repair_bot']).stats.heal).toBe(3);
  });
});

describe('percentages are additive', () => {
  it('hp_up plus wrecked: floor(maxHp * (10000 + 2000 - 2000) / 10000)', () => {
    for (const kind of ['pip', 'bruno', 'stompy'] as const) {
      const base = UNITS[kind].maxHp;
      const u = startOf(kind, ['wrecked', 'hp_up']);
      expect(u.stats.maxHp).toBe(Math.floor((base * (10000 + 2000 - 2000)) / 10000));
      expect(u.hp).toBe(u.stats.maxHp);
    }
    // multiplied it would be floor(floor(56 * 1.2) * 0.8) = 53; added it is 56
    expect(startOf('pip', ['wrecked', 'hp_up']).stats.maxHp).toBe(UNITS.pip.maxHp);
  });
  it('damage_up plus wrecked: damageBp 11000 (Bigger Guns acts through its hook, not the stat)', () => {
    expect(startOf('pip', ['wrecked', 'damage_up']).stats.damageBp).toBe(11000);
    expect(startOf('pip', ['damage_up', 'wrecked']).stats.damageBp).toBe(11000);
  });
  it('damage_reduction plus wrecked: damageTakenBp 10500', () => {
    expect(startOf('pip', ['wrecked', 'damage_reduction']).stats.damageTakenBp).toBe(10500);
  });
});

// ---- 2. behaviour ----------------------------------------------------------------------------

describe('damage_up', () => {
  it('gives MG bullets +1 flat before the multipliers (Pip: 4 -> 5; with wrecked floor(5 * 1.1) = 5)', () => {
    const expected = (base: number, dealt: number) => Math.max(1, Math.floor((Math.floor((base * dealt) / BP) * BP) / BP));
    const dmg = (fx: string[]): number[] => {
      const { events } = run([unit(1, 'A', 'pip', 10, 8, ['still', ...fx]), unit(2, 'B', 'patch', 10, 12, ['still'])], 40);
      return hits(events, 1, 2, 'mg').map((e) => e.amount);
    };
    const plain = dmg([]);
    expect(plain.length).toBeGreaterThan(3);
    expect(new Set(plain)).toEqual(new Set([4]));
    const both = dmg(['damage_up', 'wrecked']);
    expect(both.length).toBeGreaterThan(3);
    expect(new Set(both)).toEqual(new Set([expected(4 + 1, 11000)]));
    expect(expected(4 + 1, 11000)).toBe(5);
    // damage_up alone: 4 + 1, not floor(4 * 1.15) = 4
    expect(new Set(dmg(['damage_up']))).toEqual(new Set([5]));
  });
  it('raises missile damage: a Bruno missile at the blast centre does floor(8 * 1.15) = 9 instead of 8', () => {
    const dmg = (fx: string[]): number[] => {
      const { events } = run(
        [unit(1, 'A', 'bruno', 10, 6, ['still', 'noscatter', ...fx]), unit(2, 'B', 'patch', 10, 12, ['still'])],
        60,
      );
      return hits(events, 1, 2, 'missile').map((e) => e.amount);
    };
    const plain = dmg([]);
    const up = dmg(['damage_up']);
    expect(plain.length).toBeGreaterThan(0);
    expect(up.length).toBe(plain.length);
    expect(Math.max(...plain)).toBe(8);
    expect(Math.max(...up)).toBe(9);
  });
});

describe('extra_missile', () => {
  it('Bruno emits 4 missile fire events per salvo instead of 3', () => {
    const salvos = (fx: string[]): number[] => {
      const { events } = run([unit(1, 'A', 'bruno', 10, 6, ['still', ...fx]), unit(2, 'B', 'patch', 10, 12, ['still'])], 100);
      const perTick = new Map<number, number>();
      for (const f of fires(events, 1, 'missile')) perTick.set(f.tick, (perTick.get(f.tick) ?? 0) + 1);
      return [...perTick.values()];
    };
    const plain = salvos([]);
    const up = salvos(['extra_missile']);
    expect(plain.length).toBeGreaterThanOrEqual(2);
    expect(up.length).toBeGreaterThanOrEqual(2);
    expect(new Set(plain)).toEqual(new Set([3]));
    expect(new Set(up)).toEqual(new Set([4]));
  });
});

describe('faster_shells', () => {
  it('shortens the flight of a Boomer shell to mulBp(normal, 8000)', () => {
    const flight = (fx: string[]): number => {
      const { events } = run([unit(1, 'A', 'boomer', 10, 2, ['still', ...fx]), unit(2, 'B', 'stompy', 10, 12, ['still', 'holdfire'])], 40);
      const f = fires(events, 1, 'artillery')[0]!;
      return f.landTick - f.tick;
    };
    const w = DEFAULT_RULES.weapons.artillery;
    // centre to centre: 10 tiles
    const normal = flightTicks(w, 10000, 16, BP);
    const fast = flightTicks(w, 10000, 16, 8000);
    expect(flight([])).toBe(normal);
    expect(flight(['faster_shells'])).toBe(fast);
    expect(fast).toBe(mulBp(normal, 8000));
    expect(fast).toBeLessThan(normal);
  });
});

describe('quick_plant', () => {
  it('a still Boomer fires its first shell at tick 5 instead of tick 10', () => {
    const first = (fx: string[]): number => {
      const { events } = run([unit(1, 'A', 'boomer', 10, 10, ['still', ...fx]), unit(2, 'B', 'patch', 10, 17, ['still'])], 30);
      return fires(events, 1, 'artillery')[0]!.tick;
    };
    expect(first([])).toBe(10);
    expect(first(['quick_plant'])).toBe(5);
  });
});

describe('wide_blast', () => {
  it('hits a unit 2.2 tiles from the landing point that the normal blast misses', () => {
    // Shell lands exactly on unit 2's centre (11000, 13000). Unit 3's centre is (13000, 14000): 2236 away.
    // Both have the same blast clump value either way, so the Boomer always aims at unit 2 (nearer).
    const scene = (fx: string[]) =>
      run(
        [
          unit(1, 'A', 'boomer', 10, 2, ['still', 'noscatter', ...fx]),
          unit(2, 'B', 'bruno', 10, 12, ['still', 'holdfire']),
          unit(3, 'B', 'bruno', 12, 13, ['still', 'holdfire']),
        ],
        50,
        3,
      );
    const without = scene([]);
    const shot = fires(without.events, 1, 'artillery')[0]!;
    expect(shot.targetId).toBe(2);
    expect(shot.toMilliX).toBe(11000);
    expect(shot.toMilliY).toBe(13000);
    expect(hits(without.events, 1, 2, 'artillery')).toHaveLength(1);
    expect(hits(without.events, 1, 3, 'artillery')).toHaveLength(0);

    const wide = scene(['wide_blast']);
    const wshot = fires(wide.events, 1, 'artillery')[0]!;
    expect(wshot.targetId).toBe(2);
    expect(wshot.splashRadiusMilli).toBe(3000);
    const edge = hits(wide.events, 1, 3, 'artillery');
    expect(edge).toHaveLength(1);
    expect(edge[0]!.amount).toBeGreaterThan(0);
    expect(edge[0]!.amount).toBe(splashAmount(70, 2236, 3000, DEFAULT_RULES.tuning.splashEdgeBp) - 2);
    expect(edge[0]!.amount).toBeLessThan(hits(wide.events, 1, 2, 'artillery')[0]!.amount);
  });
});

describe('thick_bubble', () => {
  it('the bubble absorbs 100 (not 60) of machine-gun hits before it drops', () => {
    const absorbed = (fx: string[]): { total: number; left: number } => {
      const { events } = run(
        [
          unit(1, 'A', 'zippy', 12, 9, ['still']),
          unit(2, 'B', 'shelly', 10, 12, ['still', 'holdfire', ...fx]),
          unit(3, 'B', 'pip', 12, 12, ['still', 'holdfire']),
        ],
        160,
      );
      const s = ofType(events, 'shield').filter((e) => e.targetId === 3);
      return { total: s.reduce((a, e) => a + e.absorbed, 0), left: s[s.length - 1]!.shield };
    };
    expect(absorbed([])).toEqual({ total: 60, left: 0 });
    expect(absorbed(['thick_bubble'])).toEqual({ total: 100, left: 0 });
  });
});

// ---- 3. spotter ------------------------------------------------------------------------------

describe('spotter', () => {
  const tuning = DEFAULT_RULES.tuning;
  it('effectiveRange adds highRange only when the shooter is higher', () => {
    expect(effectiveRange(tuning, 16, 0, 0, 2)).toBe(16);
    expect(effectiveRange(tuning, 16, 0, 2, 2)).toBe(16);
    expect(effectiveRange(tuning, 16, 1, 0, 0)).toBe(18);
    expect(effectiveRange(tuning, 16, 1, 0, 2)).toBe(20);
    expect(effectiveRange(tuning, 16, 2, 0, 0)).toBe(20);
    expect(effectiveRange(tuning, 16, 2, 0, 2)).toBe(22);
  });

  /** A boomer on a height-2 plateau (tiles x 10..11, y 0..1) and a patch on the flat 21 tiles away. */
  function plateau(): HeightMap {
    const m = flatMap();
    for (const y of [0, 1]) for (const x of [10, 11]) m.heights[y * m.width + x] = 2;
    return m;
  }
  const plateauRun = (fx: string[]): Run =>
    run([unit(1, 'A', 'boomer', 10, 0, ['still', ...fx]), unit(2, 'B', 'patch', 10, 21, ['still'])], 60, 1, plateau());

  it('a plateau Boomer with spotter attacks a target 21 tiles away that it cannot reach without it (16 + 4 = 20)', () => {
    expect(fires(plateauRun([]).events, 1, 'artillery')).toHaveLength(0);
    const sp = plateauRun(['spotter']);
    expect(fires(sp.events, 1, 'artillery').length).toBeGreaterThan(0);
    expect(fires(sp.events, 1, 'artillery')[0]!.targetId).toBe(2);
  });
  it('on flat ground spotter changes nothing', () => {
    // 15 tiles (in range) and 17 tiles (out of range): identical events with and without.
    for (const dy of [15, 17]) {
      const scene = (fx: string[]) => run([unit(1, 'A', 'boomer', 10, 2, ['still', ...fx]), unit(2, 'B', 'patch', 10, 2 + dy, ['still'])], 60).events;
      const a = scene([]);
      const b = scene(['spotter']);
      expect(b).toEqual(a);
      expect(fires(a, 1, 'artillery').length > 0).toBe(dy === 15);
    }
  });
});

// ---- 4. hit_and_run --------------------------------------------------------------------------

describe('hit_and_run', () => {
  const cheb = (u: UnitState) => Math.max(Math.abs(u.x - u.homeX), Math.abs(u.y - u.homeY));

  it('a zippy below 30% hp walks back to within 1 tile of its starting block and holds there', () => {
    // Home (10, 8); the patch at (10, 16) is 8 tiles away, so the zippy advances to about y 12, then is hurt at tick 60.
    const { state, events, world } = run(
      [unit(1, 'A', 'zippy', 10, 8, ['hit_and_run', 'hurt_late']), unit(2, 'B', 'patch', 10, 16, ['still'])],
      59,
    );
    const u = unitById(state, 1);
    expect(u.hp).toBe(UNITS.zippy.maxHp);
    expect(cheb(u)).toBeGreaterThan(1);
    for (let i = 0; i < 100; i++) events.push(...step(world, state));
    expect(u.hp).toBe(UNITS.zippy.maxHp - 25);
    expect(cheb(u)).toBeLessThanOrEqual(1);
    const at = [u.x, u.y];
    expect(u.moveCost).toBe(0);
    for (let i = 0; i < 60; i++) step(world, state);
    expect([u.x, u.y]).toEqual(at);
    expect(u.moveCost).toBe(0);
  });

  it('without the upgrade the same zippy stays where it was engaged', () => {
    const { state, world } = run([unit(1, 'A', 'zippy', 10, 8, ['hurt_late']), unit(2, 'B', 'patch', 10, 16, ['still'])], 160);
    void world;
    expect(unitById(state, 1).hp).toBe(UNITS.zippy.maxHp - 25);
    expect(cheb(unitById(state, 1))).toBeGreaterThan(1);
  });

  it('above 30% it behaves exactly like a zippy without the upgrade', () => {
    const scene = (fx: string[]) => run([unit(1, 'A', 'zippy', 10, 8, fx), unit(2, 'B', 'patch', 10, 16, ['still'])], 100).events;
    expect(scene(['hit_and_run'])).toEqual(scene([]));
  });

  it('it still fires while retreating if an enemy is in range', () => {
    // range_up (range 6) keeps the patch in range for the first steps of the walk home.
    const { state, world } = run(
      [unit(1, 'A', 'zippy', 10, 8, ['range_up', 'hit_and_run', 'hurt_late']), unit(2, 'B', 'patch', 10, 16, ['still'])],
      59,
    );
    const u = unitById(state, 1);
    let firedWhileRetreating = 0;
    for (let i = 0; i < 40; i++) {
      const ev = step(world, state);
      if (u.hp * BP < u.stats.maxHp * 3000 && u.moveCost > 0 && fires(ev, 1).length > 0) firedWhileRetreating++;
    }
    expect(u.hp).toBe(UNITS.zippy.maxHp - 25);
    expect(firedWhileRetreating).toBeGreaterThan(0);
  });
});

// ---- 5. patch --------------------------------------------------------------------------------

describe('group_hug and repair_bot', () => {
  const healScene = (patchFx: string[], allyFx: string[][]): SimEvent[] =>
    run(
      [
        unit(1, 'A', 'patch', 10, 10, ['still', ...patchFx]),
        unit(2, 'A', 'zippy', 10, 7, ['still', ...(allyFx[0] ?? [])]),
        unit(3, 'A', 'pip', 13, 10, ['still', ...(allyFx[1] ?? [])]),
        unit(4, 'B', 'patch', 30, 20, ['still']),
      ],
      35,
    ).events;
  const groups = (events: SimEvent[]) => {
    const m = new Map<number, { targetId: number; amount: number }[]>();
    for (const h of ofType(events, 'heal').filter((e) => e.sourceId === 1)) {
      m.set(h.tick, [...(m.get(h.tick) ?? []), { targetId: h.targetId, amount: h.amount }]);
    }
    return m;
  };

  it('with two damaged allies in range a Patch heals both in the same tick, the most damaged first', () => {
    const g = groups(healScene(['group_hug'], [['hurt10'], ['hurt5']])); // zippy 15/25, pip 40/45
    const first = [...g.entries()][0]!;
    expect(first[1].map((x) => x.targetId)).toEqual([2, 3]);
    expect(first[1].map((x) => x.amount)).toEqual([2, 2]);
    for (const [, list] of g) expect(new Set(list.map((x) => x.targetId)).size).toBe(list.length);
    // swap the damage: the order follows the damage
    const g2 = groups(healScene(['group_hug'], [['hurt5'], ['hurt30']])); // zippy 20/25 (80%), pip 15/45 (33%)
    expect([...g2.entries()][0]![1].map((x) => x.targetId)).toEqual([3, 2]);
  });
  it('with one damaged ally only one heal event per pulse', () => {
    const g = groups(healScene(['group_hug'], [['hurt10'], []]));
    expect(g.size).toBeGreaterThan(0);
    for (const [, list] of g) expect(list.map((x) => x.targetId)).toEqual([2]);
  });
  it('without the upgrade one heal per pulse, on the most damaged ally', () => {
    const g = groups(healScene([], [['hurt10'], ['hurt5']]));
    expect(g.size).toBeGreaterThan(0);
    for (const [, list] of g) expect(list).toHaveLength(1);
    expect([...g.entries()][0]![1][0]!.targetId).toBe(2);
  });
  it('repair_bot heals 3 per pulse instead of 2, every 10 ticks', () => {
    const amounts = (fx: string[]) => {
      const { events } = run(
        [unit(1, 'A', 'patch', 10, 10, ['still', ...fx]), unit(2, 'A', 'bruno', 10, 7, ['still', 'hurt40']), unit(3, 'B', 'patch', 30, 20, ['still'])],
        60,
      );
      return ofType(events, 'heal').filter((e) => e.sourceId === 1);
    };
    const plain = amounts([]);
    const rb = amounts(['repair_bot']);
    expect(plain.length).toBeGreaterThanOrEqual(5);
    expect(new Set(plain.map((h) => h.amount))).toEqual(new Set([2]));
    expect(rb.length).toBe(plain.length);
    expect(new Set(rb.map((h) => h.amount))).toEqual(new Set([3]));
    for (let i = 1; i < rb.length; i++) expect(rb[i]!.tick - rb[i - 1]!.tick).toBe(10);
  });
});

// ---- 6. stun gate ----------------------------------------------------------------------------

describe('stun gate', () => {
  it('a stunned zippy fires nothing for ticks 1..19 and fires at tick 20', () => {
    const { events } = run([unit(1, 'A', 'zippy', 10, 10, ['still', 'stun_start']), unit(2, 'B', 'patch', 10, 13, ['still'])], 40);
    const ticks = fires(events, 1).map((e) => e.tick);
    expect(ticks.length).toBeGreaterThan(0);
    expect(ticks[0]).toBe(20);
    // the same zippy without the stun fires at tick 1
    const free = run([unit(1, 'A', 'zippy', 10, 10, ['still']), unit(2, 'B', 'patch', 10, 13, ['still'])], 40).events;
    expect(fires(free, 1)[0]!.tick).toBeLessThan(20);
  });
  it('a stunned zippy starts no step for ticks 1..19 and moves from tick 20', () => {
    const { events } = run([unit(1, 'A', 'zippy', 10, 2, ['stun_start']), unit(2, 'B', 'patch', 10, 20, ['still'])], 40);
    const moves = ofType(events, 'move').filter((e) => e.id === 1).map((e) => e.tick);
    expect(moves.length).toBeGreaterThan(0);
    expect(moves[0]).toBe(20);
    const free = run([unit(1, 'A', 'zippy', 10, 2), unit(2, 'B', 'patch', 10, 20, ['still'])], 40).events;
    expect(ofType(free, 'move').filter((e) => e.id === 1)[0]!.tick).toBeLessThan(20);
  });
  it('a stunned Patch does not heal until tick 20', () => {
    const { events } = run(
      [unit(1, 'A', 'patch', 10, 10, ['still', 'stun_start']), unit(2, 'A', 'bruno', 10, 7, ['still', 'hurt40']), unit(3, 'B', 'patch', 30, 20, ['still'])],
      40,
    );
    const heals = ofType(events, 'heal').filter((e) => e.sourceId === 1).map((e) => e.tick);
    expect(heals.length).toBeGreaterThan(0);
    expect(heals[0]).toBe(20);
  });
});

// ---- 7. scriptedBattle with upgrades ---------------------------------------------------------

describe('scriptedBattle with upgrades', () => {
  const seeds = Array.from({ length: 60 }, (_, i) => i + 1);
  const order = new Map(UPGRADES.map((u, i) => [u.id, i]));

  it('is deterministic', () => {
    for (const s of seeds) expect(scriptedBattle(s, { upgrades: true })).toEqual(scriptedBattle(s, { upgrades: true }));
  });
  it('has the same units, positions and stances as without the option; only the effects grow', () => {
    for (const s of seeds) {
      const a = scriptedBattle(s);
      const b = scriptedBattle(s, { upgrades: true });
      expect(b.map).toEqual(a.map);
      expect(b.roundSeed).toBe(a.roundSeed);
      expect(b.units.length).toBe(a.units.length);
      for (let i = 0; i < a.units.length; i++) {
        const ua = a.units[i]!;
        const ub = b.units[i]!;
        expect([ub.id, ub.side, ub.kind, ub.x, ub.y, ub.stance]).toEqual([ua.id, ua.side, ua.kind, ua.x, ua.y, ua.stance]);
        expect(ub.effects.slice(0, ua.effects.length)).toEqual(ua.effects);
      }
    }
  });
  it('every unit upgrade list is legal and in table order', () => {
    for (const s of seeds) {
      const input = scriptedBattle(s, { upgrades: true });
      expect(() => createBattle(input, DEFAULT_RULES), `seed ${s}`).not.toThrow();
      for (const u of input.units) {
        const ups = u.effects.filter((e) => e.id !== 'wrecked');
        const idx = ups.map((e) => order.get(e.id));
        for (const i of idx) expect(i, `seed ${s} unit ${u.id}`).toBeDefined();
        for (let i = 1; i < idx.length; i++) expect(idx[i]!, `seed ${s} unit ${u.id}`).toBeGreaterThan(idx[i - 1]!);
        if (u.effects.some((e) => e.id === 'wrecked')) expect(u.effects[0]!.id).toBe('wrecked');
      }
    }
  });
  it('at least half of the units have one or more upgrades', () => {
    let total = 0;
    let withUp = 0;
    for (const s of seeds) {
      for (const u of scriptedBattle(s, { upgrades: true }).units) {
        total++;
        if (u.effects.some((e) => e.id !== 'wrecked')) withUp++;
      }
    }
    expect(withUp * 2).toBeGreaterThanOrEqual(total);
  });
  it('simulate() of seeds 1..5 with upgrades twice gives identical hashes and events', () => {
    for (const s of [1, 2, 3, 4, 5]) {
      const a = simulate(scriptedBattle(s, { upgrades: true }));
      const b = simulate(scriptedBattle(s, { upgrades: true }));
      expect(b.finalHash).toBe(a.finalHash);
      expect(b.events).toEqual(a.events);
    }
  });
});
