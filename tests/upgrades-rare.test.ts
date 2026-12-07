// Rare upgrades added after the S6 review: Killing Spree, Emergency Repair, Recharge, Iron Will,
// Mega Bomb (src/data/upgrades.ts), tested through real battles. Expected numbers come from the
// formulas in src/sim/sim.ts (DAMAGE) and src/sim/upgrades/*.ts.
import { describe, expect, it } from 'vitest';
import { UNITS } from '../src/data/units';
import { splashAmount, unitCenter } from '../src/sim/combat';
import { isqrt, mulBp } from '../src/sim/fixed';
import { hashState } from '../src/sim/hash';
import { DEFAULT_RULES } from '../src/sim/rules';
import { createBattle, simulate, step } from '../src/sim/sim';
import { killStack, lowHpGuard, pulseHeal, shieldRecharge } from '../src/sim/upgrades/reactive';
import { everyNthShot } from '../src/sim/upgrades/projectiles';
import type { EffectDef, EffectRef, HeightMap, Side, SimEvent, SimRules, SimState, UnitKind, UnitSetup, UnitState } from '../src/sim/types';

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
/** Permanently stunned: neither moves, fires nor heals. */
const DAZED: EffectDef = {
  id: 'dazed',
  mods: [
    { stat: 'speed', addBp: -10000 },
    { stat: 'stun', add: 1 },
  ],
};
/** 10% of the hit points (zippy 31 -> 3). */
const FRAIL: EffectDef = { id: 'frail', mods: [{ stat: 'maxHp', addBp: -9000 }] };
/** 5% of the hit points (pip 56 -> 2). */
const FRAILER: EffectDef = { id: 'frailer', mods: [{ stat: 'maxHp', addBp: -9500 }] };
/** x101 hit points. */
const FAT: EffectDef = { id: 'fat', mods: [{ stat: 'maxHp', addBp: 100000 }] };

/** Environment hit (weapon 'effect', source 0) on self every 5 ticks: amounts[0], amounts[1], ... */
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
  const effects: Record<string, EffectDef> = { ...DEFAULT_RULES.effects, still: STILL, dazed: DAZED, frail: FRAIL, frailer: FRAILER, fat: FAT };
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

interface Battle {
  world: ReturnType<typeof createBattle>['world'];
  state: SimState;
  events: SimEvent[];
}

function start(rules: SimRules, units: UnitSetup[], roundSeed = 1, maxTicks = 5000): Battle {
  const { world, state, events } = createBattle({ map: flatMap(), roundSeed, units, maxTicks }, rules);
  return { world, state, events: [...events] };
}

/** Steps one tick and returns that tick's events (also appended to b.events). */
function tick(b: Battle): SimEvent[] {
  const ev = step(b.world, b.state);
  b.events.push(...ev);
  return ev;
}

function run(b: Battle, ticks: number): void {
  for (let i = 0; i < ticks; i++) tick(b);
}

function runTo(b: Battle, tickNo: number): void {
  while (b.state.tick < tickNo) tick(b);
}

const stacksOf = (u: UnitState, id: string): number => u.effects.find((e) => e.id === id)?.stacks ?? 0;

// ---- Killing Spree ---------------------------------------------------------------------------

describe('killing_spree', () => {
  // Pip (A, id 1) shoots five frail zippies (2 hp, armour 0) that cannot act. MG damage 4.
  const victims = (): UnitSetup[] =>
    [6, 8, 10, 12, 14].map((x, i) => unit(2 + i, 'B', 'zippy', x, 12, [ref('still'), ref('dazed'), ref('frail')]));

  function spree(pipFx: EffectRef[]): { b: Battle; snaps: { stacks: number; damageBp: number }[]; hits: number[] } {
    const b = start(rulesWith(), [unit(1, 'A', 'pip', 10, 10, [ref('still'), ...pipFx]), ...victims()]);
    const snaps: { stacks: number; damageBp: number }[] = [];
    for (let i = 0; i < 200 && snaps.length < 5; i++) {
      const ev = tick(b);
      if (ofType(ev, 'die').some((d) => d.killerId === 1)) {
        const pip = unitById(b.state, 1);
        snaps.push({ stacks: stacksOf(pip, 'spree'), damageBp: pip.stats.damageBp });
      }
    }
    const hits = ofType(b.events, 'damage').filter((d) => d.sourceId === 1 && d.weapon === 'mg').map((d) => d.amount);
    return { b, snaps, hits };
  }

  it('gains one spree stack per kill, up to 3, and +2000 damageBp per stack', () => {
    const { snaps } = spree([ref('killing_spree')]);
    expect(snaps).toEqual([
      { stacks: 1, damageBp: 12000 },
      { stacks: 2, damageBp: 14000 },
      { stacks: 3, damageBp: 16000 },
      { stacks: 3, damageBp: 16000 },
      { stacks: 3, damageBp: 16000 },
    ]);
  });

  it('MG damage follows the stacks: 4, then floor(4 * 1.2) = 4, 5, 6, 6', () => {
    const { hits } = spree([ref('killing_spree')]);
    // The first hit (no stack) kills victim 1; hit n+1 is dealt with n stacks.
    expect(hits).toEqual([4, 4, 5, 6, 6]);
    expect(hits).toEqual([0, 1, 2, 3, 3].map((n) => Math.floor((4 * (10000 + 2000 * n)) / 10000)));
  });

  it('without the upgrade there is no spree status and damage stays 4', () => {
    const { b, snaps, hits } = spree([]);
    expect(snaps.every((s) => s.stacks === 0 && s.damageBp === 10000)).toBe(true);
    expect(hits).toEqual([4, 4, 4, 4, 4]);
    expect(stacksOf(unitById(b.state, 1), 'spree')).toBe(0);
  });

  it('combines with damage_up: Bigger Guns gives MG bullets +1 flat (4 -> 5), the spree adds 2000 damageBp per stack', () => {
    const { snaps, hits } = spree([ref('damage_up'), ref('killing_spree')]);
    // Bigger Guns no longer touches damageBp for machine guns.
    expect(snaps.map((s) => s.damageBp)).toEqual([12000, 14000, 16000, 16000, 16000]);
    // floor((4 + 1) * 1.0) = 5, then 6, 7, 8, 8
    expect(hits).toEqual([5, 6, 7, 8, 8]);
  });

  it('a carrier that dies in the same tick as its victim gains no stack', () => {
    // Pip (2 hp) kills a frail zippy (2 hp) that hits back the moment it is damaged (an environment
    // hit on pip in the same PROJECTILES phase), so both are at 0 hp when DEATHS runs.
    const revenge: EffectDef = {
      id: 'revenge',
      hooks: {
        onDamageTaken(ctx, self) {
          ctx.damage({ sourceId: self.id, targetId: 1, amount: 99, weapon: 'effect' });
        },
      },
    };
    const b = start(rulesWith(revenge), [
      unit(1, 'A', 'pip', 10, 10, [ref('still'), ref('frailer'), ref('killing_spree')]),
      unit(2, 'B', 'zippy', 10, 12, [ref('still'), ref('dazed'), ref('frail'), ref('revenge')]),
    ]);
    run(b, 20);
    const dies = ofType(b.events, 'die');
    expect(dies.map((d) => d.id).sort()).toEqual([1, 2]);
    expect(dies[0]!.tick).toBe(dies[1]!.tick);
    expect(dies.find((d) => d.id === 2)!.killerId).toBe(1);
    expect(dies.find((d) => d.id === 1)!.killerId).toBe(2);
    expect(unitById(b.state, 1).alive).toBe(false);
    expect(stacksOf(unitById(b.state, 1), 'spree')).toBe(0);
    expect(ofType(b.events, 'effect').filter((e) => e.effectId === 'spree')).toEqual([]);
  });

  it('killStack with a custom status: one stack per kill, capped by the status maxStacks', () => {
    const mark: EffectDef = { id: 'mark', maxStacks: 2, mods: [{ stat: 'speed', add: 1 }] };
    const ks: EffectDef = { id: 'ks', hooks: killStack({ statusId: 'mark' }) };
    const b = start(rulesWith(mark, ks), [unit(1, 'A', 'pip', 10, 10, [ref('still'), ref('ks')]), ...victims()]);
    run(b, 200);
    expect(unitById(b.state, 1).kills).toBe(5);
    expect(stacksOf(unitById(b.state, 1), 'mark')).toBe(2);
  });
});

// ---- Emergency Repair ------------------------------------------------------------------------

describe('emergency_repair', () => {
  // Patch (A, id 1) at (10, 10), centre (11000, 11000), radius 6000 (strict). Everyone is stunned
  // unless stated. Allies are hurt by setting hp directly.
  const scene = (patchFx: EffectRef[]): UnitSetup[] => [
    unit(1, 'A', 'patch', 10, 10, [...patchFx, ref('emergency_repair')]),
    unit(2, 'A', 'zippy', 6, 10, [ref('still'), ref('dazed')]), // dx 4000: inside
    unit(3, 'A', 'pip', 10, 6, [ref('still'), ref('dazed')]), // dy 4000: inside
    unit(4, 'A', 'bruno', 4, 10, [ref('still'), ref('dazed')]), // dx 6000: on the edge, outside
    unit(5, 'A', 'zippy', 2, 10, [ref('still'), ref('dazed')]), // dx 8000: outside
    unit(6, 'B', 'zippy', 10, 12, [ref('still'), ref('dazed')]), // enemy, dy 2000: inside the area
  ];

  function hurtScene(patchFx: EffectRef[]): Battle {
    const b = start(rulesWith(), scene(patchFx));
    unitById(b.state, 1).hp = 20; // the patch itself
    unitById(b.state, 2).hp = UNITS.zippy.maxHp - 10; // missing 10
    unitById(b.state, 3).hp = UNITS.pip.maxHp - 30; // missing 30
    unitById(b.state, 4).hp = 100;
    unitById(b.state, 5).hp = 5;
    unitById(b.state, 6).hp = 5;
    return b;
  }

  it('procs at ticks 200, 400, 600 with the radius, even when nobody needs healing', () => {
    const b = hurtScene([ref('dazed'), ref('still')]);
    run(b, 600);
    const procs = ofType(b.events, 'proc');
    expect(procs.map((p) => p.tick)).toEqual([200, 400, 600]);
    for (const p of procs) expect(p).toMatchObject({ id: 1, effectId: 'emergency_repair', radiusMilli: 6000 });
    // Everybody in reach is full by tick 400: the proc at 600 healed nobody.
    expect(ofType(b.events, 'heal').filter((h) => h.tick === 600)).toEqual([]);
  });

  it('heals every damaged ally inside the radius by min(15, missing hp), and nobody else', () => {
    const b = hurtScene([ref('dazed'), ref('still')]);
    run(b, 600);
    const heals = ofType(b.events, 'heal');
    expect(heals.every((h) => h.sourceId === 1)).toBe(true);
    expect(heals.map((h) => [h.tick, h.targetId, h.amount, h.hp])).toEqual([
      [200, 2, 10, UNITS.zippy.maxHp],
      [200, 3, 15, UNITS.pip.maxHp - 15],
      [400, 3, 15, UNITS.pip.maxHp],
    ]);
    // proc comes before the heals of its tick
    const at200 = b.events.filter((e) => e.tick === 200 && (e.type === 'proc' || e.type === 'heal')).map((e) => e.type);
    expect(at200).toEqual(['proc', 'heal', 'heal']);
    expect(unitById(b.state, 1).hp).toBe(20); // the patch does not heal itself
    expect(unitById(b.state, 4).hp).toBe(100); // edge of the area: outside
    expect(unitById(b.state, 5).hp).toBe(5);
    expect(unitById(b.state, 6).hp).toBe(5); // enemy
  });

  it('works alongside the normal single-target heal', () => {
    // A stompy (260 hp) at 1 hp is healed 2 at a time by the Patch (interval 10) and 15 by the pulse.
    const units = [
      unit(1, 'A', 'patch', 10, 10, [ref('still'), ref('emergency_repair')]),
      unit(2, 'A', 'stompy', 10, 6, [ref('still'), ref('dazed')]),
      unit(3, 'B', 'zippy', 30, 20, [ref('still'), ref('dazed')]),
    ];
    const b = start(rulesWith(), units);
    unitById(b.state, 2).hp = 1;
    run(b, 400);
    const heals = ofType(b.events, 'heal').filter((h) => h.sourceId === 1 && h.targetId === 2);
    const pulse = heals.filter((h) => h.amount === 15);
    expect(pulse.map((h) => h.tick)).toEqual([200, 400]);
    const normal = heals.filter((h) => h.amount === 2);
    expect(normal.length).toBeGreaterThan(30);
    expect(normal.some((h) => h.tick < 200)).toBe(true);
    expect(heals.length).toBe(pulse.length + normal.length);
    expect(unitById(b.state, 2).hp).toBe(1 + 15 * 2 + 2 * normal.length);
  });

  it('pulseHeal with custom numbers: amount and radius come from the params', () => {
    const def: EffectDef = { id: 'pulse', periodTicks: 50, hooks: pulseHeal({ id: 'pulse', radiusMilli: 4500, amount: 7 }) };
    const b = start(rulesWith(def), [
      unit(1, 'A', 'patch', 10, 10, [ref('still'), ref('dazed'), ref('pulse')]),
      unit(2, 'A', 'pip', 10, 6, [ref('still'), ref('dazed')]), // dy 4000: inside
      unit(3, 'A', 'pip', 4, 10, [ref('still'), ref('dazed')]), // dx 6000: outside
      unit(4, 'B', 'zippy', 30, 20, [ref('still'), ref('dazed')]),
    ]);
    unitById(b.state, 2).hp = 10;
    unitById(b.state, 3).hp = 10;
    run(b, 100);
    expect(ofType(b.events, 'proc').map((p) => [p.tick, p.radiusMilli, p.effectId])).toEqual([
      [50, 4500, 'pulse'],
      [100, 4500, 'pulse'],
    ]);
    expect(unitById(b.state, 2).hp).toBe(24);
    expect(unitById(b.state, 3).hp).toBe(10);
  });
});

// ---- Recharge --------------------------------------------------------------------------------

describe('recharge', () => {
  // Shelly (A, id 1) hurt by environment hits; a dazed enemy keeps the battle open.
  const duel = (fx: EffectRef[]): UnitSetup[] => [
    unit(1, 'A', 'shelly', 10, 8, [ref('still'), ...fx]),
    unit(2, 'B', 'zippy', 30, 20, [ref('still'), ref('dazed')]),
  ];
  const rechargeEvents = (b: Battle): [number, number][] =>
    ofType(b.events, 'shield')
      .filter((s) => s.absorbed === 0)
      .map((s) => {
        expect(s).toMatchObject({ id: 1, targetId: 1 });
        return [s.tick, s.shield];
      });

  it('after the bubble took damage, +20 shield every 100 ticks up to 60, then nothing', () => {
    // One environment hit of 45 at tick 5: floor(45 * 1) - armour 2 = 43 absorbed, 17 left.
    const b = start(rulesWith(hurt('hit45', [45])), duel([ref('hit45'), ref('recharge')]));
    run(b, 600);
    const absorbed = ofType(b.events, 'shield').filter((s) => s.absorbed > 0);
    expect(absorbed.map((s) => [s.tick, s.absorbed, s.shield])).toEqual([[5, 43, 17]]);
    expect(rechargeEvents(b)).toEqual([
      [100, 37],
      [200, 57],
      [300, 60],
    ]);
    expect(unitById(b.state, 1).shield).toBe(60);
    expect(unitById(b.state, 1).hp).toBe(UNITS.shelly.maxHp);
  });

  it('is capped at stats.shield, 100 with thick_bubble', () => {
    const b = start(rulesWith(hurt('hit45', [45])), duel([ref('thick_bubble'), ref('hit45'), ref('recharge')]));
    expect(unitById(b.state, 1).shield).toBe(100);
    run(b, 700);
    expect(rechargeEvents(b)).toEqual([
      [100, 77],
      [200, 97],
      [300, 100],
    ]);
  });

  it('emits nothing at full shield', () => {
    const b = start(rulesWith(), duel([ref('recharge')]));
    run(b, 400);
    expect(ofType(b.events, 'shield')).toEqual([]);
    expect(unitById(b.state, 1).shield).toBe(60);
  });

  it('refills from 0, after which the bubble halves and absorbs shell damage again', () => {
    // Enemy zippy 2 lobs a 'bomb' hit of 20 at the shelly at ticks 5 and 305.
    const shell: EffectDef = {
      id: 'shell',
      periodTicks: 5,
      hooks: {
        onPeriodic(ctx, self) {
          if (ctx.state.tick === 5 || ctx.state.tick === 305) ctx.damage({ sourceId: self.id, targetId: 1, amount: 20, weapon: 'bomb' });
        },
      },
    };
    const b = start(rulesWith(shell), [
      unit(1, 'A', 'shelly', 10, 8, [ref('still'), ref('recharge')]),
      unit(2, 'B', 'zippy', 12, 12, [ref('still'), ref('dazed'), ref('fat'), ref('shell')]),
    ]);
    unitById(b.state, 1).shield = 0;
    runTo(b, 5);
    // No bubble: full damage floor(20) - armour 2 = 18.
    expect(ofType(b.events, 'damage').filter((d) => d.targetId === 1).map((d) => [d.tick, d.amount, d.hp])).toEqual([[5, 18, UNITS.shelly.maxHp - 18]]);
    run(b, 300 - 5);
    expect(rechargeEvents(b)).toEqual([
      [100, 20],
      [200, 40],
      [300, 60],
    ]);
    runTo(b, 305);
    // Bubble up: takenBp halved, floor(20 * 0.5) - 2 = 8, all absorbed by the bubble.
    expect(ofType(b.events, 'shield').filter((s) => s.absorbed > 0).map((s) => [s.tick, s.absorbed, s.shield])).toEqual([[305, 8, 52]]);
    expect(ofType(b.events, 'damage').filter((d) => d.targetId === 1)).toHaveLength(1);
    expect(unitById(b.state, 1).hp).toBe(UNITS.shelly.maxHp - 18);
  });

  it('shieldRecharge with a custom amount and period', () => {
    const def: EffectDef = { id: 'rc', periodTicks: 10, hooks: shieldRecharge({ amount: 25 }) };
    const b = start(rulesWith(def), duel([ref('rc')]));
    unitById(b.state, 1).shield = 5;
    run(b, 30);
    expect(rechargeEvents(b)).toEqual([
      [10, 30],
      [20, 55],
      [30, 60],
    ]);
  });
});

// ---- Iron Will -------------------------------------------------------------------------------

describe('iron_will', () => {
  // Bruno (A, id 1, armour 2) takes environment hits of raw 30: 28 normally.
  const duel = (fx: EffectRef[]): UnitSetup[] => [
    unit(1, 'A', 'bruno', 10, 8, [ref('still'), ref('dazed'), ...fx]),
    unit(2, 'B', 'zippy', 30, 20, [ref('still'), ref('dazed')]),
  ];
  const damageTo1 = (b: Battle): [number, number][] =>
    ofType(b.events, 'damage').filter((d) => d.targetId === 1).map((d) => [d.amount, d.hp]);

  it('hits at or above 50% hp are unchanged, below 50% takenBp is 7000; the check uses hp before the hit', () => {
    const b = start(rulesWith(hurt('h30', [30, 30, 30, 30, 30])), duel([ref('iron_will'), ref('h30')]));
    unitById(b.state, 1).hp = 178; // threshold is half of the bruno's max hp (122)
    run(b, 30);
    // 178 -> 150 -> 122 -> 94 (hp 122 before the third hit is >= 122: full 28) -> 75 -> 56 (19 each)
    expect(damageTo1(b)).toEqual([
      [28, 150],
      [28, 122],
      [28, 94],
      [19, 75],
      [19, 56],
    ]);
  });

  it('exactly 50% hp is not below the threshold; one hp less is', () => {
    const at = (hp: number): number => {
      const b = start(rulesWith(hurt('h30', [30])), duel([ref('iron_will'), ref('h30')]));
      unitById(b.state, 1).hp = hp;
      run(b, 5);
      return ofType(b.events, 'damage').filter((d) => d.targetId === 1)[0]!.amount;
    };
    const half = UNITS.bruno.maxHp / 2;
    expect(at(half)).toBe(28);
    expect(at(half - 1)).toBe(19);
  });

  it('without the upgrade the same hits stay at 28', () => {
    const b = start(rulesWith(hurt('h30', [30, 30, 30, 30, 30])), duel([ref('h30')]));
    unitById(b.state, 1).hp = 60;
    run(b, 30);
    // 60 -> 32 -> 4 -> 0: every hit is the full 28 (the last one is not capped in the event).
    expect(damageTo1(b).map(([a]) => a)).toEqual([28, 28, 28]);
  });

  it('is additive with damage_reduction: takenBp 10000 - 1000 - 3000 = 6000', () => {
    const b = start(rulesWith(hurt('h30', [30])), duel([ref('damage_reduction'), ref('iron_will'), ref('h30')]));
    unitById(b.state, 1).hp = 60;
    run(b, 5);
    expect(damageTo1(b)).toEqual([[16, 44]]); // floor(30 * 0.6) - 2
  });

  it('is additive with wrecked: takenBp 10000 + 1500 - 3000 = 8500, and 7500 with damage_reduction', () => {
    // Wrecked lowers max hp to 195 (floor(244 * 0.8)): the threshold is 97.5 hp.
    const lone = start(rulesWith(hurt('h30', [30])), duel([ref('wrecked'), ref('iron_will'), ref('h30')]));
    expect(unitById(lone.state, 1).stats.maxHp).toBe(195);
    unitById(lone.state, 1).hp = 59;
    run(lone, 5);
    expect(damageTo1(lone)).toEqual([[23, 36]]); // floor(30 * 0.85) - 2

    const all = start(rulesWith(hurt('h30', [30])), duel([ref('wrecked'), ref('damage_reduction'), ref('iron_will'), ref('h30')]));
    unitById(all.state, 1).hp = 59;
    run(all, 5);
    expect(damageTo1(all)).toEqual([[20, 39]]); // floor(30 * 0.75) - 2

    // At 98 hp (the lowest hp not below half of 195, which is 97.5) there is no reduction: 10000 + 1500 - 1000 = 10500.
    const half = start(rulesWith(hurt('h30', [30])), duel([ref('wrecked'), ref('damage_reduction'), ref('iron_will'), ref('h30')]));
    unitById(half.state, 1).hp = 98;
    run(half, 5);
    expect(damageTo1(half)).toEqual([[29, 69]]); // floor(30 * 1.05) - 2
  });

  it('lowHpGuard never takes takenBp below 0', () => {
    const def: EffectDef = { id: 'guard', hooks: lowHpGuard({ hpBp: 5000, takenAddBp: -20000 }) };
    const b = start(rulesWith(def, hurt('h30', [30])), duel([ref('guard'), ref('h30')]));
    unitById(b.state, 1).hp = 10;
    run(b, 5);
    // floor(30 * 0) - 2 < 1: the minimum damage of 1 applies.
    expect(damageTo1(b)).toEqual([[1, 9]]);
  });
});

// ---- Mega Bomb -------------------------------------------------------------------------------

describe('mega_bomb', () => {
  // Sparky (A, id 1) bombs a fat, stationary patch (B, id 2) 8 tiles away: bomb damage 30,
  // radius 2000, interval 40; every 3rd bomb is 60 damage, radius 3000.
  const duel = (fx: EffectRef[]): UnitSetup[] => [
    unit(1, 'A', 'sparky', 10, 6, [ref('still'), ...fx]),
    unit(2, 'B', 'patch', 10, 14, [ref('still'), ref('fat')]),
  ];
  type Fire = Extract<SimEvent, { type: 'fire' }>;
  const bombs = (b: Battle): Fire[] => ofType(b.events, 'fire').filter((f) => f.weapon === 'bomb' && f.gen === 0);

  function runToBombs(b: Battle, n: number): void {
    for (let i = 0; i < 1000 && bombs(b).length < n; i++) tick(b);
    if (bombs(b).length < n) throw new Error('not enough bombs');
  }

  it('the 3rd, 6th, ... bomb has splash radius 3000; the others 2000', () => {
    const b = start(rulesWith(), duel([ref('mega_bomb')]));
    runToBombs(b, 6);
    expect(bombs(b).slice(0, 6).map((f) => f.splashRadiusMilli)).toEqual([2000, 2000, 3000, 2000, 2000, 3000]);
    expect(unitById(b.state, 1).effects.find((e) => e.id === 'mega_bomb')!.counter).toBe(6);
  });

  it('without the upgrade every bomb has radius 2000', () => {
    const b = start(rulesWith(), duel([]));
    runToBombs(b, 6);
    expect(new Set(bombs(b).map((f) => f.splashRadiusMilli))).toEqual(new Set([2000]));
  });

  it('the big bomb deals double damage by the splash formula, the others normal', () => {
    const b = start(rulesWith(), duel([ref('mega_bomb')]));
    runToBombs(b, 6);
    runTo(b, bombs(b)[5]!.landTick);
    const edge = DEFAULT_RULES.tuning.splashEdgeBp;
    const c = unitCenter(unitById(b.state, 2));
    const expected = bombs(b)
      .slice(0, 6)
      .map((f, i) => {
        const dist = isqrt((c.x - f.toMilliX) ** 2 + (c.y - f.toMilliY) ** 2);
        const big = (i + 1) % 3 === 0;
        return Math.max(1, splashAmount(big ? 60 : 30, dist, big ? 3000 : 2000, edge));
      });
    const dmg = ofType(b.events, 'damage').filter((d) => d.targetId === 2 && d.weapon === 'bomb');
    expect(dmg.map((d) => d.amount)).toEqual(expected);
    expect(expected[2]!).toBeGreaterThan(expected[1]!);
  });

  it('the big bomb is a gen-0 shell of 60 damage and radius 3000', () => {
    const b = start(rulesWith(), duel([ref('mega_bomb')]));
    runToBombs(b, 3);
    const projs = b.state.projectiles.filter((p) => p.weapon === 'bomb');
    const third = projs.find((p) => p.id === bombs(b)[2]!.projectileId)!;
    expect(third.damage).toBe(mulBp(30, 20000));
    expect(third.damage).toBe(60);
    expect(third.splashRadius).toBe(3000);
    expect(third.gen).toBe(0);
    expect(third.source).toBe('');
  });

  it('secondary machine-gun attacks do not advance the count', () => {
    // Patch 3 tiles away: inside the bomb minimum range, so the sparky only uses its MG.
    const b = start(rulesWith(), [
      unit(1, 'A', 'sparky', 10, 9, [ref('still'), ref('mega_bomb')]),
      unit(2, 'B', 'patch', 10, 12, [ref('still'), ref('fat')]),
    ]);
    run(b, 100);
    expect(ofType(b.events, 'fire').filter((f) => f.weapon === 'mg').length).toBeGreaterThanOrEqual(10);
    expect(bombs(b)).toHaveLength(0);
    expect(unitById(b.state, 1).effects.find((e) => e.id === 'mega_bomb')!.counter).toBe(0);
  });

  it('draws no extra random numbers', () => {
    const withUp = start(rulesWith(), duel([ref('mega_bomb')]), 5);
    const without = start(rulesWith(), duel([]), 5);
    runToBombs(withUp, 3);
    runToBombs(without, 3);
    expect(withUp.state.tick).toBe(without.state.tick);
    expect(withUp.state.rngState).toBe(without.state.rngState);
    // The three bombs landed in the same places too.
    expect(bombs(withUp).map((f) => [f.toMilliX, f.toMilliY])).toEqual(bombs(without).map((f) => [f.toMilliX, f.toMilliY]));
  });

  it('with delayed_fuse the re-explosion of the mega bomb has radius 3000 and half of 60', () => {
    const b = start(rulesWith(), duel([ref('delayed_fuse'), ref('mega_bomb')]));
    runToBombs(b, 3);
    const third = bombs(b)[2]!;
    runTo(b, third.landTick);
    const re = ofType(b.events, 'fire').filter((f) => f.gen === 1 && f.tick === third.landTick);
    expect(re).toHaveLength(1);
    expect(re[0]!.splashRadiusMilli).toBe(3000);
    expect(re[0]!.landTick).toBe(third.landTick + 20);
    expect(b.state.projectiles.find((p) => p.id === re[0]!.projectileId)!.damage).toBe(30);
    // The first bomb's re-explosion is normal: radius 2000, damage 15.
    const first = bombs(b)[0]!;
    const reFirst = ofType(b.events, 'fire').filter((f) => f.gen === 1 && f.tick === first.landTick);
    expect(reFirst).toHaveLength(1);
    expect(reFirst[0]!.splashRadiusMilli).toBe(2000);
  });

  it('everyNthShot with custom numbers: every 2nd attack, +50% damage, +500 radius', () => {
    const def: EffectDef = { id: 'nth', hooks: everyNthShot({ weapon: 'bomb', every: 2, damageBp: 15000, radiusAdd: 500 }) };
    const b = start(rulesWith(def), duel([ref('nth')]));
    runToBombs(b, 4);
    expect(bombs(b).slice(0, 4).map((f) => f.splashRadiusMilli)).toEqual([2000, 2500, 2000, 2500]);
  });
});

// ---- Guard rail ------------------------------------------------------------------------------

describe('cluster_shot and barrage', () => {
  const battle = (effects: EffectRef[]): void => {
    createBattle(
      {
        map: flatMap(),
        roundSeed: 1,
        units: [unit(1, 'A', 'boomer', 4, 2, effects), unit(2, 'B', 'pip', 4, 20)],
      },
      DEFAULT_RULES,
    );
  };
  it('createBattle throws for both in either list order', () => {
    expect(() => battle([ref('cluster_shot'), ref('barrage')])).toThrow();
    expect(() => battle([ref('barrage'), ref('cluster_shot')])).toThrow();
  });
  it('each alone is fine', () => {
    expect(() => battle([ref('cluster_shot')])).not.toThrow();
    expect(() => battle([ref('barrage')])).not.toThrow();
  });
});

// ---- Determinism -----------------------------------------------------------------------------

describe('determinism with all five rare upgrades', () => {
  const units = (): UnitSetup[] => [
    unit(1, 'A', 'pip', 6, 8, [ref('killing_spree')]),
    unit(2, 'A', 'patch', 10, 8, [ref('emergency_repair')]),
    unit(3, 'A', 'shelly', 14, 8, [ref('recharge')]),
    unit(4, 'A', 'bruno', 18, 8, [ref('iron_will')]),
    unit(5, 'A', 'sparky', 22, 8, [ref('delayed_fuse'), ref('mega_bomb')]),
    unit(6, 'B', 'zippy', 6, 14),
    unit(7, 'B', 'zippy', 10, 14),
    unit(8, 'B', 'boomer', 14, 18),
    unit(9, 'B', 'stompy', 18, 14),
    unit(10, 'B', 'bruno', 22, 14),
  ];
  const input = (): { map: HeightMap; roundSeed: number; units: UnitSetup[]; maxTicks: number } => ({
    map: flatMap(),
    roundSeed: 4242,
    units: units(),
    maxTicks: 700,
  });

  it('the same battle twice gives identical events and state hash', () => {
    const go = (): { events: SimEvent[]; hash: number } => {
      const { world, state, events } = createBattle(input(), DEFAULT_RULES);
      const all = [...events];
      while (!state.ended) all.push(...step(world, state));
      return { events: all, hash: hashState(state) };
    };
    const a = go();
    const c = go();
    expect(a.events).toEqual(c.events);
    expect(a.hash).toBe(c.hash);
    expect(a.events.length).toBeGreaterThan(100);
    const r1 = simulate(input(), DEFAULT_RULES);
    const r2 = simulate(input(), DEFAULT_RULES);
    expect(r1.events).toEqual(r2.events);
    expect(r1.finalHash).toBe(r2.finalHash);
    expect(r1.events).toEqual(a.events);
    expect(r1.finalHash).toBe(a.hash);
  });

  it('the upgrades actually act in that battle', () => {
    const r = simulate(input(), DEFAULT_RULES);
    expect(ofType(r.events, 'fire').some((f) => f.weapon === 'bomb' && f.splashRadiusMilli === 3000)).toBe(true);
    expect(r.ticks).toBeGreaterThanOrEqual(200);
    expect(ofType(r.events, 'proc').some((p) => p.effectId === 'emergency_repair')).toBe(true);
  });
});
