import { describe, expect, it } from 'vitest';
import { assertCanonical, hashState } from '../src/sim/hash';
import { createBattle, simulate, step } from '../src/sim/sim';
import { DEFAULT_RULES } from '../src/sim/rules';
import { generateTerrain } from '../src/sim/terrain';
import { hasLineOfSight, inRange } from '../src/sim/vision';
import { blockHeight, blockInBounds } from '../src/sim/types';
import type {
  EffectDef,
  EffectRef,
  HeightMap,
  SimEvent,
  SimInput,
  SimRules,
  SimState,
  SimWorld,
  Side,
  UnitKind,
  UnitSetup,
  UnitState,
} from '../src/sim/types';

// ---- helpers ---------------------------------------------------------------------------------

function flatMap(width = 36, height = 24): HeightMap {
  return { width, height, heights: new Int8Array(width * height) };
}

function mapWith(width: number, height: number, f: (x: number, y: number) => number): HeightMap {
  const heights = new Int8Array(width * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) heights[y * width + x] = f(x, y);
  return { width, height, heights };
}

function unit(id: number, side: Side, kind: UnitKind, x: number, y: number, effects: EffectRef[] = []): UnitSetup {
  return { id, side, kind, x, y, stance: 'balanced', effects };
}

const STILL: EffectDef = { id: 'still', mods: [{ stat: 'speed', addBp: -10000 }] };
const still: EffectRef[] = [{ id: 'still', stacks: 1 }];

function rulesWith(...defs: EffectDef[]): SimRules {
  const effects: Record<string, EffectDef> = { ...DEFAULT_RULES.effects };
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

function mkInput(units: UnitSetup[], map: HeightMap = flatMap(), extra: Partial<SimInput> = {}): SimInput {
  return { map, roundSeed: 1, units, ...extra };
}

// ---- 1. createBattle validation --------------------------------------------------------------

describe('createBattle validation', () => {
  const ok = [unit(1, 'A', 'zippy', 2, 2), unit(2, 'B', 'zippy', 2, 20)];
  const build = (units: UnitSetup[], rules?: SimRules): unknown => createBattle(mkInput(units), rules);

  it('accepts a valid input', () => {
    expect(() => build(ok)).not.toThrow();
  });
  it('throws on duplicate ids', () => {
    expect(() => build([unit(1, 'A', 'zippy', 2, 2), unit(1, 'B', 'zippy', 2, 20)])).toThrow();
  });
  it('throws on id 0', () => {
    expect(() => build([unit(0, 'A', 'zippy', 2, 2), unit(2, 'B', 'zippy', 2, 20)])).toThrow();
  });
  it('throws on id > 32767 and accepts 32767', () => {
    expect(() => build([unit(32768, 'A', 'zippy', 2, 2), unit(2, 'B', 'zippy', 2, 20)])).toThrow();
    expect(() => build([unit(32767, 'A', 'zippy', 2, 2), unit(2, 'B', 'zippy', 2, 20)])).not.toThrow();
  });
  it('throws on a block that sticks off the board (x = width - 1, y = height - 1)', () => {
    expect(() => build([unit(1, 'A', 'zippy', 35, 2), unit(2, 'B', 'zippy', 2, 20)])).toThrow();
    expect(() => build([unit(1, 'A', 'zippy', 2, 2), unit(2, 'B', 'zippy', 2, 23)])).toThrow();
    expect(() => build([unit(1, 'A', 'zippy', 34, 22), unit(2, 'B', 'zippy', 2, 20)])).not.toThrow();
  });
  it('throws on overlapping footprints, accepts touching ones', () => {
    expect(() => build([unit(1, 'A', 'zippy', 2, 2), unit(2, 'B', 'zippy', 3, 3)])).toThrow();
    expect(() => build([unit(1, 'A', 'zippy', 2, 2), unit(2, 'B', 'zippy', 4, 2)])).not.toThrow();
  });
  it('throws on an unknown effect id', () => {
    expect(() => build([unit(1, 'A', 'zippy', 2, 2, [{ id: 'nope', stacks: 1 }]), ok[1]!])).toThrow();
  });
  it('throws when an effect is listed twice', () => {
    const w: EffectRef = { id: 'wrecked', stacks: 1 };
    expect(() => build([unit(1, 'A', 'zippy', 2, 2, [w, w]), ok[1]!])).toThrow();
  });
  it('throws on stacks 0 and on stacks above maxStacks', () => {
    expect(() => build([unit(1, 'A', 'zippy', 2, 2, [{ id: 'wrecked', stacks: 0 }]), ok[1]!])).toThrow();
    expect(() => build([unit(1, 'A', 'zippy', 2, 2, [{ id: 'wrecked', stacks: 2 }]), ok[1]!])).toThrow();
  });
  it('throws when one effect excludes another on the same unit', () => {
    const rules = rulesWith({ id: 'fire', excludes: ['ice'] }, { id: 'ice' });
    const both = [unit(1, 'A', 'zippy', 2, 2, [{ id: 'fire', stacks: 1 }, { id: 'ice', stacks: 1 }]), ok[1]!];
    expect(() => build(both, rules)).toThrow();
    const reversed = [unit(1, 'A', 'zippy', 2, 2, [{ id: 'ice', stacks: 1 }, { id: 'fire', stacks: 1 }]), ok[1]!];
    expect(() => build(reversed, rules)).toThrow();
    expect(() => build([unit(1, 'A', 'zippy', 2, 2, [{ id: 'fire', stacks: 1 }]), ok[1]!], rules)).not.toThrow();
  });
  it('accepts units in any id order and stores them sorted by id', () => {
    const { state, events } = createBattle(
      mkInput([unit(30, 'B', 'pip', 10, 20), unit(7, 'A', 'zippy', 2, 2), unit(12, 'B', 'bruno', 20, 20), unit(3, 'A', 'boomer', 8, 2)]),
    );
    expect(state.units.map((u) => u.id)).toEqual([3, 7, 12, 30]);
    expect(ofType(events, 'spawn').map((e) => e.id)).toEqual([3, 7, 12, 30]);
  });
});

// ---- 2. tick 0 -------------------------------------------------------------------------------

describe('tick 0', () => {
  it('emits one spawn event per unit in id order with facing and full hp', () => {
    const { state, events } = createBattle(
      mkInput([unit(5, 'B', 'shelly', 4, 20), unit(2, 'A', 'pip', 4, 2), unit(9, 'A', 'stompy', 10, 2), unit(1, 'B', 'patch', 10, 20)]),
    );
    expect(state.tick).toBe(0);
    expect(events.every((e) => e.type === 'spawn' && e.tick === 0)).toBe(true);
    const spawns = ofType(events, 'spawn');
    expect(spawns.map((e) => e.id)).toEqual([1, 2, 5, 9]);
    for (const s of spawns) {
      expect(s.facing).toBe(s.side === 'A' ? 0 : 2);
      const u = unitById(state, s.id);
      expect(u.facing).toBe(s.facing);
      expect(u.hp).toBe(DEFAULT_RULES.units[u.kind].maxHp);
      expect(s.hp).toBe(u.hp);
      expect(s.maxHp).toBe(u.stats.maxHp);
      expect(u.hp).toBe(u.stats.maxHp);
      expect(s.x).toBe(u.x);
      expect(s.y).toBe(u.y);
    }
  });
  it("applies 'wrecked' at spawn: maxHp floor(base * 0.8), damageBp 11000, damageTakenBp 11500", () => {
    const w: EffectRef[] = [{ id: 'wrecked', stacks: 1 }];
    const kinds: UnitKind[] = ['zippy', 'pip', 'shelly', 'bruno', 'boomer'];
    const units = kinds.map((k, i) => unit(i + 1, 'A', k, 2 + i * 3, 2, w));
    units.push(unit(10, 'B', 'zippy', 2, 20));
    const { state, events } = createBattle(mkInput(units));
    for (const k of kinds) {
      const u = state.units.find((x) => x.kind === k && x.side === 'A')!;
      const expected = Math.floor((DEFAULT_RULES.units[k].maxHp * 8000) / 10000);
      expect(u.stats.maxHp).toBe(expected);
      expect(u.hp).toBe(expected);
      expect(u.stats.damageBp).toBe(11000);
      expect(u.stats.damageTakenBp).toBe(11500);
      expect(u.stats.splashTakenBp).toBe(10000);
    }
    const zippyWrecked = Math.floor((DEFAULT_RULES.units.zippy.maxHp * 8000) / 10000);
    const pipWrecked = Math.floor((DEFAULT_RULES.units.pip.maxHp * 8000) / 10000);
    expect(unitById(state, 1).stats.maxHp).toBe(zippyWrecked); // zippy 31 -> 24
    expect(unitById(state, 2).stats.maxHp).toBe(pipWrecked); // pip 56 -> 44
    expect(ofType(events, 'spawn')[0]!.maxHp).toBe(zippyWrecked);
    expect(unitById(state, 10).stats.damageBp).toBe(10000);
  });
});

// ---- 3. milestone: two squads walk toward each other and stop at range ------------------------

describe('two squads walk toward each other and stop at range', () => {
  const kinds: UnitKind[] = ['zippy', 'pip', 'bruno', 'boomer'];
  const xs = [8, 12, 16, 20];
  // This describe tests movement only: a test-only effect cancels every shot.
  const HOLDFIRE: EffectDef = {
    id: 'holdfire',
    hooks: {
      onFire: (_c, _s, _f, plan) => {
        plan.shots = [];
      },
    },
  };
  const hold: EffectRef[] = [{ id: 'holdfire', stacks: 1 }];
  const units: UnitSetup[] = [
    ...kinds.map((k, i) => unit(i + 1, 'A', k, xs[i]!, 2, hold)),
    ...kinds.map((k, i) => unit(i + 5, 'B', k, xs[i]!, 20, hold)),
  ];
  const result = simulate(mkInput(units, flatMap(), { maxTicks: 600 }), rulesWith(HOLDFIRE));
  const { finalState: fs } = result;
  const world: SimWorld = { map: flatMap(), rules: DEFAULT_RULES };

  it('units move, and the battle times out as a draw at tick 600', () => {
    expect(ofType(result.events, 'move').length).toBeGreaterThan(0);
    expect(result.endReason).toBe('timeout');
    expect(result.winner).toBe('draw');
    expect(result.ticks).toBe(600);
    expect(ofType(result.events, 'damage')).toHaveLength(0);
  });
  it('nobody is mid-step at the end and nothing moves in the last 100 ticks', () => {
    for (const u of fs.units) {
      expect(u.moveCost).toBe(0);
      expect(u.moveProgress).toBe(0);
      expect(u.toX).toBe(u.x);
      expect(u.toY).toBe(u.y);
    }
    const moves = ofType(result.events, 'move');
    expect(moves.some((m) => m.tick > 500)).toBe(false);
    expect(Math.max(...moves.map((m) => m.tick))).toBeGreaterThan(20);
  });
  it('every unit has a target within its range', () => {
    for (const u of fs.units) {
      expect(u.targetId).not.toBe(0);
      const t = unitById(fs, u.targetId);
      expect(t.side).not.toBe(u.side);
      const d2 = (u.x - t.x) ** 2 + (u.y - t.y) ** 2;
      expect(d2, `unit ${u.id} (${u.kind}) to ${t.id}`).toBeLessThanOrEqual(u.stats.range ** 2);
      expect(inRange(world.map, DEFAULT_RULES.tuning, u.stats.range, u.x, u.y, t.x, t.y)).toBe(true);
    }
  });
  it('the shortest-range unit of each side did not walk further in than needed', () => {
    for (const side of ['A', 'B'] as const) {
      const u = fs.units.find((x) => x.side === side && x.kind === 'zippy')!;
      const t = unitById(fs, u.targetId);
      const dist = Math.sqrt((u.x - t.x) ** 2 + (u.y - t.y) ** 2);
      expect(dist).toBeGreaterThan(u.stats.range - 2);
    }
  });
});

// ---- 4. invariants after every tick ----------------------------------------------------------

describe('invariants after every tick (12 v 12 on generated terrain)', () => {
  const kinds: UnitKind[] = ['zippy', 'pip', 'patch', 'shelly', 'bruno', 'sparky', 'boomer', 'stompy'];
  function crowd(): UnitSetup[] {
    const units: UnitSetup[] = [];
    for (let i = 0; i < 12; i++) {
      const x = 3 + (i % 6) * 5;
      units.push(unit(i + 1, 'A', kinds[i % 8]!, x, i < 6 ? 2 : 6));
      units.push(unit(i + 101, 'B', kinds[(i + 3) % 8]!, x, i < 6 ? 19 : 15));
    }
    return units;
  }

  for (const seed of [1, 2, 3]) {
    it(`terrain seed ${seed}: reservations, bounds, adjacency, ordering, canonical state, event ticks`, () => {
      const map = generateTerrain(seed);
      const { world, state } = createBattle(mkInput(crowd(), map, { roundSeed: seed, maxTicks: 400 }));
      const problems: string[] = [];
      let moved = 0;
      while (!state.ended && problems.length < 10) {
        const events = step(world, state);
        const t = state.tick;
        for (const e of events) {
          if (e.tick !== t) problems.push(`t${t}: event ${e.type} has tick ${e.tick}`);
          if (e.type === 'move') moved++;
        }
        const owner = new Map<number, number>();
        let prev = 0;
        for (const u of state.units) {
          if (u.id <= prev) problems.push(`t${t}: units not sorted at ${u.id}`);
          prev = u.id;
          if (!u.alive) continue;
          const blocks: [number, number][] = [[u.x, u.y]];
          if (u.moveCost > 0) blocks.push([u.toX, u.toY]);
          for (const [bx, by] of blocks) {
            if (!blockInBounds(map, bx, by)) problems.push(`t${t}: unit ${u.id} block (${bx},${by}) out of bounds`);
            for (let dy = 0; dy < 2; dy++) {
              for (let dx = 0; dx < 2; dx++) {
                const tile = (by + dy) * map.width + bx + dx;
                const other = owner.get(tile);
                if (other !== undefined && other !== u.id) problems.push(`t${t}: units ${other} and ${u.id} share tile ${tile}`);
                owner.set(tile, u.id);
              }
            }
          }
          const cheb = Math.max(Math.abs(u.toX - u.x), Math.abs(u.toY - u.y));
          if (u.moveCost > 0) {
            if (cheb !== 1) problems.push(`t${t}: unit ${u.id} step is not adjacent`);
            if (!(u.moveProgress >= 0 && u.moveProgress < u.moveCost)) problems.push(`t${t}: unit ${u.id} progress ${u.moveProgress}/${u.moveCost}`);
          } else if (u.toX !== u.x || u.toY !== u.y || u.moveProgress !== 0) {
            problems.push(`t${t}: unit ${u.id} idle but to != from or progress != 0`);
          }
        }
        try {
          assertCanonical(state);
        } catch (err) {
          problems.push(`t${t}: not canonical: ${String(err)}`);
        }
      }
      expect(problems).toEqual([]);
      expect(state.tick).toBe(400);
      expect(moved).toBeGreaterThan(24);
    });
  }
});

// ---- 5. movement timing ----------------------------------------------------------------------

describe('movement timing on a flat map', () => {
  function checkFirstSteps(units: UnitSetup[]): void {
    const { world, state, events } = createBattle(mkInput(units));
    const first = new Map<number, Extract<SimEvent, { type: 'move' }>>();
    const history: { tick: number; pos: Map<number, [number, number]> }[] = [];
    const snap = (): void => {
      const pos = new Map<number, [number, number]>();
      for (const u of state.units) pos.set(u.id, [u.x, u.y]);
      history.push({ tick: state.tick, pos });
    };
    snap();
    for (const e of events) if (e.type === 'move' && !first.has(e.id)) first.set(e.id, e);
    for (let i = 0; i < 40; i++) {
      for (const e of step(world, state)) if (e.type === 'move' && !first.has(e.id)) first.set(e.id, e);
      snap();
    }
    expect(first.size).toBe(units.length);
    for (const [id, e] of first) {
      const speed = unitById(state, id).stats.speed;
      const diag = e.fromX !== e.toX && e.fromY !== e.toY;
      const cost = diag ? 1414 : 1000;
      expect(e.arriveTick - e.tick, `unit ${id} diag=${diag}`).toBe(Math.ceil(cost / speed));
      expect(history[e.arriveTick - 1]!.pos.get(id)).toEqual([e.fromX, e.fromY]);
      expect(history[e.arriveTick]!.pos.get(id)).toEqual([e.toX, e.toY]);
    }
  }

  it('orthogonal first steps: arriveTick - tick = ceil(1000 / speed), position switches at arriveTick', () => {
    checkFirstSteps([unit(1, 'A', 'zippy', 10, 2), unit(2, 'B', 'pip', 10, 20)]);
  });
  it('diagonal steps (A* only takes them mid-walk): time to arrive is ceil((1414 - carry) / speed), carry < speed', () => {
    const { world, state, events } = createBattle(mkInput([unit(1, 'A', 'zippy', 4, 2), unit(2, 'B', 'pip', 28, 20)]));
    const moves: Extract<SimEvent, { type: 'move' }>[] = [];
    const pos: Map<number, [number, number]>[] = [];
    const snap = (): void => {
      pos.push(new Map(state.units.map((u) => [u.id, [u.x, u.y] as [number, number]])));
    };
    snap();
    for (const e of events) if (e.type === 'move') moves.push(e);
    for (let i = 0; i < 120; i++) {
      for (const e of step(world, state)) if (e.type === 'move') moves.push(e);
      snap();
    }
    const diag = moves.filter((m) => m.fromX !== m.toX && m.fromY !== m.toY);
    expect(diag.length).toBeGreaterThan(0);
    for (const m of diag) {
      const speed = unitById(state, m.id).stats.speed;
      const dur = m.arriveTick - m.tick;
      expect(dur).toBeLessThanOrEqual(Math.ceil(1414 / speed));
      expect(dur).toBeGreaterThanOrEqual(Math.ceil((1414 - (speed - 1)) / speed));
      if (m.progressBp === 0) expect(dur).toBe(Math.ceil(1414 / speed));
      expect(pos[m.arriveTick - 1]!.get(m.id)).toEqual([m.fromX, m.fromY]);
      expect(pos[m.arriveTick]!.get(m.id)).toEqual([m.toX, m.toY]);
    }
  });
  it('the 1414 step really takes ceil(1414 / speed) ticks for slow units too', () => {
    checkFirstSteps([unit(1, 'A', 'shelly', 4, 2), unit(2, 'B', 'stompy', 28, 20)]);
  });

  const rules = rulesWith(STILL);
  for (const [kind, n] of [['zippy', 40], ['zippy', 20], ['pip', 60]] as const) {
    it(`a ${kind} walking straight for ${n} ticks covers floor(n * speed / 1000) tiles (+-1)`, () => {
      const { world, state } = createBattle(mkInput([unit(1, 'A', kind, 10, 2), unit(2, 'B', 'patch', 10, 22, still)]), rules);
      for (let i = 0; i < n; i++) step(world, state);
      const speed = DEFAULT_RULES.units[kind].speed;
      const walked = unitById(state, 1).y - 2;
      expect(unitById(state, 1).x).toBe(10);
      expect(Math.abs(walked - Math.floor((n * speed) / 1000))).toBeLessThanOrEqual(1);
    });
  }
});

// ---- 6. slope --------------------------------------------------------------------------------

describe('slope', () => {
  const rules = rulesWith(STILL);
  const ramp = mapWith(36, 24, (_x, y) => Math.min(5, Math.max(0, y - 3)));

  it('an uphill orthogonal step costs 1500 millitiles, a flat one 1000', () => {
    const run = (map: HeightMap): Extract<SimEvent, { type: 'move' }> => {
      const { world, state } = createBattle(mkInput([unit(1, 'A', 'zippy', 10, 2), unit(2, 'B', 'patch', 10, 20, still)], map), rules);
      const m = ofType(step(world, state), 'move').find((e) => e.id === 1)!;
      expect(m).toBeDefined();
      return m;
    };
    const flat = run(flatMap());
    const up = run(ramp);
    expect(blockHeight(ramp, 10, 3) - blockHeight(ramp, 10, 2)).toBe(1);
    expect([up.fromX, up.fromY, up.toX, up.toY]).toEqual([10, 2, 10, 3]);
    expect(flat.arriveTick - flat.tick).toBe(Math.ceil(1000 / 320));
    expect(up.arriveTick - up.tick).toBe(Math.ceil(1500 / 320));
    expect(up.arriveTick).toBeGreaterThan(flat.arriveTick);
  });
  it('crossing the ramp takes longer than crossing flat ground', () => {
    const firstAtRow = (map: HeightMap, row: number): number => {
      const { world, state } = createBattle(mkInput([unit(1, 'A', 'zippy', 10, 2), unit(2, 'B', 'patch', 10, 22, still)], map), rules);
      while (unitById(state, 1).y < row) step(world, state);
      return state.tick;
    };
    expect(firstAtRow(ramp, 9)).toBeGreaterThan(firstAtRow(flatMap(), 9));
  });
});

// ---- 7. line of sight ------------------------------------------------------------------------

describe('line of sight matters for stopping', () => {
  it('a pip behind a ridge stops only where it is in range and has line of sight', () => {
    const ridge = [0, 1, 2, 3, 2, 1, 0]; // rows 6..12
    const map = mapWith(36, 24, (x, y) => (x <= 27 && y >= 6 && y <= 12 ? ridge[y - 6]! : 0));
    const units = [unit(1, 'A', 'pip', 10, 2), unit(2, 'B', 'patch', 10, 13, still)];
    const rules = rulesWith(STILL);
    // control: ignoring LOS the pip would be happy to stop at (10, 6)
    expect(inRange(map, DEFAULT_RULES.tuning, 6, 10, 6, 10, 13)).toBe(true);
    expect(hasLineOfSight(map, DEFAULT_RULES.tuning, 10, 6, 10, 13)).toBe(false);
    const res = simulate(mkInput(units, map, { maxTicks: 800 }), rules);
    const pip = unitById(res.finalState, 1);
    const tgt = unitById(res.finalState, 2);
    expect(pip.moveCost).toBe(0);
    expect(pip.targetId).toBe(2);
    expect(inRange(map, DEFAULT_RULES.tuning, pip.stats.range, pip.x, pip.y, tgt.x, tgt.y)).toBe(true);
    expect(hasLineOfSight(map, DEFAULT_RULES.tuning, pip.x, pip.y, tgt.x, tgt.y)).toBe(true);
    expect(pip.y).toBeGreaterThan(6);
  });
});

// ---- 8. determinism --------------------------------------------------------------------------

describe('determinism', () => {
  const units = [
    unit(1, 'A', 'zippy', 8, 2), unit(2, 'A', 'bruno', 14, 2), unit(3, 'A', 'pip', 20, 2),
    unit(4, 'B', 'zippy', 8, 20), unit(5, 'B', 'shelly', 14, 20), unit(6, 'B', 'boomer', 20, 20, [{ id: 'wrecked', stacks: 1 }]),
  ];
  const input = mkInput(units, generateTerrain(7), { maxTicks: 650 });

  it('same input gives identical hash, checkpoints and events', () => {
    const a = simulate(input);
    const b = simulate(input);
    expect(b.finalHash).toBe(a.finalHash);
    expect(b.checkpoints).toEqual(a.checkpoints);
    expect(b.events).toEqual(a.events);
    expect(b.finalState).toEqual(a.finalState);
  });
  it('checkpoints exist every 100 ticks', () => {
    const a = simulate(input);
    // The battle may end by elimination before the cap: one checkpoint per full 100 ticks played.
    expect(a.ticks).toBeGreaterThanOrEqual(300);
    expect(a.checkpoints.map((c) => c.tick)).toEqual(Array.from({ length: Math.floor(a.ticks / 100) }, (_, i) => (i + 1) * 100));
    expect(new Set(a.checkpoints.map((c) => c.hash)).size).toBeGreaterThan(1);
  });
  it('stepping by hand gives the same final hash and events as simulate()', () => {
    const a = simulate(input);
    const { world, state, events } = createBattle(input);
    while (!state.ended) events.push(...step(world, state));
    expect(hashState(state)).toBe(a.finalHash);
    expect(events).toEqual(a.events);
  });
  it('a different placement or seed gives a different hash', () => {
    const a = simulate(input);
    const moved = simulate({ ...input, units: units.map((u) => (u.id === 1 ? { ...u, x: 9 } : u)) });
    expect(moved.finalHash).not.toBe(a.finalHash);
    const reseeded = simulate({ ...input, roundSeed: 2 });
    expect(reseeded.finalHash).not.toBe(a.finalHash);
  });
  it('step() on an ended battle returns [] and does not change the hash', () => {
    const { world, state } = createBattle({ ...input, maxTicks: 5 });
    for (let i = 0; i < 5; i++) step(world, state);
    expect(state.ended).toBe(true);
    const h = hashState(state);
    expect(step(world, state)).toEqual([]);
    expect(state.tick).toBe(5);
    expect(hashState(state)).toBe(h);
  });
});

// ---- 9. end check ----------------------------------------------------------------------------

describe('end check', () => {
  /** Unit 1 carries it: at battle start, damages every unit of `victimSide` by `amount`. */
  function reaper(victimSide: Side, amount: number): EffectDef {
    return {
      id: 'reaper',
      hooks: {
        onBattleStart(ctx, self) {
          if (self.side === victimSide) return;
          for (const u of ctx.state.units) if (u.side === victimSide) ctx.damage({ sourceId: self.id, targetId: u.id, amount, weapon: 'effect' });
        },
      },
    };
  }
  const reap: EffectRef[] = [{ id: 'reaper', stacks: 1 }];

  it('killing all of side B ends the battle: winner A, eliminated, die events, dead units stay in state', () => {
    const rules = rulesWith(reaper('B', 9999), STILL);
    const units = [unit(1, 'A', 'zippy', 4, 2, [...reap, ...still]), unit(2, 'B', 'pip', 4, 20), unit(3, 'B', 'bruno', 10, 20)];
    const res = simulate(mkInput(units), rules);
    expect(res.winner).toBe('A');
    expect(res.endReason).toBe('eliminated');
    expect(res.ticks).toBe(1);
    const dies = ofType(res.events, 'die');
    expect(dies.map((d) => d.id)).toEqual([2, 3]);
    expect(dies.every((d) => d.killerId === 1 && d.tick === 1)).toBe(true);
    expect(ofType(res.events, 'end')).toEqual([{ type: 'end', tick: 1, winner: 'A', reason: 'eliminated' }]);
    expect(res.finalState.units.map((u) => u.id)).toEqual([1, 2, 3]);
    for (const id of [2, 3]) {
      const u = unitById(res.finalState, id);
      expect(u.alive).toBe(false);
      expect(u.hp).toBe(0);
    }
    expect(unitById(res.finalState, 1).alive).toBe(true);
  });
  it('killing side A makes B the winner', () => {
    const rules = rulesWith(reaper('A', 9999));
    const res = simulate(mkInput([unit(1, 'A', 'zippy', 4, 2), unit(2, 'B', 'pip', 4, 20, reap)]), rules);
    expect(res.winner).toBe('B');
    expect(res.endReason).toBe('eliminated');
  });
  it('reaching maxTicks (the safety cap) is always a draw, even when one side has more hp (no tiebreak, S8b)', () => {
    const rules = rulesWith(reaper('B', 5), STILL);
    const units = [unit(1, 'A', 'pip', 4, 2, [...reap, ...still]), unit(2, 'B', 'pip', 4, 20, still)];
    const res = simulate(mkInput(units, flatMap(), { maxTicks: 30 }), rules);
    expect(res.endReason).toBe('timeout');
    expect(res.winner).toBe('draw');
    expect(res.ticks).toBe(30);
    expect(unitById(res.finalState, 2).hp).toBe(DEFAULT_RULES.units.pip.maxHp - 5);
    expect(ofType(res.events, 'end')).toEqual([{ type: 'end', tick: 30, winner: 'draw', reason: 'timeout' }]);
    // one stompy against two zippies: still a draw at the cap
    const hp = simulate(
      mkInput([unit(1, 'A', 'stompy', 4, 2, still), unit(2, 'B', 'zippy', 4, 20, still), unit(3, 'B', 'zippy', 10, 20, still)], flatMap(), { maxTicks: 10 }),
      rules,
    );
    expect(hp.winner).toBe('draw');
    expect(hp.endReason).toBe('timeout');
  });
  it('the default safety cap is 6000 ticks (300 s)', () => {
    expect(DEFAULT_RULES.tuning.maxTicks).toBe(6000);
  });
});

// ---- 9b. Defensive release (S8b anti-stalemate) -----------------------------------------------

describe('defensive release', () => {
  const RELEASE = 40;
  const rules: SimRules = { ...DEFAULT_RULES, tuning: { ...DEFAULT_RULES.tuning, defensiveReleaseTicks: RELEASE } };
  function def(id: number, side: Side, kind: UnitKind, x: number, y: number): UnitSetup {
    return { id, side, kind, x, y, stance: 'defensive', effects: [] };
  }
  const leash = DEFAULT_RULES.tuning.leashTiles;

  it('two Defensive squads out of range hold inside their leash, then are released after the quiet period and fight to elimination', () => {
    const input = mkInput([def(1, 'A', 'pip', 10, 2), def(2, 'B', 'pip', 10, 20)], flatMap(), { maxTicks: 3000 });
    const { world, state } = createBattle(input, rules);
    const events: SimEvent[] = [];
    while (state.tick < RELEASE) {
      for (const e of step(world, state)) events.push(e);
      for (const u of state.units) {
        const dx = u.x - u.homeX;
        const dy = u.y - u.homeY;
        expect(dx * dx + dy * dy).toBeLessThanOrEqual(leash * leash);
      }
    }
    expect(ofType(events, 'fire')).toEqual([]);
    expect(ofType(events, 'release')).toEqual([{ type: 'release', tick: RELEASE }]);
    expect(state.defensiveReleasedAt).toBe(RELEASE);
    while (!state.ended) for (const e of step(world, state)) events.push(e);
    expect(state.endReason).toBe('eliminated');
    expect(ofType(events, 'release')).toHaveLength(1);
    // after the release at least one unit left its leash
    expect(state.units.some((u) => (u.x - u.homeX) ** 2 + (u.y - u.homeY) ** 2 > leash * leash)).toBe(true);
  });

  it('without the release the same battle is a draw at the safety cap', () => {
    const never: SimRules = { ...DEFAULT_RULES, tuning: { ...DEFAULT_RULES.tuning, defensiveReleaseTicks: 1000000 } };
    const res = simulate(mkInput([def(1, 'A', 'pip', 10, 2), def(2, 'B', 'pip', 10, 20)], flatMap(), { maxTicks: 600 }), never);
    expect(res.winner).toBe('draw');
    expect(res.endReason).toBe('timeout');
    expect(ofType(res.events, 'release')).toEqual([]);
  });

  it('landed hits keep the clock reset: units hitting each other never trigger a release, and lastHitTick follows the last hit', () => {
    // Two Pips in range of each other (6 tiles), both rooted: they trade fire until one dies.
    const tough: SimRules = { ...rules, effects: { ...rules.effects, still: STILL } };
    const res = simulate(mkInput([unit(1, 'A', 'pip', 10, 8, still), unit(2, 'B', 'pip', 10, 13, still)], flatMap(), { maxTicks: 3000 }), tough);
    expect(res.endReason).toBe('eliminated');
    expect(ofType(res.events, 'release')).toEqual([]);
    const hits = res.events.filter((e) => e.type === 'damage' || e.type === 'shield');
    expect(hits.length).toBeGreaterThan(0);
    expect(res.finalState.lastHitTick).toBe(hits[hits.length - 1]!.tick);
    expect(res.finalState.defensiveReleasedAt).toBe(0);
  });

  it('firing without landing a hit does not hold off the release (artillery at a unit that dodges every shell)', () => {
    // A rooted Boomer shells an unarmed Defensive Patch inside its range; the Patch evades every shell.
    // A longer quiet period than RELEASE, so that several shells land (and miss) before it.
    const quiet = 200;
    const slow: SimRules = { ...DEFAULT_RULES, tuning: { ...DEFAULT_RULES.tuning, defensiveReleaseTicks: quiet }, effects: { ...DEFAULT_RULES.effects, still: STILL } };
    const res = simulate(mkInput([unit(1, 'A', 'boomer', 10, 2, still), def(2, 'B', 'patch', 10, 14)], flatMap(), { maxTicks: 400 }), slow);
    const release = ofType(res.events, 'release');
    expect(release).toEqual([{ type: 'release', tick: quiet }]);
    const landedBefore = ofType(res.events, 'fire').filter((f) => f.landTick < quiet);
    expect(landedBefore.length).toBeGreaterThanOrEqual(2);
    const firstHit = res.events.find((e) => e.type === 'damage' || e.type === 'shield');
    expect(firstHit === undefined || firstHit.tick > quiet).toBe(true);
  });

  it('a released Defensive unit no longer falls back from an enemy inside its minimum range', () => {
    // Boomer (min range 6) with a rooted enemy Pip 3 tiles away. Leashed it steps back; after an
    // early release (no hits for RELEASE ticks is impossible here, so force it) it holds and uses its MG.
    const { world, state } = createBattle(mkInput([def(1, 'A', 'boomer', 10, 9), unit(2, 'B', 'pip', 10, 12, still)], flatMap(), { maxTicks: 3000 }), {
      ...rules,
      effects: { ...rules.effects, still: STILL },
    });
    state.defensiveReleasedAt = 1;
    step(world, state);
    const boomer = unitById(state, 1);
    expect(boomer.moveCost).toBe(0);
    expect(boomer.x).toBe(10);
    expect(boomer.y).toBe(9);
  });
});
