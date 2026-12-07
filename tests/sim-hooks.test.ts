import { describe, expect, it } from 'vitest';
import { COMBAT } from '../src/data/combat';
import { UNITS } from '../src/data/units';
import { hashState } from '../src/sim/hash';
import { DEFAULT_RULES } from '../src/sim/rules';
import { createBattle, simulate, step } from '../src/sim/sim';
import type {
  DamageSpec,
  EffectDef,
  EffectRef,
  HeightMap,
  Hit,
  SimEvent,
  SimRules,
  SimState,
  Side,
  UnitKind,
  UnitSetup,
  UnitState,
} from '../src/sim/types';

/** Base max HP of the zippy and the bruno, read from the data. */
const ZH = UNITS.zippy.maxHp;
const BH = UNITS.bruno.maxHp;

// ---- helpers ---------------------------------------------------------------------------------

function flatMap(): HeightMap {
  return { width: 36, height: 24, heights: new Int8Array(36 * 24) };
}

function unit(id: number, side: Side, kind: UnitKind, x: number, y: number, effects: EffectRef[] = []): UnitSetup {
  return { id, side, kind, x, y, stance: 'balanced', effects };
}

const ref = (id: string, stacks = 1): EffectRef => ({ id, stacks });

const STILL: EffectDef = { id: 'still', mods: [{ stat: 'speed', addBp: -10000 }] };

function rulesWith(...defs: EffectDef[]): SimRules {
  const effects: Record<string, EffectDef> = { ...DEFAULT_RULES.effects, still: STILL };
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

/** Runs ticks, returning every event (tick 0 included). */
function runTicks(rules: SimRules, units: UnitSetup[], ticks: number, roundSeed = 1): { world: ReturnType<typeof createBattle>['world']; state: SimState; events: SimEvent[] } {
  const { world, state, events } = createBattle({ map: flatMap(), roundSeed, units, maxTicks: 5000 }, rules);
  const all = [...events];
  for (let i = 0; i < ticks; i++) all.push(...step(world, state));
  return { world, state, events: all };
}

/** Two stationary-able units: A zippy id 1 at (4,2), B bruno id 2 at (4,20). */
function pair(aFx: EffectRef[] = [], bFx: EffectRef[] = [], b: UnitKind = 'bruno', a: UnitKind = 'zippy'): UnitSetup[] {
  return [unit(1, 'A', a, 4, 2, aFx), unit(2, 'B', b, 4, 20, bFx)];
}

function statsOf(rules: SimRules, units: UnitSetup[], id = 1): UnitState['stats'] {
  return unitById(createBattle({ map: flatMap(), roundSeed: 1, units }, rules).state, id).stats;
}

// ---- 1. stat mods ----------------------------------------------------------------------------

describe('stat mods', () => {
  const e1: EffectDef = { id: 'e1', mods: [{ stat: 'maxHp', addBp: 1000, add: 3 }], maxStacks: 3 };
  const e2: EffectDef = { id: 'e2', mods: [{ stat: 'maxHp', addBp: 2000 }] };
  const rules = rulesWith(e1, e2);

  it('floor(base * (10000 + addBp) / 10000) + add', () => {
    // zippy maxHp (31): floor(31 * 1.1) + 3
    expect(statsOf(rules, pair([ref('e1')])).maxHp).toBe(Math.floor((ZH * 11) / 10) + 3);
  });
  it('percentages of two effects add, they are not multiplied', () => {
    // ZH * (1 + 0.1 + 0.2), floored, + 3; multiplied it would be floor(floor(ZH * 1.1) * 1.2) + 3
    expect(statsOf(rules, pair([ref('e1'), ref('e2')])).maxHp).toBe(Math.floor((ZH * 13) / 10) + 3);
    expect(statsOf(rules, pair([ref('e2'), ref('e1')])).maxHp).toBe(Math.floor((ZH * 13) / 10) + 3);
  });
  it('stacks multiply both the percentage and the flat part', () => {
    expect(statsOf(rules, pair([ref('e1', 2)])).maxHp).toBe(Math.floor((ZH * 12) / 10) + 6); // floor(ZH*1.2), +3*2
    expect(statsOf(rules, pair([ref('e1', 3)])).maxHp).toBe(Math.floor((ZH * 13) / 10) + 9); // floor(ZH*1.3), +3*3
  });
  it('maxStacks caps: runtime applyEffect beyond the cap keeps the cap; the input may not exceed it', () => {
    expect(() => createBattle({ map: flatMap(), roundSeed: 1, units: pair([ref('e1', 4)]) }, rules)).toThrow();
    const grower: EffectDef = {
      id: 'grower',
      hooks: { onBattleStart: (ctx, self) => ctx.applyEffect(self.id, 'e1', 5) },
    };
    const r = rulesWith(e1, grower);
    const { state } = createBattle({ map: flatMap(), roundSeed: 1, units: pair([ref('grower')]) }, r);
    const fx = unitById(state, 1).effects.find((f) => f.id === 'e1')!;
    expect(fx.stacks).toBe(3);
    expect(unitById(state, 1).stats.maxHp).toBe(Math.floor((ZH * 13) / 10) + 9);
  });
  it('stats cannot go below 0, maxHp not below 1', () => {
    const crush: EffectDef = {
      id: 'crush',
      mods: [
        { stat: 'maxHp', addBp: -10000, add: -50 },
        { stat: 'armour', add: -5 },
        { stat: 'speed', addBp: -20000 },
        { stat: 'range', add: -100 },
        { stat: 'damageBp', addBp: -30000 },
      ],
    };
    const s = statsOf(rulesWith(crush), pair([ref('crush')]));
    expect(s.maxHp).toBe(1);
    expect(s.armour).toBe(0);
    expect(s.speed).toBe(0);
    expect(s.range).toBe(0);
    expect(s.damageBp).toBe(0);
    const { state } = createBattle({ map: flatMap(), roundSeed: 1, units: pair([ref('crush')]) }, rulesWith(crush));
    expect(unitById(state, 1).hp).toBe(1);
  });
  it('mods apply to every stat key from the base values', () => {
    const all: EffectDef = {
      id: 'all',
      mods: [
        { stat: 'armour', add: 2 },
        { stat: 'speed', add: 100 },
        { stat: 'range', add: 1 },
        { stat: 'sight', add: 3 },
        { stat: 'damageTakenBp', addBp: -2000 },
        { stat: 'splashTakenBp', addBp: 5000 },
      ],
    };
    const s = statsOf(rulesWith(all), pair([ref('all')]));
    // Zippy base (src/sim/effects.ts baseStats): MG, so salvo 1, no splash/scatter/plant/lead, moves and fires
    // at full rate, evadeDelay = COMBAT.evadeDelayTicks, no taunt, shield or heal.
    expect(s).toEqual({
      maxHp: ZH,
      armour: 2,
      speed: 420,
      range: 5,
      sight: 9,
      damageBp: 10000,
      damageTakenBp: 8000,
      splashTakenBp: 15000,
      salvo: 1,
      flightBp: 10000,
      splash: 0,
      scatter: 0,
      plantTicks: 0,
      leadBp: 0,
      moveFireBp: 10000,
      evadeDelay: COMBAT.evadeDelayTicks,
      tauntRange: 0,
      shield: 0,
      heal: 0,
      healTargets: 0,
      highRange: 0,
      retreatHpBp: 0,
      stun: 0,
    });
  });
  it('a +speed effect makes a unit arrive sooner', () => {
    const fast: EffectDef = { id: 'fast', mods: [{ stat: 'speed', add: 160 }] };
    const r = rulesWith(fast);
    const arrive = (fx: EffectRef[]): number => {
      const { events } = runTicks(r, [unit(1, 'A', 'zippy', 4, 2, fx), unit(2, 'B', 'patch', 4, 22, [ref('still')])], 1);
      return ofType(events, 'move').find((m) => m.id === 1)!.arriveTick;
    };
    expect(arrive([])).toBe(1 + 4); // ceil(1000 / 320)
    expect(arrive([ref('fast')])).toBe(1 + 3); // ceil(1000 / 480)
  });
  it('a +range effect makes a unit stop further away', () => {
    const far: EffectDef = { id: 'far', mods: [{ stat: 'range', add: 3 }] };
    const r = rulesWith(far);
    const stopY = (fx: EffectRef[]): number => {
      const { state } = runTicks(r, [unit(1, 'A', 'zippy', 10, 2, fx), unit(2, 'B', 'patch', 10, 22, [ref('still')])], 120);
      return unitById(state, 1).y;
    };
    expect(stopY([])).toBe(22 - 4);
    expect(stopY([ref('far')])).toBe(22 - 7);
  });
});

// ---- 2. onBattleStart ------------------------------------------------------------------------

describe('onBattleStart', () => {
  it('runs once per carrying unit, in ascending unit id, effects in list order', () => {
    const log: string[] = [];
    const mk = (id: string): EffectDef => ({ id, hooks: { onBattleStart: (_c, self) => void log.push(`${self.id}:${id}`) } });
    const rules = rulesWith(mk('p'), mk('q'));
    const units = [
      unit(3, 'A', 'zippy', 4, 2, [ref('p'), ref('q')]),
      unit(1, 'B', 'zippy', 4, 20, [ref('q'), ref('p')]),
      unit(2, 'A', 'pip', 10, 2, [ref('q')]),
      unit(4, 'B', 'pip', 10, 20),
    ];
    const { state } = runTicks(rules, units, 25);
    expect(state.tick).toBe(25);
    expect(log).toEqual(['1:q', '1:p', '2:q', '3:p', '3:q']);
  });
  it('runs after all units have spawned (the spawn events come first)', () => {
    let spawnedSeen = 0;
    const rules = rulesWith({ id: 'peek', hooks: { onBattleStart: (ctx) => void (spawnedSeen = ctx.state.units.length) } });
    createBattle({ map: flatMap(), roundSeed: 1, units: pair([ref('peek')]) }, rules);
    expect(spawnedSeen).toBe(2);
  });
});

// ---- 3. onPeriodic ---------------------------------------------------------------------------

describe('onPeriodic', () => {
  it('fires every periodTicks ticks: 10, 20, 30 ...', () => {
    const ticks: number[] = [];
    const rules = rulesWith({ id: 'pulse', periodTicks: 10, hooks: { onPeriodic: (ctx) => void ticks.push(ctx.state.tick) } });
    runTicks(rules, pair([ref('pulse')]), 45);
    expect(ticks).toEqual([10, 20, 30, 40]);
  });
  it('sets nextAt from the apply time and advances it by the period', () => {
    const rules = rulesWith({ id: 'pulse', periodTicks: 10, hooks: { onPeriodic: () => undefined } });
    const { world, state } = createBattle({ map: flatMap(), roundSeed: 1, units: pair([ref('pulse')]) }, rules);
    expect(unitById(state, 1).effects[0]!.nextAt).toBe(10);
    for (let i = 0; i < 10; i++) step(world, state);
    expect(unitById(state, 1).effects[0]!.nextAt).toBe(20);
  });
  it('fx.counter written by a hook persists in state and changes the hash', () => {
    let write = true;
    const rules = rulesWith({
      id: 'pulse',
      periodTicks: 10,
      hooks: { onPeriodic: (_c, _s, fx) => void (write && fx.counter++) },
    });
    const input = { map: flatMap(), roundSeed: 1, units: pair([ref('pulse')]), maxTicks: 35 };
    write = true;
    const a = simulate(input, rules);
    expect(unitById(a.finalState, 1).effects[0]!.counter).toBe(3);
    write = false;
    const b = simulate(input, rules);
    expect(unitById(b.finalState, 1).effects[0]!.counter).toBe(0);
    expect(a.finalHash).not.toBe(b.finalHash);
  });
});

// ---- 4. timed effects ------------------------------------------------------------------------

describe('timed effects', () => {
  function slowRules(maxApplies: number, log: number[]): SimRules {
    let applied = 0;
    const slow: EffectDef = {
      id: 'slow',
      maxStacks: 2,
      mods: [{ stat: 'speed', addBp: -3000 }],
      hooks: { onExpire: (ctx) => void log.push(ctx.state.tick) },
    };
    const caster: EffectDef = {
      id: 'caster',
      periodTicks: 10,
      hooks: {
        onPeriodic: (ctx) => {
          if (applied < maxApplies) {
            applied++;
            ctx.applyEffect(2, 'slow', 1, 15);
          }
        },
      },
    };
    return rulesWith(slow, caster);
  }
  const units = (): UnitSetup[] => [unit(1, 'A', 'zippy', 4, 2, [ref('caster'), ref('still')]), unit(2, 'B', 'pip', 4, 20)];
  const slowOf = (s: SimState): ReturnType<typeof unitById>['effects'][number] | undefined => unitById(s, 2).effects.find((f) => f.id === 'slow');

  it('apply at tick t gives expiresAt t + 15; removal happens in the EFFECTS phase of t + 15 with onExpire and an event', () => {
    const log: number[] = [];
    const { world, state } = createBattle({ map: flatMap(), roundSeed: 1, units: units(), maxTicks: 500 }, slowRules(1, log));
    const events: SimEvent[] = [];
    const baseSpeed = unitById(state, 2).stats.speed;
    for (let i = 0; i < 9; i++) step(world, state);
    expect(slowOf(state)).toBeUndefined();
    events.push(...step(world, state)); // tick 10
    const applied = ofType(events, 'effect');
    expect(applied).toEqual([{ type: 'effect', tick: 10, id: 2, effectId: 'slow', stacks: 1, change: 'applied' }]);
    expect(slowOf(state)!.expiresAt).toBe(25);
    expect(slowOf(state)!.appliedTick).toBe(10);
    expect(unitById(state, 2).stats.speed).toBe(Math.floor((baseSpeed * 7000) / 10000));
    for (let i = 11; i <= 24; i++) step(world, state);
    expect(slowOf(state)).toBeDefined();
    expect(log).toEqual([]);
    const at25 = step(world, state);
    expect(state.tick).toBe(25);
    expect(slowOf(state)).toBeUndefined();
    expect(log).toEqual([25]);
    expect(ofType(at25, 'effect')).toEqual([{ type: 'effect', tick: 25, id: 2, effectId: 'slow', stacks: 0, change: 'removed' }]);
    expect(unitById(state, 2).stats.speed).toBe(baseSpeed);
  });
  it('re-applying adds stacks up to maxStacks and refreshes the duration', () => {
    const log: number[] = [];
    const { world, state } = createBattle({ map: flatMap(), roundSeed: 1, units: units(), maxTicks: 500 }, slowRules(3, log));
    const at = (t: number): void => {
      while (state.tick < t) step(world, state);
    };
    at(10);
    expect(slowOf(state)).toMatchObject({ stacks: 1, expiresAt: 25 });
    at(20);
    expect(slowOf(state)).toMatchObject({ stacks: 2, expiresAt: 35 });
    expect(unitById(state, 2).stats.speed).toBe(Math.floor((200 * 4000) / 10000));
    at(30);
    expect(slowOf(state)).toMatchObject({ stacks: 2, expiresAt: 45 }); // capped, refreshed
    at(44);
    expect(slowOf(state)).toBeDefined();
    at(45);
    expect(slowOf(state)).toBeUndefined();
    expect(log).toEqual([45]);
    expect(unitById(state, 2).stats.speed).toBe(200);
  });
  it('a slow applied mid-step emits a re-timing move event with a later arriveTick', () => {
    const { world, state, events } = createBattle({ map: flatMap(), roundSeed: 1, units: units(), maxTicks: 500 }, slowRules(1, []));
    const moves: Extract<SimEvent, { type: 'move' }>[] = [];
    for (let i = 0; i < 10; i++) {
      for (const e of step(world, state)) if (e.type === 'move' && e.id === 2) moves.push(e);
    }
    void events;
    const last = moves[moves.length - 1]!;
    const prev = moves[moves.length - 2]!;
    expect(last.tick).toBe(10);
    expect(prev.tick).toBeLessThan(10);
    expect(last.fromX).toBe(prev.fromX);
    expect(last.fromY).toBe(prev.fromY);
    expect(last.toY).toBe(prev.toY);
    expect(last.arriveTick).toBeGreaterThan(prev.arriveTick);
    expect(last.progressBp).toBeGreaterThan(0);
  });
  // The 'move' doc says: "At the end of `tick` it has covered progressBp ... its position switches to
  // (toX, toY) in arriveTick (at its current speed)". A re-timing event emitted from the EFFECTS phase
  // (before the same tick's MOVEMENT phase adds speed) is computed from the progress at the START of the tick,
  // so arriveTick comes out one tick later than the unit really arrives.
  it('a re-timed step arrives exactly at the arriveTick of the re-timing move event', () => {
    const { world, state } = createBattle({ map: flatMap(), roundSeed: 1, units: units(), maxTicks: 500 }, slowRules(1, []));
    const moves: Extract<SimEvent, { type: 'move' }>[] = [];
    for (let i = 0; i < 10; i++) {
      for (const e of step(world, state)) if (e.type === 'move' && e.id === 2) moves.push(e);
    }
    const last = moves[moves.length - 1]!;
    while (state.tick < last.arriveTick - 1) step(world, state);
    expect([unitById(state, 2).x, unitById(state, 2).y]).toEqual([last.fromX, last.fromY]);
    step(world, state);
    expect([unitById(state, 2).x, unitById(state, 2).y]).toEqual([last.toX, last.toY]);
  });
});

// ---- 5. damage pipeline ----------------------------------------------------------------------

describe('damage pipeline', () => {
  const dmgFx = (spec: Partial<DamageSpec>, sink: { result: number }): EffectDef => ({
    id: 'striker',
    hooks: {
      onBattleStart: (ctx) => {
        sink.result = ctx.damage({ sourceId: 1, targetId: 2, amount: 30, weapon: 'effect', ...spec });
      },
    },
  });
  const splashy: EffectDef = { id: 'splashy', mods: [{ stat: 'splashTakenBp', addBp: 5000 }] };
  const boost: EffectDef = {
    id: 'boost',
    hooks: { modifyDamageDealt: (_c, _s, _f, hit) => { hit.amount += 10; hit.dealtBp = 15000; } },
  };
  const soft: EffectDef = {
    id: 'soft',
    hooks: { modifyDamageTaken: (_c, _s, _f, hit) => { hit.armour = 0; hit.takenBp = 20000; } },
  };
  const ward: EffectDef = { id: 'ward', hooks: { modifyDamageTaken: (_c, _s, _f, hit) => void (hit.cancelled = true) } };

  interface Out { dealt: number; events: SimEvent[]; target: UnitState }
  function strike(spec: Partial<DamageSpec>, aFx: string[], bFx: string[], bKind: UnitKind = 'bruno', extra: EffectDef[] = []): Out {
    const sink = { result: -1 };
    const rules = rulesWith(dmgFx(spec, sink), splashy, boost, soft, ward, ...extra);
    const units = pair([ref('striker'), ...aFx.map((f) => ref(f))], bFx.map((f) => ref(f)), bKind);
    const { state, events } = createBattle({ map: flatMap(), roundSeed: 1, units }, rules);
    return { dealt: sink.result, events, target: unitById(state, 2) };
  }

  it('plain hit: amount - armour', () => {
    const o = strike({}, [], []);
    expect(o.dealt).toBe(28); // bruno armour 2
    expect(o.target.hp).toBe(BH - 28);
    expect(ofType(o.events, 'damage')).toEqual([{ type: 'damage', tick: 0, targetId: 2, sourceId: 1, amount: 28, hp: BH - 28, weapon: 'effect', splash: false }]);
  });
  it('attacker wrecked: +10% dealt', () => {
    expect(strike({}, ['wrecked'], []).dealt).toBe(33 - 2);
  });
  it('target wrecked: +15% taken', () => {
    expect(strike({}, [], ['wrecked']).dealt).toBe(34 - 2); // floor(30 * 1.15) = 34
  });
  it('both wrecked: floor(floor(30 * 1.1) * 1.15) - armour', () => {
    expect(strike({}, ['wrecked'], ['wrecked']).dealt).toBe(37 - 2); // 33 * 1.15 = 37.95
  });
  it('damage after armour is at least 1', () => {
    expect(strike({ amount: 2 }, [], [], 'stompy').dealt).toBe(1); // armour 3
    expect(strike({ amount: 3 }, [], [], 'stompy').dealt).toBe(1);
    expect(strike({ amount: 4 }, [], [], 'stompy').dealt).toBe(1);
    expect(strike({ amount: 5 }, [], [], 'stompy').dealt).toBe(2);
  });
  it('the order is dealtBp, then takenBp, with a floor after each', () => {
    // amount 7, wrecked both: floor(7*1.1)=7, floor(7*1.15)=8 ; armour 0 target (zippy)
    expect(strike({ amount: 7 }, ['wrecked'], ['wrecked'], 'zippy').dealt).toBe(8);
    // amount 9: floor(9.9)=9 -> floor(10.35)=10
    expect(strike({ amount: 9 }, ['wrecked'], ['wrecked'], 'zippy').dealt).toBe(10);
  });
  it('splash multiplies by splashTakenBp as well (and non-splash does not)', () => {
    expect(strike({ splash: true }, [], ['splashy']).dealt).toBe(45 - 2);
    expect(strike({ splash: false }, [], ['splashy']).dealt).toBe(30 - 2);
    expect(strike({ splash: true }, [], []).dealt).toBe(30 - 2);
    // takenBp = floor(11500 * 15000 / 10000) = 17250 -> floor(30 * 1.725) = 51
    expect(strike({ splash: true }, [], ['wrecked', 'splashy']).dealt).toBe(51 - 2);
    expect(ofType(strike({ splash: true }, [], ['splashy']).events, 'damage')[0]!.splash).toBe(true);
  });
  it('a damage source of 0 (environment) uses a dealt multiplier of 10000', () => {
    expect(strike({ sourceId: 0 }, ['wrecked'], []).dealt).toBe(28);
    expect(ofType(strike({ sourceId: 0 }, [], []).events, 'damage')[0]!.sourceId).toBe(0);
  });
  it('modifyDamageDealt / modifyDamageTaken can change amount, dealtBp, takenBp and armour', () => {
    // boost: amount 40, dealtBp 15000 -> 60, armour 2 -> 58
    expect(strike({}, ['boost'], []).dealt).toBe(58);
    // soft: takenBp 20000, armour 0 -> 60
    expect(strike({}, [], ['soft']).dealt).toBe(60);
    // both: 60 * 2 = 120, armour 0
    expect(strike({}, ['boost'], ['soft']).dealt).toBe(120);
  });
  it('modify hooks run before the amount is applied and see the original hit', () => {
    const seen: Hit[] = [];
    const peek: EffectDef = { id: 'peek', hooks: { modifyDamageTaken: (_c, _s, _f, hit) => void seen.push({ ...hit }) } };
    strike({}, [], ['peek'], 'bruno', [peek]);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ sourceId: 1, targetId: 2, weapon: 'effect', splash: false, amount: 30, dealtBp: 10000, takenBp: 10000, armour: 2, cancelled: false, final: 0 });
  });
  it('cancelled hits deal 0, emit no damage event and call neither onDamageDealt nor onDamageTaken', () => {
    const calls: string[] = [];
    const spy: EffectDef = {
      id: 'spy',
      hooks: {
        onDamageDealt: () => void calls.push('dealt'),
        onDamageTaken: () => void calls.push('taken'),
      },
    };
    const o = strike({}, ['spy'], ['ward', 'spy'], 'bruno', [spy]);
    expect(o.dealt).toBe(0);
    expect(ofType(o.events, 'damage')).toHaveLength(0);
    expect(calls).toEqual([]);
    expect(o.target.hp).toBe(BH);
  });
  it('onDamageDealt / onDamageTaken see hit.final, after the hp was reduced', () => {
    const seen: { who: string; final: number; hp: number }[] = [];
    const spy: EffectDef = {
      id: 'spy',
      hooks: {
        onDamageDealt: (ctx, self, _f, hit) => void seen.push({ who: `dealt${self.id}`, final: hit.final, hp: ctx.unit(hit.targetId)!.hp }),
        onDamageTaken: (_c, self, _f, hit) => void seen.push({ who: `taken${self.id}`, final: hit.final, hp: self.hp }),
      },
    };
    const o = strike({}, ['wrecked', 'spy'], ['spy'], 'bruno', [spy]);
    expect(o.dealt).toBe(31);
    expect(seen).toEqual([
      { who: 'dealt1', final: 31, hp: BH - 31 },
      { who: 'taken2', final: 31, hp: BH - 31 },
    ]);
  });
  it('damage to a 0-hp unit or a dead unit returns 0', () => {
    const results: number[] = [];
    const rules = rulesWith({
      id: 'twice',
      periodTicks: 10,
      hooks: {
        onPeriodic: (ctx, self) => {
          for (let i = 0; i < 2; i++) results.push(ctx.damage({ sourceId: self.id, targetId: 2, amount: 1000, weapon: 'effect' }));
        },
      },
    });
    const units = [unit(1, 'A', 'zippy', 4, 2, [ref('twice'), ref('still')]), unit(2, 'B', 'bruno', 4, 20), unit(3, 'B', 'bruno', 10, 20)];
    const { state } = runTicks(rules, units, 20);
    expect(unitById(state, 2).alive).toBe(false);
    expect(results).toEqual([998, 0, 0, 0]); // tick 10: kills, second hit 0; tick 20: unit already dead
    expect(unitById(state, 3).hp).toBe(BH);
  });
  it('damage with amount 0 or less does nothing', () => {
    expect(strike({ amount: 0 }, [], []).dealt).toBe(0);
    expect(strike({ amount: -5 }, [], []).dealt).toBe(0);
  });
});

// ---- 6. deaths -------------------------------------------------------------------------------

describe('deaths', () => {
  it('a unit at 0 hp stays alive until the DEATHS phase of that tick', () => {
    let aliveAfterHit: boolean | undefined;
    let hpAfterHit = -1;
    const rules = rulesWith({
      id: 'k',
      periodTicks: 10,
      hooks: {
        onPeriodic: (ctx, self) => {
          ctx.damage({ sourceId: self.id, targetId: 2, amount: 1000, weapon: 'effect' });
          aliveAfterHit = ctx.unit(2)!.alive;
          hpAfterHit = ctx.unit(2)!.hp;
        },
      },
    });
    const units = [unit(1, 'A', 'zippy', 4, 2, [ref('k'), ref('still')]), unit(2, 'B', 'pip', 4, 20), unit(3, 'B', 'pip', 10, 20)];
    const { world, state } = createBattle({ map: flatMap(), roundSeed: 1, units, maxTicks: 500 }, rules);
    for (let i = 0; i < 9; i++) step(world, state);
    const ev = step(world, state);
    expect(aliveAfterHit).toBe(true);
    expect(hpAfterHit).toBe(0);
    const unit2 = unitById(state, 2);
    expect(unit2.alive).toBe(false);
    expect(unit2.killerId).toBe(1);
    expect(ofType(ev, 'die')).toEqual([{ type: 'die', tick: 10, id: 2, killerId: 1 }]);
    expect(ofType(ev, 'damage')).toHaveLength(1);
    // the damage event comes before the die event in the tick's event list
    expect(ev.findIndex((e) => e.type === 'damage')).toBeLessThan(ev.findIndex((e) => e.type === 'die'));
  });

  it('killerId is the first unit that brought hp to 0; later damage returns 0', () => {
    const second: number[] = [];
    const rules = rulesWith({
      id: 'k',
      periodTicks: 10,
      hooks: {
        onPeriodic: (ctx, self) => {
          const r = ctx.damage({ sourceId: self.id, targetId: 3, amount: 1000, weapon: 'effect' });
          if (self.id === 2) second.push(r);
        },
      },
    });
    const units = [
      unit(1, 'A', 'zippy', 4, 2, [ref('k'), ref('still')]),
      unit(2, 'A', 'zippy', 10, 2, [ref('k'), ref('still')]),
      unit(3, 'B', 'pip', 4, 20),
      unit(4, 'B', 'pip', 10, 20),
    ];
    const { state, events } = runTicks(rules, units, 10);
    expect(unitById(state, 3).killerId).toBe(1);
    expect(second).toEqual([0]);
    expect(ofType(events, 'die')).toEqual([{ type: 'die', tick: 10, id: 3, killerId: 1 }]);
  });

  it('onDeath runs on the victim and onKill on the killer, victim first', () => {
    const log: string[] = [];
    const rules = rulesWith({
      id: 'k',
      periodTicks: 10,
      hooks: {
        onPeriodic: (ctx, self) => void ctx.damage({ sourceId: self.id, targetId: 2, amount: 1000, weapon: 'effect' }),
        onKill: (_c, self, _f, victim) => void log.push(`kill:${self.id}->${victim.id}`),
        onDeath: (_c, self, _f, killer) => void log.push(`death:${self.id}<-${killer?.id}`),
      },
    });
    const dying: EffectDef = {
      id: 'dying',
      hooks: { onDeath: (_c, self, _f, killer) => void log.push(`death:${self.id}<-${killer?.id}`) },
    };
    const r = { ...rules, effects: { ...rules.effects, dying } };
    const units = [unit(1, 'A', 'zippy', 4, 2, [ref('k'), ref('still')]), unit(2, 'B', 'pip', 4, 20, [ref('dying')]), unit(3, 'B', 'pip', 10, 20)];
    runTicks(r, units, 10);
    expect(log).toEqual(['death:2<-1', 'kill:1->2']);
  });

  it('death by the environment: killerId 0, onDeath gets an undefined killer, no onKill', () => {
    const log: string[] = [];
    const rules = rulesWith({
      id: 'env',
      periodTicks: 10,
      hooks: {
        onPeriodic: (ctx, self) => void ctx.damage({ sourceId: 0, targetId: self.id, amount: 1000, weapon: 'effect' }),
        onDeath: (_c, self, _f, killer) => void log.push(`death:${self.id}:${killer === undefined ? 'none' : killer.id}`),
        onKill: () => void log.push('kill'),
      },
    });
    const units = [unit(1, 'A', 'zippy', 4, 2, [ref('still')]), unit(2, 'B', 'pip', 4, 20, [ref('env'), ref('still')]), unit(3, 'B', 'pip', 10, 20)];
    const { events } = runTicks(rules, units, 10);
    expect(log).toEqual(['death:2:none']);
    expect(ofType(events, 'die')).toEqual([{ type: 'die', tick: 10, id: 2, killerId: 0 }]);
  });

  it('two units that kill each other in one tick (via a thorns hook) both die and the battle is a draw by elimination', () => {
    const thorns: EffectDef = {
      id: 'thorns',
      hooks: {
        onDamageTaken: (ctx, self, _f, hit) => void ctx.damage({ sourceId: self.id, targetId: hit.sourceId, amount: 1000, weapon: 'effect' }),
      },
    };
    const striker: EffectDef = {
      id: 'k',
      periodTicks: 10,
      hooks: { onPeriodic: (ctx, self) => void ctx.damage({ sourceId: self.id, targetId: 2, amount: 1000, weapon: 'effect' }) },
    };
    const rules = rulesWith(thorns, striker);
    const res = simulate({ map: flatMap(), roundSeed: 1, units: [unit(1, 'A', 'zippy', 4, 2, [ref('k')]), unit(2, 'B', 'zippy', 4, 20, [ref('thorns')])], maxTicks: 100 }, rules);
    expect(res.ticks).toBe(10);
    expect(res.winner).toBe('draw');
    expect(res.endReason).toBe('eliminated');
    expect(ofType(res.events, 'die')).toEqual([
      { type: 'die', tick: 10, id: 1, killerId: 2 },
      { type: 'die', tick: 10, id: 2, killerId: 1 },
    ]);
    expect(res.finalState.units.every((u) => !u.alive && u.hp === 0)).toBe(true);
  });

  it('periodic hooks of a unit already at 0 hp do not run (units must be active), so periodic damage cannot be traded in one tick', () => {
    // Spec reading: EFFECTS phase handles "each active unit"; unit 2 is at 0 hp when its turn comes.
    const ran: number[] = [];
    const k: EffectDef = {
      id: 'k',
      periodTicks: 10,
      hooks: {
        onPeriodic: (ctx, self) => {
          ran.push(self.id);
          ctx.damage({ sourceId: self.id, targetId: self.id === 1 ? 2 : 1, amount: 1000, weapon: 'effect' });
        },
      },
    };
    const res = simulate({ map: flatMap(), roundSeed: 1, units: [unit(1, 'A', 'zippy', 4, 2, [ref('k')]), unit(2, 'B', 'zippy', 4, 20, [ref('k')])], maxTicks: 100 }, rulesWith(k));
    expect(ran).toEqual([1]);
    expect(res.winner).toBe('A');
    expect(res.endReason).toBe('eliminated');
  });

  it("a dead unit's tiles are free: another unit walks across its former position", () => {
    const killer: EffectDef = {
      id: 'k',
      hooks: { onBattleStart: (ctx, self) => void ctx.damage({ sourceId: self.id, targetId: 2, amount: 1000, weapon: 'effect' }) },
    };
    // holdfire: no shooting, so the walker neither kills the patches nor dies; only the killer hook matters.
    const holdfire: EffectDef = {
      id: 'holdfire',
      hooks: {
        onFire: (_c, _s, _f, plan) => {
          plan.shots = [];
        },
      },
    };
    const rules = rulesWith(killer, holdfire);
    const reached = (withKiller: boolean): boolean => {
      // unit 1 walks down column 10 toward unit 3; unit 2 stands in the way at (10, 10)
      const units = [
        unit(1, 'A', 'zippy', 10, 2, withKiller ? [ref('k'), ref('holdfire')] : [ref('holdfire')]),
        unit(2, 'B', 'patch', 10, 10, [ref('still')]),
        unit(3, 'B', 'patch', 10, 22, [ref('still')]),
      ];
      const { world, state } = createBattle({ map: flatMap(), roundSeed: 1, units, maxTicks: 400 }, rules);
      let overlapped = false;
      for (let i = 0; i < 400 && !state.ended; i++) {
        step(world, state);
        const u = unitById(state, 1);
        if (Math.abs(u.x - 10) < 2 && Math.abs(u.y - 10) < 2) overlapped = true;
      }
      return overlapped;
    };
    expect(reached(false)).toBe(false);
    expect(reached(true)).toBe(true);
  });
});

// ---- 7. recursion guard ----------------------------------------------------------------------

describe('hook recursion guard', () => {
  it('onDamageTaken ping-pong terminates: maxHookDepth + 1 damage events for one initial hit', () => {
    const calls = { taken: 0 };
    const pong: EffectDef = {
      id: 'pong',
      hooks: {
        onDamageTaken: (ctx, self, _f, hit) => {
          calls.taken++;
          ctx.damage({ sourceId: self.id, targetId: hit.sourceId, amount: 1, weapon: 'effect' });
        },
        onBattleStart: (ctx, self) => void (self.id === 1 && ctx.damage({ sourceId: self.id, targetId: 2, amount: 1, weapon: 'effect' })),
      },
    };
    const { state, events } = createBattle({ map: flatMap(), roundSeed: 1, units: pair([ref('pong')], [ref('pong')], 'zippy') }, rulesWith(pong));
    const dmg = ofType(events, 'damage');
    const depth = DEFAULT_RULES.tuning.maxHookDepth;
    // Level 0..depth-1 run hooks (depth hooked levels), level `depth` still applies damage but skips hooks.
    expect(dmg).toHaveLength(depth + 1);
    expect(calls.taken).toBe(depth);
    expect(dmg.map((d) => d.targetId)).toEqual(dmg.map((_d, i) => (i % 2 === 0 ? 2 : 1)));
    // events are in the order damage is applied: 2, then 1 (from 2's hook), ...
    expect(unitById(state, 1).hp + unitById(state, 2).hp).toBe(ZH + ZH - (depth + 1));
  });
});

// ---- 8. heal and projectiles -----------------------------------------------------------------

describe('heal', () => {
  it('caps at maxHp, returns the amount healed and emits a heal event', () => {
    const results: number[] = [];
    const h: EffectDef = {
      id: 'h',
      hooks: {
        onBattleStart: (ctx, self) => {
          ctx.damage({ sourceId: 0, targetId: self.id, amount: 6, weapon: 'effect' });
          results.push(ctx.heal(self.id, 4, 9));
          results.push(ctx.heal(self.id, 100, 9));
          results.push(ctx.heal(self.id, 100, 9));
        },
      },
    };
    const { state, events } = createBattle({ map: flatMap(), roundSeed: 1, units: pair([ref('h')]) }, rulesWith(h));
    expect(results).toEqual([4, 2, 0]);
    expect(unitById(state, 1).hp).toBe(ZH);
    expect(ofType(events, 'heal')).toEqual([
      { type: 'heal', tick: 0, targetId: 1, sourceId: 9, amount: 4, hp: ZH - 2 },
      { type: 'heal', tick: 0, targetId: 1, sourceId: 9, amount: 2, hp: ZH },
    ]);
  });
  it('does not heal a unit at 0 hp or a dead one', () => {
    let r = -1;
    const h: EffectDef = {
      id: 'h',
      hooks: {
        onBattleStart: (ctx, self) => {
          ctx.damage({ sourceId: 0, targetId: 2, amount: 1000, weapon: 'effect' });
          r = ctx.heal(2, 10, self.id);
        },
      },
    };
    createBattle({ map: flatMap(), roundSeed: 1, units: pair([ref('h')]) }, rulesWith(h));
    expect(r).toBe(0);
  });
});

describe('projectiles', () => {
  interface Log { tick: number[]; land: number[]; spawned: number[] }
  function projRules(flight: number, log: Log, childOnLand = false): SimRules {
    return rulesWith({
      id: 'shooter',
      hooks: {
        onBattleStart: (ctx, self) => {
          const mk = (): number =>
            ctx.spawnProjectile({ ownerId: self.id, weapon: 'missile', fromX: 4000, fromY: 2000, toX: 4000, toY: 20000, flightTicks: flight, damage: 5, splashRadius: 0, targetId: 2 }).id;
          log.spawned.push(mk(), mk());
        },
        onProjectileTick: (ctx, _s, _f, p) => void log.tick.push(ctx.state.tick * 1000 + p.id),
        onLand: (ctx, self, _f, p) => {
          log.land.push(ctx.state.tick * 1000 + p.id);
          if (childOnLand && p.gen === 0) {
            const c = ctx.spawnProjectile({ ownerId: self.id, weapon: 'missile', fromX: 0, fromY: 0, toX: 0, toY: 0, flightTicks: 0, damage: 1, splashRadius: 0, targetId: 0, gen: 1, source: 'shooter' });
            log.spawned.push(c.id);
          }
        },
      },
    });
  }
  const units = (): UnitSetup[] => pair([ref('shooter'), ref('still')], [ref('still')]);
  const newLog = (): Log => ({ tick: [], land: [], spawned: [] });

  it('spawnProjectile assigns ascending ids and emits a fire event', () => {
    const log = newLog();
    const { state, events } = createBattle({ map: flatMap(), roundSeed: 1, units: units() }, projRules(5, log));
    expect(log.spawned).toEqual([1, 2]);
    expect(state.projectiles.map((p) => p.id)).toEqual([1, 2]);
    expect(state.nextProjectileId).toBe(3);
    const fires = ofType(events, 'fire');
    expect(fires.map((f) => f.projectileId)).toEqual([1, 2]);
    expect(fires[0]).toMatchObject({ tick: 0, ownerId: 1, weapon: 'missile', fromMilliX: 4000, toMilliY: 20000, landTick: 5, targetId: 2, gen: 0 });
    expect(state.projectiles[0]).toMatchObject({ side: 'A', firedTick: 0, landTick: 5, gen: 0, source: '' });
  });
  it('lands in the tick equal to landTick: land event, onLand on the owner, removed from state; onProjectileTick each tick', () => {
    const log = newLog();
    const { world, state } = createBattle({ map: flatMap(), roundSeed: 1, units: units() }, projRules(5, log));
    const lands: SimEvent[] = [];
    for (let t = 1; t <= 4; t++) {
      step(world, state);
      expect(state.projectiles).toHaveLength(2);
    }
    expect(log.land).toEqual([]);
    lands.push(...step(world, state));
    expect(state.tick).toBe(5);
    expect(ofType(lands, 'land')).toEqual([
      { type: 'land', tick: 5, projectileId: 1, ownerId: 1, weapon: 'missile', milliX: 4000, milliY: 20000 },
      { type: 'land', tick: 5, projectileId: 2, ownerId: 1, weapon: 'missile', milliX: 4000, milliY: 20000 },
    ]);
    expect(log.land).toEqual([5001, 5002]);
    expect(state.projectiles).toEqual([]);
    // onProjectileTick ran on ticks 1..5 for both projectiles, id order within a tick
    expect(log.tick).toEqual([1001, 1002, 2001, 2002, 3001, 3002, 4001, 4002, 5001, 5002]);
    step(world, state);
    expect(log.tick).toHaveLength(10);
  });
  it('flightTicks 0 lands in the next tick processed (tick 1 for a tick-0 spawn)', () => {
    const log = newLog();
    const { world, state } = createBattle({ map: flatMap(), roundSeed: 1, units: units() }, projRules(0, log));
    expect(state.projectiles[0]!.landTick).toBe(0);
    step(world, state);
    expect(log.land).toEqual([1001, 1002]);
  });
  it('a projectile spawned inside onLand lands in a later tick, never the same one', () => {
    const log = newLog();
    const { world, state } = createBattle({ map: flatMap(), roundSeed: 1, units: units() }, projRules(3, log, true));
    const all: SimEvent[] = [];
    for (let i = 0; i < 6; i++) all.push(...step(world, state));
    expect(log.spawned).toEqual([1, 2, 3, 4]);
    const lands = ofType(all, 'land').map((l) => [l.projectileId, l.tick]);
    expect(lands).toEqual([[1, 3], [2, 3], [3, 4], [4, 4]]);
    expect(ofType(all, 'fire').filter((f) => f.gen === 1).map((f) => f.tick)).toEqual([3, 3]);
    expect(state.projectiles).toEqual([]);
  });
  it('projectiles are part of the hash', () => {
    const hashFor = (flight: number): number => hashState(createBattle({ map: flatMap(), roundSeed: 1, units: units() }, projRules(flight, newLog())).state);
    const none = hashState(createBattle({ map: flatMap(), roundSeed: 1, units: pair([ref('still')], [ref('still')]) }, projRules(5, newLog())).state);
    expect(hashFor(5)).not.toBe(none);
    expect(hashFor(5)).not.toBe(hashFor(6));
    expect(hashFor(5)).toBe(hashFor(5));
  });
});

// ---- 9. rngInt -------------------------------------------------------------------------------

describe('ctx.rngInt', () => {
  function draws(seed: number): { seq: number[]; state: SimState } {
    const seq: number[] = [];
    const rules = rulesWith({
      id: 'dice',
      periodTicks: 5,
      hooks: {
        onBattleStart: (ctx) => void seq.push(ctx.rngInt(1000)),
        onPeriodic: (ctx) => void seq.push(ctx.rngInt(1000), ctx.rngInt(7)),
      },
    });
    const { state } = runTicks(rules, pair([ref('dice')]), 40, seed);
    return { seq, state };
  }
  it('is deterministic for a roundSeed and differs for another one', () => {
    const a = draws(123);
    const b = draws(123);
    const c = draws(124);
    expect(a.seq).toHaveLength(1 + 8 * 2);
    expect(b.seq).toEqual(a.seq);
    expect(c.seq).not.toEqual(a.seq);
    expect(a.seq.every((v, i) => Number.isInteger(v) && v >= 0 && v < (i === 0 || i % 2 === 1 ? 1000 : 7))).toBe(true);
    expect(hashState(b.state)).toBe(hashState(a.state));
    expect(hashState(c.state)).not.toBe(hashState(a.state));
  });
  it('state.rngState stays a uint32 and changes when numbers are drawn', () => {
    for (const seed of [0, 1, 123, -5, 4294967295]) {
      const { state } = draws(seed);
      expect(Number.isInteger(state.rngState)).toBe(true);
      expect(state.rngState).toBeGreaterThanOrEqual(0);
      expect(state.rngState).toBeLessThan(4294967296);
      expect(state.rngState).not.toBe(seed >>> 0);
    }
  });
  it('without draws the rng state stays at the seed', () => {
    const { state } = runTicks(rulesWith(), pair(), 10, 99);
    expect(state.rngState).toBe(99);
  });
});
