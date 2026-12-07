// S8 tuning pass (docs/07-open-questions.md "Decided at the start of S8"): Bigger Guns gives
// machine-gun bullets +1 instead of +15%, and the longer evade delay lets artillery hit a Bruno.
import { describe, expect, it } from 'vitest';
import { COMBAT } from '../src/data/combat';
import { DEFAULT_RULES } from '../src/sim/rules';
import { createBattle, simulate, step } from '../src/sim/sim';
import type { EffectDef, EffectRef, HeightMap, SimEvent, SimRules, Side, Stance, UnitKind, UnitSetup } from '../src/sim/types';

function flatMap(): HeightMap {
  return { width: 36, height: 24, heights: new Int8Array(36 * 24) };
}
const ref = (id: string): EffectRef => ({ id, stacks: 1 });
function unit(id: number, side: Side, kind: UnitKind, x: number, y: number, effects: EffectRef[] = [], stance: Stance = 'balanced'): UnitSetup {
  return { id, side, kind, x, y, stance, effects };
}
const STILL: EffectDef = { id: 'still', mods: [{ stat: 'speed', addBp: -10000 }] };
const DAZED: EffectDef = { id: 'dazed', mods: [{ stat: 'speed', addBp: -10000 }, { stat: 'stun', add: 1 }] };
const TANK: EffectDef = { id: 'tank', mods: [{ stat: 'maxHp', addBp: 90000 }] };
const RULES: SimRules = { ...DEFAULT_RULES, effects: { ...DEFAULT_RULES.effects, still: STILL, dazed: DAZED, tank: TANK } };

function run(units: UnitSetup[], ticks: number): SimEvent[] {
  const { world, state, events } = createBattle({ map: flatMap(), roundSeed: 1, units, maxTicks: 5000 }, RULES);
  const all = [...events];
  for (let i = 0; i < ticks; i++) all.push(...step(world, state));
  return all;
}
const damageBy = (events: readonly SimEvent[], source: number, weapon: string): number[] =>
  events.flatMap((e) => (e.type === 'damage' && e.sourceId === source && e.weapon === weapon ? [e.amount] : []));

describe('Bigger Guns (S8)', () => {
  // A still Zippy (twin MG, 3 damage) shoots a dazed, armour-0 Pip two tiles away.
  const zippyShoots = (fx: EffectRef[]) =>
    damageBy(run([unit(1, 'A', 'zippy', 10, 10, [ref('still'), ...fx]), unit(2, 'B', 'pip', 10, 12, [ref('dazed'), ref('tank')])], 20), 1, 'mg');

  it('a Zippy bullet does 3 without it and 4 with it (it used to stay at 3)', () => {
    expect(new Set(zippyShoots([]))).toEqual(new Set([3]));
    const up = zippyShoots([ref('damage_up')]);
    expect(up.length).toBeGreaterThanOrEqual(3);
    expect(new Set(up)).toEqual(new Set([4]));
  });

  it('other weapons still get +15%: a Sparky bomb', () => {
    // Bombs splash, so compare the largest hit with and without (same seed, same landing).
    const bomb = (fx: EffectRef[]) =>
      Math.max(...damageBy(run([unit(1, 'A', 'sparky', 10, 4, [ref('still'), ...fx]), unit(2, 'B', 'stompy', 10, 12, [ref('dazed'), ref('tank')])], 120), 1, 'bomb'));
    const base = bomb([]);
    const up = bomb([ref('damage_up')]);
    // Stompy armour 3: final = floor(raw * dealt) - 3, so the raw part grows by 15% (rounded down).
    expect(up).toBeGreaterThan(base);
    expect(up + 3).toBe(Math.floor(((base + 3) * 11500) / 10000));
  });
});

describe('artillery against a Balanced Bruno (S8 evade delay)', () => {
  it(`evade delay is ${COMBAT.evadeDelayTicks} ticks`, () => {
    expect(COMBAT.evadeDelayTicks).toBe(8);
  });

  for (const gun of ['stompy', 'boomer'] as const) {
    it(`a lone ${gun} hits a Balanced Bruno with artillery in a 1 v 1`, () => {
      const r = simulate({ map: flatMap(), roundSeed: 1, units: [unit(1, 'A', 'bruno', 17, 2), unit(2, 'B', gun, 17, 20)], maxTicks: 1800 }, RULES);
      const shells = r.events.filter((e) => e.type === 'damage' && e.sourceId === 2 && e.targetId === 1 && e.weapon === 'artillery');
      expect(shells.length).toBeGreaterThan(0);
    });
  }
});
