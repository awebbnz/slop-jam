// Patch's melee wrench (S8b, Aidan's choice): heal first, never chase, hit what comes within reach.
import { describe, expect, it } from 'vitest';
import { PATCH_WRENCH, UNITS, WEAPONS } from '../src/data/units';
import { DEFAULT_RULES } from '../src/sim/rules';
import { createBattle, step } from '../src/sim/sim';
import type { EffectDef, EffectRef, HeightMap, SimEvent, SimRules, SimState, Side, UnitKind, UnitSetup, UnitState } from '../src/sim/types';

function flatMap(width = 36, height = 24): HeightMap {
  return { width, height, heights: new Int8Array(width * height) };
}
const STILL: EffectDef = { id: 'still', mods: [{ stat: 'speed', addBp: -10000 }] };
const still: EffectRef[] = [{ id: 'still', stacks: 1 }];
const RULES: SimRules = { ...DEFAULT_RULES, effects: { ...DEFAULT_RULES.effects, still: STILL } };

function unit(id: number, side: Side, kind: UnitKind, x: number, y: number, effects: EffectRef[] = []): UnitSetup {
  return { id, side, kind, x, y, stance: 'balanced', effects };
}
function ofType<T extends SimEvent['type']>(events: readonly SimEvent[], type: T): Extract<SimEvent, { type: T }>[] {
  return events.filter((e): e is Extract<SimEvent, { type: T }> => e.type === type);
}
function byId(state: SimState, id: number): UnitState {
  const u = state.units.find((x) => x.id === id);
  if (u === undefined) throw new Error(`no unit ${id}`);
  return u;
}
function run(units: UnitSetup[], ticks: number, setup?: (s: SimState) => void): { state: SimState; events: SimEvent[] } {
  const { world, state, events } = createBattle({ map: flatMap(), roundSeed: 1, units, maxTicks: 6000 }, RULES);
  setup?.(state);
  const all: SimEvent[] = [...events];
  while (state.tick < ticks && !state.ended) for (const e of step(world, state)) all.push(e);
  return { state, events: all };
}

describe('Patch melee data', () => {
  it('Patch carries the wrench as its secondary; melee is a direct, instant hit used standing still', () => {
    expect(UNITS.patch.primary).toBeNull();
    expect(UNITS.patch.secondary).toEqual(PATCH_WRENCH);
    expect(PATCH_WRENCH).toEqual({ weapon: 'melee', damage: 8, salvo: 1, interval: 20, range: 3 });
    expect(WEAPONS.melee).toMatchObject({ minRange: 0, flightTicksMin: 0, flightTicksMax: 0, splashRadius: 0, needsLos: true, fireWhileMoving: 'no' });
    expect(UNITS.patch.heal).not.toBeNull();
  });
});

describe('Patch melee in battle', () => {
  it('hits an enemy within reach once every 20 ticks for 8 minus armour', () => {
    // Rooted Patch with a rooted Pip right beside it (origins 2 apart: blocks touch).
    const { events } = run([unit(1, 'A', 'patch', 10, 10, still), unit(2, 'B', 'pip', 12, 10, still)], 100);
    const fires = ofType(events, 'fire').filter((f) => f.ownerId === 1);
    expect(fires.length).toBeGreaterThanOrEqual(4);
    for (const f of fires) expect(f.weapon).toBe('melee');
    for (let i = 1; i < fires.length; i++) expect(fires[i]!.tick - fires[i - 1]!.tick).toBe(20);
    const hits = ofType(events, 'damage').filter((d) => d.sourceId === 1);
    expect(hits.length).toBe(fires.filter((f) => f.landTick < 100).length);
    for (const h of hits) {
      expect(h.weapon).toBe('melee');
      expect(h.amount).toBe(8 - (UNITS.pip.armour ?? 0));
      expect(h.splash).toBe(false);
    }
  });

  it('reaches 3 tiles (any touching block, also diagonally) but not 4', () => {
    const diag = run([unit(1, 'A', 'patch', 10, 10, still), unit(2, 'B', 'pip', 12, 12, still)], 40);
    expect(ofType(diag.events, 'damage').some((d) => d.sourceId === 1)).toBe(true);
    const far = run([unit(1, 'A', 'patch', 10, 10, still), unit(2, 'B', 'pip', 14, 10, still)], 200);
    expect(ofType(far.events, 'fire').filter((f) => f.ownerId === 1)).toEqual([]);
  });

  it('heals and swings on separate cooldowns in the same battle', () => {
    // Patch beside an enemy Pip and a hurt ally Bruno; all rooted.
    const { events } = run(
      [unit(1, 'A', 'patch', 10, 10, still), unit(2, 'B', 'pip', 12, 10, still), unit(3, 'A', 'bruno', 8, 10, still)],
      60,
      (s) => {
        byId(s, 3).hp = 100;
      },
    );
    expect(ofType(events, 'heal').filter((h) => h.sourceId === 1).length).toBeGreaterThan(0);
    expect(ofType(events, 'fire').filter((f) => f.ownerId === 1).length).toBeGreaterThan(0);
  });

  it('a lone Patch never walks toward an enemy out of reach (it holds)', () => {
    const { state, events } = run([unit(1, 'A', 'patch', 10, 4), unit(2, 'B', 'pip', 10, 18, still)], 400);
    expect(ofType(events, 'move').filter((m) => m.id === 1)).toEqual([]);
    const p = byId(state, 1);
    expect([p.x, p.y]).toEqual([10, 4]);
  });

  it('heal first: with a hurt ally far away it walks to the ally even with an enemy in reach', () => {
    const { state } = run([unit(1, 'A', 'patch', 10, 10), unit(2, 'B', 'pip', 12, 10, still), unit(3, 'A', 'bruno', 30, 2, still)], 200, (s) => {
      byId(s, 3).hp = 100;
    });
    const p = byId(state, 1);
    expect((p.x - 30) ** 2 + (p.y - 2) ** 2).toBeLessThan((10 - 30) ** 2 + (10 - 2) ** 2);
  });
});
