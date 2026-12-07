import { describe, expect, it } from 'vitest';
import { UNITS } from '../src/data/units';
import { unitCenter, splashAmount } from '../src/sim/combat';
import { lengthInt } from '../src/sim/fixed';
import { hashState } from '../src/sim/hash';
import { DEFAULT_RULES } from '../src/sim/rules';
import { createBattle, step } from '../src/sim/sim';
import {
  afterimage,
  armourPiercing,
  earthquake,
  reactiveArmour,
  squadSpirit,
  stickyBomb,
  weaponDamage,
} from '../src/sim/upgrades/reactive';
import type {
  EffectDef,
  EffectRef,
  HeightMap,
  SimEvent,
  SimRules,
  SimState,
  Side,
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

/** No movement. */
const STILL: EffectDef = { id: 'still', mods: [{ stat: 'speed', addBp: -10000 }] };
/** Permanently stunned: neither moves nor fires. */
const DAZED: EffectDef = {
  id: 'dazed',
  mods: [
    { stat: 'speed', addBp: -10000 },
    { stat: 'stun', add: 1 },
  ],
};
/** Never reacts to landing markers. */
const ANCHORED: EffectDef = { id: 'anchored', mods: [{ stat: 'evadeDelay', add: 1000 }] };
/** x10 hit points. */
const TANK: EffectDef = { id: 'tank', mods: [{ stat: 'maxHp', addBp: 90000 }] };

/** Environment damage to self every 5 ticks (first at tick 5): amounts[0], amounts[1], ... */
function hurt(id: string, amounts: readonly number[]): EffectDef {
  return {
    id,
    periodTicks: 5,
    hooks: {
      onPeriodic(ctx, self, fx) {
        const amount = amounts[fx.counter];
        fx.counter++;
        if (amount !== undefined) ctx.damage({ sourceId: 0, targetId: self.id, amount, weapon: 'effect' });
      },
    },
  };
}

function rulesWith(...defs: EffectDef[]): SimRules {
  const effects: Record<string, EffectDef> = { ...DEFAULT_RULES.effects, still: STILL, dazed: DAZED, anchored: ANCHORED, tank: TANK };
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

function runTicks(rules: SimRules, units: UnitSetup[], ticks: number, roundSeed = 1): { world: ReturnType<typeof createBattle>['world']; state: SimState; events: SimEvent[] } {
  const { world, state, events } = createBattle({ map: flatMap(), roundSeed, units, maxTicks: 5000 }, rules);
  const all = [...events];
  for (let i = 0; i < ticks; i++) all.push(...step(world, state));
  return { world, state, events: all };
}

/** Damage events dealt by `sourceId` with `weapon`, in order. */
function hitsBy(events: readonly SimEvent[], sourceId: number, weapon: string, targetId?: number): number[] {
  return ofType(events, 'damage')
    .filter((e) => e.sourceId === sourceId && e.weapon === weapon && (targetId === undefined || e.targetId === targetId))
    .map((e) => e.amount);
}

// ---- Hot Rounds (weaponDamage) ---------------------------------------------------------------

describe('weaponDamage', () => {
  // Pip (A, id 1) shoots a still zippy (B, id 2) two tiles away: MG damage 4, armour 0.
  const setup = (fx: EffectRef[]): UnitSetup[] => [
    unit(1, 'A', 'pip', 10, 10, [ref('still'), ...fx]),
    unit(2, 'B', 'zippy', 10, 12, [ref('still'), ref('dazed'), ref('tank')]),
  ];

  it('without the effect: base damage', () => {
    const { events } = runTicks(rulesWith(), setup([]), 20);
    const hits = hitsBy(events, 1, 'mg');
    expect(hits.length).toBeGreaterThanOrEqual(3);
    expect(new Set(hits)).toEqual(new Set([4]));
  });

  it('default hot_rounds: floor(4 * 12500 / 10000) = 5', () => {
    const { events } = runTicks(rulesWith(), setup([ref('hot_rounds')]), 20);
    const hits = hitsBy(events, 1, 'mg');
    expect(hits.length).toBeGreaterThanOrEqual(3);
    expect(new Set(hits)).toEqual(new Set([5]));
  });

  it('adds to other damage bonuses, it does not multiply with them', () => {
    // +50% from the stat, +50% from the hook: additive 20000 -> 8 (multiplied 1.5 * 1.5 -> 9).
    const hot: EffectDef = { id: 'hot', hooks: weaponDamage({ weapon: 'mg', addBp: 5000 }) };
    const up: EffectDef = { id: 'up', mods: [{ stat: 'damageBp', addBp: 5000 }] };
    const { events } = runTicks(rulesWith(hot, up), setup([ref('up'), ref('hot')]), 20);
    expect(new Set(hitsBy(events, 1, 'mg'))).toEqual(new Set([8]));
  });

  it('Bigger Guns gives machine guns +1 flat, then Hot Rounds adds 2500: floor((4 + 1) * 1.25) = 6; and it adds to Wrecked', () => {
    const { events } = runTicks(rulesWith(), setup([ref('damage_up'), ref('hot_rounds')]), 20);
    expect(new Set(hitsBy(events, 1, 'mg'))).toEqual(new Set([6]));
    // Wrecked (+1000) with a +5000 hook: 10000 + 1000 + 5000 = 16000 -> 6 (multiplied: 1.1 * 1.5 = 1.65 -> 6 too,
    // so also check the sum with a +4000 hook below).
    const hot: EffectDef = { id: 'hot', hooks: weaponDamage({ weapon: 'mg', addBp: 5000 }) };
    const r = runTicks(rulesWith(hot), setup([ref('wrecked'), ref('hot')]), 20);
    expect(new Set(hitsBy(r.events, 1, 'mg'))).toEqual(new Set([6]));
    // +1000 +2500 +... : 10000 + 1000 + 4000 = 15000 -> 6 (multiplied 1.1 * 1.4 = 1.54 -> 6): use +3000 -> 14000 -> 5 (1.1 * 1.3 = 1.43 -> 5).
    const hot3: EffectDef = { id: 'hot3', hooks: weaponDamage({ weapon: 'mg', addBp: 3000 }) };
    const r3 = runTicks(rulesWith(hot3), setup([ref('wrecked'), ref('hot3')]), 20);
    expect(new Set(hitsBy(r3.events, 1, 'mg'))).toEqual(new Set([5]));
  });

  it('scales with stacks', () => {
    const hot: EffectDef = { id: 'hot', maxStacks: 2, hooks: weaponDamage({ weapon: 'mg', addBp: 5000 }) };
    const { events } = runTicks(rulesWith(hot), setup([ref('hot', 2)]), 20);
    // 10000 + 2 * 5000 = 20000 -> 8
    expect(new Set(hitsBy(events, 1, 'mg'))).toEqual(new Set([8]));
  });

  it('does not touch other weapon kinds: on a stompy the shells are unchanged, the MG is boosted', () => {
    // Stompy (A) vs a still dazed zippy 3 tiles away: it uses its secondary MG (3 damage) inside the
    // artillery minimum range. Move the target out to 10 tiles for the shell: artillery 100 (splash).
    const fx = [ref('still'), ref('hot_rounds')];
    const near = runTicks(rulesWith(), [unit(1, 'A', 'stompy', 10, 10, fx), unit(2, 'B', 'zippy', 10, 13, [ref('still'), ref('dazed'), ref('tank')])], 30);
    expect(new Set(hitsBy(near.events, 1, 'mg'))).toEqual(new Set([3])); // floor(3 * 1.25) = 3
    // Boosted MG needs a bigger hit to see: use a custom +100% (20000 -> 6) on the same setup.
    const hot: EffectDef = { id: 'hot', hooks: weaponDamage({ weapon: 'mg', addBp: 10000 }) };
    const near2 = runTicks(rulesWith(hot), [unit(1, 'A', 'stompy', 10, 10, [ref('still'), ref('hot')]), unit(2, 'B', 'zippy', 10, 13, [ref('still'), ref('dazed'), ref('tank')])], 30);
    expect(new Set(hitsBy(near2.events, 1, 'mg'))).toEqual(new Set([6]));
    // Shell comparison: same battle with and without the boost, target at 12 tiles.
    const far = (r: SimRules, fxs: EffectRef[]) =>
      runTicks(r, [unit(1, 'A', 'stompy', 10, 4, fxs), unit(2, 'B', 'zippy', 10, 16, [ref('still'), ref('dazed'), ref('tank')])], 80);
    const withHot = far(rulesWith(hot), [ref('still'), ref('hot')]);
    const without = far(rulesWith(hot), [ref('still')]);
    const shellsWith = hitsBy(withHot.events, 1, 'artillery');
    expect(shellsWith.length).toBeGreaterThan(0);
    expect(shellsWith).toEqual(hitsBy(without.events, 1, 'artillery'));
  });
});

// ---- Armour Piercing -------------------------------------------------------------------------

describe('armourPiercing', () => {
  // Pip MG damage 4 against armour 0 (zippy), 1 (sparky), 2 (bruno), 3 (stompy).
  const cases: [UnitKind, number, number, number][] = [
    // kind, armour, without, with
    ['zippy', 0, 4, 4],
    ['sparky', 1, 3, 3], // armour 1 -> 1
    ['bruno', 2, 2, 3], // armour 2 -> 1
    ['stompy', 3, 1, 2], // armour 3 -> 2
  ];
  for (const [kind, armour, without, withAp] of cases) {
    it(`armour ${armour} (${kind}): ${without} -> ${withAp}`, () => {
      const target = (): UnitSetup[] => [unit(2, 'B', kind, 10, 13, [ref('still'), ref('dazed'), ref('tank')])];
      expect(unitById(createBattle({ map: flatMap(), roundSeed: 1, units: [unit(1, 'A', 'pip', 10, 10), ...target()] }, rulesWith()).state, 2).stats.armour).toBe(armour);
      const a = runTicks(rulesWith(), [unit(1, 'A', 'pip', 10, 10, [ref('still')]), ...target()], 20);
      expect(new Set(hitsBy(a.events, 1, 'mg'))).toEqual(new Set([without]));
      const b = runTicks(rulesWith(), [unit(1, 'A', 'pip', 10, 10, [ref('still'), ref('armour_piercing')]), ...target()], 20);
      const hits = hitsBy(b.events, 1, 'mg');
      expect(hits.length).toBeGreaterThanOrEqual(3);
      expect(new Set(hits)).toEqual(new Set([withAp]));
    });
  }

  it('only applies to its weapon kind', () => {
    // Custom armour piercing for bombs on a stompy-armoured target... use missiles: a bruno shooting a stompy.
    // Bruno missile 8 damage splash: compare with and without a bomb-only piercing effect.
    const bombAp: EffectDef = { id: 'bomb_ap', hooks: armourPiercing({ weapon: 'bomb' }) };
    const mk = (fx: EffectRef[]): UnitSetup[] => [
      unit(1, 'A', 'bruno', 10, 6, [ref('still'), ...fx]),
      unit(2, 'B', 'stompy', 10, 12, [ref('still'), ref('dazed'), ref('tank'), ref('anchored')]),
    ];
    const r = rulesWith(bombAp);
    const a = hitsBy(runTicks(r, mk([]), 25).events, 1, 'missile');
    const b = hitsBy(runTicks(r, mk([ref('bomb_ap')]), 25).events, 1, 'missile');
    expect(a.length).toBeGreaterThan(0);
    expect(b).toEqual(a);
    const missileAp: EffectDef = { id: 'missile_ap', hooks: armourPiercing({ weapon: 'missile' }) };
    const c = hitsBy(runTicks(rulesWith(missileAp), mk([ref('missile_ap')]), 25).events, 1, 'missile');
    expect(c.length).toBe(a.length);
    // armour 3 -> 2: every missile hit does exactly one more damage.
    expect(c).toEqual(a.map((v) => v + 1));
  });
});

// ---- Squad Spirit ----------------------------------------------------------------------------

describe('squadSpirit', () => {
  // Pip id 1 (A) at (10,10) shoots a still dazed pip (B, id 2) at (10,12). Allies are pips of side A
  // (ids 3..) that do not need the upgrade. Custom: +5000 per ally, at most 2, Chebyshev radius 3.
  const spirit: EffectDef = { id: 'spirit', hooks: squadSpirit({ radius: 3, perAllyBp: 5000, maxAllies: 2 }) };
  const base = (): UnitSetup[] => [
    unit(1, 'A', 'pip', 10, 10, [ref('still'), ref('spirit')]),
    unit(2, 'B', 'pip', 10, 12, [ref('still'), ref('dazed'), ref('tank')]),
  ];
  const ally = (id: number, x: number, y: number, fx: string[] = ['still'], kind: UnitKind = 'pip'): UnitSetup =>
    unit(id, 'A', kind, x, y, fx.map((f) => ref(f)));
  const hits = (extra: UnitSetup[], rules = rulesWith(spirit)): number[] => {
    const { events } = runTicks(rules, [...base(), ...extra], 20);
    const h = hitsBy(events, 1, 'mg');
    expect(h.length).toBeGreaterThanOrEqual(3);
    expect(new Set(h).size).toBe(1);
    return h;
  };

  it('0, 1, 2 allies: 4, floor(4 * 1.5) = 6, floor(4 * 2) = 8', () => {
    expect(hits([])[0]).toBe(4);
    expect(hits([ally(3, 12, 10)])[0]).toBe(6);
    expect(hits([ally(3, 12, 10), ally(4, 8, 10)])[0]).toBe(8);
  });

  it('is capped at maxAllies', () => {
    expect(hits([ally(3, 12, 10), ally(4, 8, 10), ally(5, 10, 8)])[0]).toBe(8);
  });

  it('counts allies up to the radius (inclusive) and not beyond', () => {
    expect(hits([ally(3, 13, 10)])[0]).toBe(6); // Chebyshev 3
    expect(hits([ally(3, 14, 10)])[0]).toBe(4); // Chebyshev 4
    expect(hits([ally(3, 10, 7)])[0]).toBe(6); // 3 rows up
    expect(hits([ally(3, 10, 6)])[0]).toBe(4);
  });

  it('other kinds and enemy units do not count', () => {
    expect(hits([ally(3, 12, 10, ['still'], 'zippy'), ally(4, 8, 10, ['still'], 'bruno')])[0]).toBe(4);
    // The enemy pip at (10,12) is within the radius already; one more enemy pip next to it changes nothing.
    const { events } = runTicks(
      rulesWith(spirit),
      [...base(), unit(5, 'B', 'pip', 12, 12, [ref('still'), ref('dazed'), ref('tank')])],
      20,
    );
    expect(new Set(hitsBy(events, 1, 'mg'))).toEqual(new Set([4]));
  });

  it('dead allies do not count', () => {
    const doomed: EffectDef = {
      id: 'doomed',
      hooks: { onBattleStart: (ctx, self) => void ctx.damage({ sourceId: 0, targetId: self.id, amount: 999, weapon: 'effect' }) },
    };
    const r = rulesWith(spirit, doomed);
    const a = ally(3, 12, 10, ['still', 'doomed']);
    const { events, state } = runTicks(r, [...base(), a], 20);
    expect(unitById(state, 3).alive).toBe(false);
    expect(new Set(hitsBy(events, 1, 'mg'))).toEqual(new Set([4]));
  });

  it('default squad_spirit: +1000 per pip (floor(4 * 1.4) = 5 with 4 allies, 5 allies capped)', () => {
    const four = [ally(3, 12, 10), ally(4, 8, 10), ally(5, 10, 8), ally(6, 12, 8)];
    const def = (extra: UnitSetup[]): number[] => {
      const u = [unit(1, 'A', 'pip', 10, 10, [ref('still'), ref('squad_spirit')]), base()[1]!, ...extra];
      return hitsBy(runTicks(rulesWith(), u, 20).events, 1, 'mg');
    };
    expect(new Set(def([]))).toEqual(new Set([4]));
    expect(new Set(def([ally(3, 12, 10)]))).toEqual(new Set([4])); // 4.4 -> 4
    expect(new Set(def(four))).toEqual(new Set([5])); // 5.6 -> 5
    expect(new Set(def([...four, ally(7, 8, 8)]))).toEqual(new Set([5]));
  });
});

// ---- Sticky Bomb -----------------------------------------------------------------------------

describe('stickyBomb', () => {
  // Sparky (A, id 1) at (10,6) bombs a bruno (B, id 2) at (10,12): 6 tiles, outside the bomb's minimum range 4.
  // The bruno holds its ground (it is in range of the sparky) and cannot evade (anchored).
  const bomber = (fx: string[]): UnitSetup[] => [
    unit(1, 'A', 'sparky', 10, 6, ['still', ...fx].map((f) => ref(f))),
    unit(2, 'B', 'bruno', 10, 12, [ref('anchored'), ref('tank')]),
  ];
  const slowedEvents = (events: readonly SimEvent[]) => ofType(events, 'effect').filter((e) => e.effectId === 'slowed' && e.id === 2);

  it('slows the bombed unit to 60% speed, then it recovers after the duration', () => {
    // 25-tick slow: it ends before the second bomb lands (40 ticks after the first).
    const sticky: EffectDef = { id: 'sticky_short', hooks: stickyBomb({ weapon: 'bomb', statusId: 'slowed', durationTicks: 25 }) };
    const { world, state, events } = createBattle({ map: flatMap(), roundSeed: 1, units: bomber(['sticky_short']), maxTicks: 5000 }, rulesWith(sticky));
    const all = [...events];
    const speeds: number[] = []; // speeds[i]: after tick i + 1
    for (let i = 0; i < 100; i++) {
      all.push(...step(world, state));
      speeds.push(unitById(state, 2).stats.speed);
    }
    const lands = ofType(all, 'land').filter((l) => l.ownerId === 1 && l.weapon === 'bomb');
    expect(lands.length).toBeGreaterThanOrEqual(2);
    const first = lands[0]!.tick;
    expect(lands[1]!.tick).toBe(first + 40);
    const evs = slowedEvents(all);
    expect(evs.slice(0, 2).map((e) => [e.tick, e.stacks, e.change])).toEqual([
      [first, 1, 'applied'],
      [first + 25, 0, 'removed'],
    ]);
    // Bruno speed 80: floor(80 * (10000 - 4000) / 10000) = 48.
    expect(speeds[first - 2]).toBe(80);
    expect(speeds[first - 1]).toBe(48);
    expect(speeds[first + 23]).toBe(48);
    expect(speeds[first + 24]).toBe(80);
    expect(speeds[first + 38]).toBe(80);
    expect(speeds[first + 39]).toBe(48); // the second bomb
  });

  it('the default sticky_bomb slows for 40 ticks', () => {
    const { world, state, events } = createBattle({ map: flatMap(), roundSeed: 1, units: bomber(['sticky_bomb']), maxTicks: 5000 }, rulesWith());
    const all = [...events];
    for (let i = 0; i < 30; i++) all.push(...step(world, state));
    const first = ofType(all, 'land').find((l) => l.weapon === 'bomb')!.tick;
    const fx = unitById(state, 2).effects.find((f) => f.id === 'slowed')!;
    expect(fx.expiresAt).toBe(first + 40);
    expect(unitById(state, 2).stats.speed).toBe(48);
  });

  it('a second hit refreshes the duration and does not stack', () => {
    // Longer slow so that the second bomb (40 ticks later) lands while the first is active.
    const sticky: EffectDef = { id: 'sticky_long', hooks: stickyBomb({ weapon: 'bomb', statusId: 'slowed', durationTicks: 100 }) };
    const { world, state, events } = createBattle({ map: flatMap(), roundSeed: 1, units: bomber(['sticky_long']), maxTicks: 5000 }, rulesWith(sticky));
    const all = [...events];
    for (let i = 0; i < 90; i++) all.push(...step(world, state));
    const lands = ofType(all, 'land').filter((l) => l.ownerId === 1 && l.weapon === 'bomb');
    expect(lands.length).toBe(2);
    const fx = unitById(state, 2).effects.find((f) => f.id === 'slowed')!;
    expect(fx.stacks).toBe(1);
    expect(fx.expiresAt).toBe(lands[1]!.tick + 100);
    expect(unitById(state, 2).stats.speed).toBe(48);
    const evs = slowedEvents(all);
    expect(evs.map((e) => [e.tick, e.stacks, e.change])).toEqual([
      [lands[0]!.tick, 1, 'applied'],
      [lands[1]!.tick, 1, 'applied'],
    ]);
  });

  it('machine-gun hits from the same unit do not slow', () => {
    // 3 tiles apart: inside the bomb minimum range, so the sparky uses its machine gun.
    const units: UnitSetup[] = [
      unit(1, 'A', 'sparky', 10, 9, [ref('still'), ref('sticky_bomb')]),
      unit(2, 'B', 'bruno', 10, 12, [ref('anchored'), ref('tank')]),
    ];
    const { events } = runTicks(rulesWith(), units, 40);
    expect(hitsBy(events, 1, 'mg').length).toBeGreaterThan(0);
    expect(ofType(events, 'fire').filter((f) => f.ownerId === 1 && f.weapon === 'bomb')).toHaveLength(0);
    expect(slowedEvents(events)).toHaveLength(0);
  });

  it('a unit outside the blast is not slowed', () => {
    // A second enemy 5 tiles from the impact is outside the 2-tile blast.
    const units = [...bomber(['sticky_bomb']), unit(3, 'B', 'bruno', 20, 12, [ref('anchored'), ref('tank')])];
    const { events } = runTicks(rulesWith(), units, 30);
    expect(ofType(events, 'effect').filter((e) => e.effectId === 'slowed' && e.id === 3)).toHaveLength(0);
    expect(slowedEvents(events).length).toBe(1);
  });
});

// ---- Reactive Armour -------------------------------------------------------------------------

describe('reactiveArmour', () => {
  // Carrier: pip (A, id 1, armour 0) at (10,10), centre (11000, 11000). Shock-wave below 50% hp
  // (hp * 10000 < maxHp * 5000: hp <= 36 for 73 max hp), radius 3000, raw damage 10.
  const PH = UNITS.pip.maxHp;
  const PHALF = Math.ceil(PH / 2); // 37: half is 36.5, so 37 hp is the lowest hp that is not below the threshold
  const shock: EffectDef = { id: 'shock', hooks: reactiveArmour({ id: 'shock', hpBp: 5000, radiusMilli: 3000, damage: 10 }) };
  const dazedFx = [ref('still'), ref('dazed')];
  const procs = (events: readonly SimEvent[]) => ofType(events, 'proc').filter((e) => e.effectId === 'shock');
  const carrier = (hurtId: string): UnitSetup => unit(1, 'A', 'pip', 10, 10, [ref('still'), ref('dazed'), ref(hurtId), ref('shock')]);
  const waveHits = (events: readonly SimEvent[], targetId: number) =>
    ofType(events, 'damage').filter((e) => e.sourceId === 1 && e.weapon === 'effect' && e.targetId === targetId);

  it('triggers once when hp drops below the threshold: enemies inside the radius take the damage after armour', () => {
    // Hurt: PH - PHALF (hp 37: not below 36.5, no trigger), 1 (hp 36: below 50%), 5, 5 (no second trigger).
    const r = rulesWith(shock, hurt('hurt', [PH - PHALF, 1, 5, 5]));
    const units = [
      carrier('hurt'),
      unit(2, 'B', 'zippy', 8, 12, dazedFx), // centre (9000,13000): distance 2828, inside, armour 0
      unit(3, 'B', 'bruno', 12, 12, dazedFx), // centre (13000,13000): distance sqrt(8) * 1000: inside, armour 2
      unit(4, 'B', 'pip', 10, 13, dazedFx), // centre distance 3000: on the edge, outside
      unit(5, 'B', 'pip', 10, 16, dazedFx), // far outside
      unit(6, 'A', 'pip', 12, 10, dazedFx), // ally inside
    ];
    const { events, state } = runTicks(r, units, 30);
    const p = procs(events);
    expect(p).toEqual([{ type: 'proc', tick: 10, id: 1, effectId: 'shock', radiusMilli: 3000 }]);
    expect(unitById(state, 1).hp).toBe(PHALF - 1 - 5 - 5);
    // The proc comes before the effects on other units.
    const iProc = events.indexOf(p[0]!);
    const hits = ofType(events, 'damage').filter((e) => e.weapon === 'effect' && e.sourceId === 1);
    expect(hits.map((h) => [h.targetId, h.amount, h.splash, h.tick])).toEqual([
      [2, 10, true, 10],
      [3, 8, true, 10],
    ]);
    expect(events.indexOf(hits[0]!)).toBeGreaterThan(iProc);
    expect(unitById(state, 2).hp).toBe(UNITS.zippy.maxHp - 10);
    expect(unitById(state, 3).hp).toBe(UNITS.bruno.maxHp - 8);
    for (const id of [4, 5, 6]) expect(unitById(state, id).hp).toBe(unitById(state, id).stats.maxHp);
    expect(waveHits(events, 4)).toHaveLength(0);
  });

  it('does not trigger above the threshold, and exactly at it (hp * BP >= maxHp * hpBp)', () => {
    const r = rulesWith(shock, hurt('hurt', [PH - PHALF, 0])); // 73 hp -> 37: 370000 >= 365000
    const { events } = runTicks(r, [carrier('hurt'), unit(2, 'B', 'zippy', 10, 12, dazedFx)], 20);
    expect(procs(events)).toHaveLength(0);
    // bruno, threshold 3000 (default reactive_armour): hp 74 is not below 73.2, hp 73 is.
    const BH = UNITS.bruno.maxHp;
    const edgeHp = Math.floor((BH * 3000) / 10000) + 1; // 74
    const bruno = (): UnitSetup[] => [
      unit(1, 'A', 'bruno', 10, 10, [ref('still'), ref('dazed'), ref('hurt'), ref('reactive_armour')]),
      unit(2, 'B', 'pip', 10, 12, dazedFx),
    ];
    const edge = runTicks(rulesWith(hurt('hurt', [BH - edgeHp + 2])), bruno(), 20); // minus 2 armour: hp 74
    expect(ofType(edge.events, 'proc')).toHaveLength(0);
    const below = runTicks(rulesWith(hurt('hurt', [BH - edgeHp + 2, 3])), bruno(), 20); // then 3 - 2 = 1: hp 73
    expect(ofType(below.events, 'proc')).toEqual([{ type: 'proc', tick: 10, id: 1, effectId: 'reactive_armour', radiusMilli: 3000 }]);
    // Default numbers: 25 damage to a pip (armour 0).
    expect(hitsBy(below.events, 1, 'effect', 2)).toEqual([25]);
    expect(unitById(below.state, 2).hp).toBe(PH - 25);
  });

  it('does not trigger from a hit that kills the carrier', () => {
    const r = rulesWith(shock, hurt('hurt', [20, 60])); // 73 -> 53 -> dead
    const { events, state } = runTicks(r, [carrier('hurt'), unit(2, 'B', 'zippy', 10, 12, dazedFx)], 15);
    expect(unitById(state, 1).alive).toBe(false);
    expect(procs(events)).toHaveLength(0);
    expect(unitById(state, 2).hp).toBe(UNITS.zippy.maxHp);
    // Exactly lethal: all the hp at once.
    const r2 = rulesWith(shock, hurt('hurt', [PH]));
    const e2 = runTicks(r2, [carrier('hurt'), unit(2, 'B', 'zippy', 10, 12, dazedFx)], 10);
    expect(procs(e2.events)).toHaveLength(0);
    expect(unitById(e2.state, 2).hp).toBe(UNITS.zippy.maxHp);
  });

  it('a kill made by the shock-wave is credited to the carrier', () => {
    const r = rulesWith(shock, hurt('hurt', [PH - PHALF, 1]), hurt('hurt_enemy', [UNITS.zippy.maxHp - 5]));
    const units = [carrier('hurt'), unit(2, 'B', 'zippy', 10, 12, [ref('still'), ref('dazed'), ref('hurt_enemy')])];
    const { events, state } = runTicks(r, units, 12);
    // Zippy: left with 5 hp at tick 5, then the 10 damage shock-wave at tick 10.
    expect(ofType(events, 'die')).toEqual([{ type: 'die', tick: 10, id: 2, killerId: 1 }]);
    expect(unitById(state, 1).kills).toBe(1);
    expect(unitById(state, 2).alive).toBe(false);
  });
});

// ---- Earthquake ------------------------------------------------------------------------------

describe('earthquake', () => {
  // Patch (A, id 1; no weapons, tanky) at (10,10), centre (11000, 11000), shakes every 30 ticks
  // (first at tick 30) for 20 ticks, radius 6000.
  const quake: EffectDef = {
    id: 'quake',
    periodTicks: 30,
    hooks: earthquake({ id: 'quake', radiusMilli: 6000, statusId: 'stunned', durationTicks: 20 }),
  };
  const carrier = (): UnitSetup => unit(1, 'A', 'patch', 10, 10, [ref('still'), ref('tank'), ref('quake')]);
  const fx = [ref('still')];
  const stunEvents = (events: readonly SimEvent[], id: number) => ofType(events, 'effect').filter((e) => e.effectId === 'stunned' && e.id === id);
  const firesBy = (events: readonly SimEvent[], id: number) => ofType(events, 'fire').filter((f) => f.ownerId === id).map((f) => f.tick);

  it('procs every period with the radius, first at tick = periodTicks, even with nobody in reach', () => {
    const { events } = runTicks(rulesWith(quake), [carrier(), unit(2, 'B', 'patch', 10, 20, fx)], 100);
    expect(ofType(events, 'proc')).toEqual([30, 60, 90].map((tick) => ({ type: 'proc', tick, id: 1, effectId: 'quake', radiusMilli: 6000 })));
    expect(ofType(events, 'effect').filter((e) => e.effectId === 'stunned')).toHaveLength(0);
  });

  it('stuns enemies in the radius for the duration: no firing, then they resume; the edge, outside and allies are unaffected', () => {
    const units = [
      carrier(),
      unit(2, 'B', 'pip', 8, 15, fx), // centre distance 5385: inside
      unit(3, 'B', 'pip', 10, 16, fx), // distance 6000: on the edge, outside (strict)
      unit(4, 'A', 'pip', 12, 10, fx), // ally, distance 2000
    ];
    const { events } = runTicks(rulesWith(quake), units, 70);
    const first = stunEvents(events, 2);
    expect(first.slice(0, 2).map((e) => [e.tick, e.change])).toEqual([
      [30, 'applied'],
      [50, 'removed'],
    ]);
    expect(stunEvents(events, 3)).toHaveLength(0);
    expect(stunEvents(events, 4)).toHaveLength(0);
    const f2 = firesBy(events, 2);
    expect(f2.filter((t) => t < 30).length).toBeGreaterThan(0);
    expect(f2.filter((t) => t >= 30 && t < 50)).toEqual([]);
    expect(f2.filter((t) => t >= 50).length).toBeGreaterThan(0);
    // The unit on the edge keeps firing throughout.
    const f3 = firesBy(events, 3);
    expect(f3.filter((t) => t >= 30 && t < 50).length).toBeGreaterThan(0);
  });

  it('default earthquake (stompy): every 200 ticks, 6000 radius, stuns for 20 ticks', () => {
    const units = [
      unit(1, 'A', 'stompy', 10, 10, [ref('still'), ref('earthquake')]),
      unit(2, 'B', 'zippy', 10, 14, [ref('still'), ref('tank')]),
    ];
    const { events } = runTicks(rulesWith(), units, 230);
    expect(ofType(events, 'proc')).toEqual([{ type: 'proc', tick: 200, id: 1, effectId: 'earthquake', radiusMilli: 6000 }]);
    expect(stunEvents(events, 2).map((e) => [e.tick, e.change])).toEqual([
      [200, 'applied'],
      [220, 'removed'],
    ]);
  });

  it('a stunned unit mid-step stops, gets a re-timed move event, and walks on afterwards', () => {
    // The zippy walks toward the patch from (10,20), one tile per 3.1 ticks. After tick 14 it is 160 millitiles
    // into the step (10,16) -> (10,15): its centre is 5840 from the patch's, inside the radius. A quake with period 15, stunning for 10.
    const quake15: EffectDef = {
      id: 'quake15',
      periodTicks: 15,
      hooks: earthquake({ id: 'quake15', radiusMilli: 6000, statusId: 'stunned', durationTicks: 10 }),
    };
    const units = [unit(1, 'A', 'patch', 10, 10, [ref('still'), ref('tank'), ref('quake15')]), unit(2, 'B', 'zippy', 10, 20, [])];
    const { events, state, world } = runTicks(rulesWith(quake15), units, 0);
    const all = [...events];
    const pos: [number, number, number][] = [];
    for (let i = 0; i < 100; i++) {
      all.push(...step(world, state));
      const z = unitById(state, 2);
      pos.push([z.x, z.y, z.moveProgress]);
    }
    const stun = stunEvents(all, 2);
    expect(stun.slice(0, 3).map((e) => [e.tick, e.change])).toEqual([[15, 'applied'], [25, 'removed'], [30, 'applied']]);
    const t0 = stun[0]!.tick;
        const t1 = stun.find((e) => e.change === 'removed')!.tick;
    expect(stun[0]!.change).toBe('applied');
    expect(t0).toBe(15);
    expect(t1).toBe(25);
    expect(pos[t0 - 2]).toEqual([10, 16, 160]);
    // Frozen from the tick the stun was applied to the tick before it ended: nothing changes.
    for (let t = t0 - 1; t <= t1 - 2; t++) expect(pos[t]).toEqual([10, 16, 160]);
    // Walks again after the stun.
    expect(pos[t1 - 1]).not.toEqual([10, 16, 160]);
    expect(pos[t1 + 5]).not.toEqual(pos[t1 - 1]);
    // A re-timed move event is emitted in the tick of the stun.
    const retimed = ofType(all, 'move').filter((m) => m.id === 2 && m.tick === t0);
    expect(retimed).toHaveLength(1);
    expect(retimed[0]).toMatchObject({ fromX: 10, fromY: 16, toX: 10, toY: 15, progressBp: 1600 });
    // And one when the stun ends and the step goes on.
    expect(ofType(all, 'move').filter((m) => m.id === 2 && m.tick === t1)).toHaveLength(1);
  });
});

// ---- Afterimage ------------------------------------------------------------------------------

describe('afterimage', () => {
  const procs = (events: readonly SimEvent[], id = 1) => ofType(events, 'proc').filter((e) => e.id === id && e.effectId === 'afterimage');
  const dmg = (events: readonly SimEvent[], targetId: number, weapon: string) =>
    ofType(events, 'damage').filter((e) => e.targetId === targetId && e.weapon === weapon);
  const shellAt = (events: readonly SimEvent[], weapon: string) => ofType(events, 'land').filter((l) => l.weapon === weapon);

  it('the first bomb aimed at the carrier does nothing, the next one hurts', () => {
    // Sparky (B) at (10,16) bombs a still zippy (A) at (10,8): 8 tiles, far above the minimum range 4.
    const units = [
      unit(1, 'A', 'zippy', 10, 8, [ref('still'), ref('tank'), ref('afterimage')]),
      unit(2, 'B', 'sparky', 10, 16, [ref('still')]),
    ];
    const { events, state } = runTicks(rulesWith(), units, 70);
    const lands = shellAt(events, 'bomb');
    expect(lands.length).toBe(2);
    const [l1, l2] = [lands[0]!, lands[1]!];
    expect(l2.tick).toBe(l1.tick + 40);
    expect(procs(events)).toEqual([{ type: 'proc', tick: l1.tick, id: 1, effectId: 'afterimage', radiusMilli: 0 }]);
    // No damage from the first bomb, exactly one hit from the second: falloff of its distance, armour 0.
    const hits = dmg(events, 1, 'bomb');
    expect(hits).toHaveLength(1);
    expect(hits[0]!.tick).toBe(l2.tick);
    const c = unitCenter(unitById(state, 1));
    const dist = lengthInt(l2.milliX - c.x, l2.milliY - c.y);
    expect(hits[0]!.amount).toBe(Math.max(1, splashAmount(30, dist, 2000, 5000)));
    expect(hits[0]!.splash).toBe(true);
    expect(hits[0]!.hp).toBe(UNITS.zippy.maxHp * 10 - hits[0]!.amount); // tank: x10 hp
    expect(unitById(state, 1).effects.find((f) => f.id === 'afterimage')!.counter).toBe(1);
  });

  it('cancels one missile of a salvo; the others still hit', () => {
    // Bruno (B) at (10,14) fires salvos of 3 missiles (8 damage, 1 tile splash, scatter 0.3) at a zippy 8 tiles away.
    const units = [
      unit(1, 'A', 'zippy', 10, 6, [ref('still'), ref('tank'), ref('afterimage')]),
      unit(2, 'B', 'bruno', 10, 14, [ref('still')]),
    ];
    const { events } = runTicks(rulesWith(), units, 25);
    const fires = ofType(events, 'fire').filter((f) => f.ownerId === 2 && f.weapon === 'missile');
    expect(fires).toHaveLength(3);
    expect(fires.every((f) => f.targetId === 1)).toBe(true);
    expect(procs(events)).toHaveLength(1);
    expect(procs(events)[0]!.radiusMilli).toBe(0);
    const hits = dmg(events, 1, 'missile');
    // 3 missiles land in the same tick: the first one (lowest projectile id) is cancelled.
    expect(hits).toHaveLength(2);
    expect(hits.every((h) => h.tick === procs(events)[0]!.tick)).toBe(true);
  });

  it('never cancels machine-gun hits (and keeps the charge)', () => {
    const units = [
      unit(1, 'A', 'zippy', 10, 8, [ref('still'), ref('tank'), ref('afterimage')]),
      unit(2, 'B', 'pip', 10, 12, [ref('still')]),
    ];
    const { events, state } = runTicks(rulesWith(), units, 20);
    const hits = dmg(events, 1, 'mg');
    expect(hits.length).toBeGreaterThanOrEqual(3);
    expect(new Set(hits.map((h) => h.amount))).toEqual(new Set([4]));
    expect(procs(events)).toHaveLength(0);
    expect(unitById(state, 1).effects.find((f) => f.id === 'afterimage')!.counter).toBe(0);
  });

  it('splash from a shell aimed at a neighbour still hurts and does not use the charge', () => {
    // Zippy 1 (afterimage) at (10,8) and zippy 2 at (12,8) are 2000 apart. The sparky (B) at (14,17) aims at
    // zippy 2 (the nearer one). Scatter moves the landing point up to 400; find a seed where it lands within
    // 2000 of zippy 1's centre, so that it is hit by a shell aimed at someone else.
    const mk = (): UnitSetup[] => [
      unit(1, 'A', 'zippy', 10, 8, [ref('still'), ref('tank'), ref('afterimage')]),
      unit(2, 'A', 'zippy', 12, 8, [ref('still'), ref('tank')]),
      unit(3, 'B', 'sparky', 14, 17, [ref('still')]),
    ];
    let found = false;
    for (let seed = 1; seed <= 40 && !found; seed++) {
      const { events, state } = runTicks(rulesWith(), mk(), 25, seed);
      const fire = ofType(events, 'fire').find((f) => f.ownerId === 3 && f.weapon === 'bomb');
      if (fire === undefined || fire.targetId !== 2) continue;
      if (dmg(events, 1, 'bomb').length === 0) continue;
      found = true;
      expect(procs(events)).toHaveLength(0);
      expect(dmg(events, 2, 'bomb')).toHaveLength(1);
      expect(unitById(state, 1).effects.find((f) => f.id === 'afterimage')!.counter).toBe(0);
    }
    expect(found).toBe(true);
  });

  it('a custom afterimage only blocks one hit even with many shells', () => {
    const ai: EffectDef = { id: 'ai', hooks: afterimage({ id: 'ai' }) };
    const units = [
      unit(1, 'A', 'zippy', 10, 6, [ref('still'), ref('tank'), ref('ai')]),
      unit(2, 'B', 'bruno', 10, 14, [ref('still')]),
    ];
    const { events } = runTicks(rulesWith(ai), units, 100);
    expect(ofType(events, 'proc').filter((e) => e.effectId === 'ai')).toHaveLength(1);
  });
});

// ---- Determinism -----------------------------------------------------------------------------

describe('determinism', () => {
  it('the same battle with every reactive upgrade gives identical events and state hash', () => {
    const fx = (...ids: string[]): EffectRef[] => ids.map((i) => ref(i));
    const units: UnitSetup[] = [
      unit(1, 'A', 'pip', 8, 6, fx('hot_rounds', 'armour_piercing', 'squad_spirit')),
      unit(2, 'A', 'pip', 10, 6, fx('squad_spirit')),
      unit(3, 'A', 'zippy', 14, 6, fx('afterimage', 'hot_rounds')),
      unit(4, 'A', 'sparky', 18, 4, fx('sticky_bomb')),
      unit(5, 'A', 'bruno', 22, 6, fx('reactive_armour')),
      unit(6, 'A', 'stompy', 26, 4, fx('earthquake')),
      unit(7, 'B', 'pip', 8, 16, fx('squad_spirit')),
      unit(8, 'B', 'pip', 10, 16, fx('squad_spirit', 'armour_piercing')),
      unit(9, 'B', 'zippy', 14, 16, fx('afterimage')),
      unit(10, 'B', 'sparky', 18, 18, fx('sticky_bomb')),
      unit(11, 'B', 'bruno', 22, 16, fx('reactive_armour')),
      unit(12, 'B', 'stompy', 26, 18, fx('earthquake')),
    ];
    const run = (): { events: SimEvent[]; hash: number } => {
      const { world, state, events } = createBattle({ map: flatMap(), roundSeed: 7, units, maxTicks: 900 }, DEFAULT_RULES);
      const all = [...events];
      while (!state.ended) all.push(...step(world, state));
      return { events: all, hash: hashState(state) };
    };
    const a = run();
    const b = run();
    expect(a.events.length).toBeGreaterThan(100);
    expect(b.events).toEqual(a.events);
    expect(b.hash).toBe(a.hash);
    // The reactive hooks actually ran in this battle.
    expect(ofType(a.events, 'proc').some((p) => p.effectId === 'reactive_armour')).toBe(true);
    expect(ofType(a.events, 'effect').some((e) => e.effectId === 'slowed')).toBe(true);
  });
});
