// Armour Piercing minimum damage and Barrage on every 3rd attack (decided after the S6 review).
import { describe, expect, it } from 'vitest';
import { DEFAULT_RULES } from '../src/sim/rules';
import { createBattle, step } from '../src/sim/sim';
import type { EffectDef, EffectRef, HeightMap, SimEvent, SimRules, Side, UnitKind, UnitSetup } from '../src/sim/types';

const STILL: EffectDef = { id: 'still', mods: [{ stat: 'speed', addBp: -10000 }] };
const FAT: EffectDef = { id: 'fat', mods: [{ stat: 'maxHp', add: 5000 }] };
const RULES: SimRules = { ...DEFAULT_RULES, effects: { ...DEFAULT_RULES.effects, still: STILL, fat: FAT } };

function flatMap(): HeightMap {
  return { width: 36, height: 24, heights: new Int8Array(36 * 24) };
}
function unit(id: number, side: Side, kind: UnitKind, x: number, y: number, fx: string[] = []): UnitSetup {
  const effects: EffectRef[] = fx.map((f) => ({ id: f, stacks: 1 }));
  return { id, side, kind, x, y, stance: 'aggressive', effects };
}
function run(units: UnitSetup[], ticks: number): SimEvent[] {
  const { world, state, events } = createBattle({ map: flatMap(), roundSeed: 7, units, maxTicks: 5000 }, RULES);
  const all = [...events];
  for (let i = 0; i < ticks; i++) all.push(...step(world, state));
  return all;
}
/** Damage amounts dealt by unit 1 with its machine gun. */
function mgHits(attacker: UnitKind, fx: string[], target: UnitKind): number[] {
  const events = run([unit(1, 'A', attacker, 10, 9, [...fx, 'still']), unit(2, 'B', target, 10, 12, ['still', 'fat'])], 40);
  return events.flatMap((e) => (e.type === 'damage' && e.sourceId === 1 && e.weapon === 'mg' ? [e.amount] : []));
}

describe('armour piercing: half armour, at least 2 per bullet', () => {
  const cases: [UnitKind, UnitKind, number, number][] = [
    // attacker, target, without, with
    ['zippy', 'patch', 3, 3], // armour 0
    ['zippy', 'sparky', 2, 2], // armour 1 stays 1
    ['zippy', 'bruno', 1, 2], // armour 2 -> 1
    ['zippy', 'stompy', 1, 2], // armour 3 -> 2: 3 - 2 = 1, raised to the minimum 2
    ['pip', 'bruno', 2, 3],
    ['pip', 'stompy', 1, 2],
    ['shelly', 'stompy', 1, 2],
  ];
  for (const [a, t, without, withAp] of cases) {
    it(`${a} against ${t}: ${without} -> ${withAp}`, () => {
      const plain = mgHits(a, [], t);
      const ap = mgHits(a, ['armour_piercing'], t);
      expect(plain.length).toBeGreaterThan(3);
      expect(new Set(plain)).toEqual(new Set([without]));
      expect(new Set(ap)).toEqual(new Set([withAp]));
    });
  }
  it("stompy's shells keep the normal minimum; only its backup gun is changed", () => {
    const events = run([unit(1, 'A', 'stompy', 10, 2, ['armour_piercing', 'still']), unit(2, 'B', 'bruno', 10, 14, ['still', 'fat'])], 200);
    const plain = run([unit(1, 'A', 'stompy', 10, 2, ['still']), unit(2, 'B', 'bruno', 10, 14, ['still', 'fat'])], 200);
    const shells = (ev: SimEvent[]) => ev.flatMap((e) => (e.type === 'damage' && e.weapon === 'artillery' ? [e.amount] : []));
    expect(shells(events).length).toBeGreaterThan(0);
    expect(shells(events)).toEqual(shells(plain));
  });
});

describe('barrage: every 3rd attack', () => {
  it('attacks 1 and 2 fire one shell, attack 3 fires three on one spot, and so on', () => {
    const events = run([unit(1, 'A', 'boomer', 10, 2, ['barrage', 'still']), unit(2, 'B', 'patch', 10, 14, ['still', 'fat'])], 420);
    const byTick = new Map<number, Extract<SimEvent, { type: 'fire' }>[]>();
    for (const e of events) {
      if (e.type !== 'fire' || e.ownerId !== 1) continue;
      byTick.set(e.tick, [...(byTick.get(e.tick) ?? []), e]);
    }
    const attacks = [...byTick.values()];
    expect(attacks.length).toBeGreaterThanOrEqual(6);
    expect(attacks.slice(0, 6).map((a) => a.length)).toEqual([1, 1, 3, 1, 1, 3]);
    const big = attacks[2]!;
    expect(big.map((f) => f.gen)).toEqual([0, 1, 1]);
    expect(big.map((f) => f.landTick - big[0]!.landTick)).toEqual([0, 8, 16]);
    expect(new Set(big.map((f) => `${f.toMilliX},${f.toMilliY}`)).size).toBe(1);
  });
  it('fires the same first shells as a boomer without it (no extra random draws)', () => {
    const fires = (fx: string[]) =>
      run([unit(1, 'A', 'boomer', 10, 2, [...fx, 'still']), unit(2, 'B', 'patch', 10, 14, ['still', 'fat'])], 420).flatMap((e) =>
        e.type === 'fire' && e.gen === 0 ? [[e.tick, e.toMilliX, e.toMilliY, e.landTick]] : [],
      );
    expect(fires(['barrage'])).toEqual(fires([]));
  });
});
