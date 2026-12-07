// Combat rules (session S3), pinned against the TICK ORDER header in src/sim/sim.ts.
// Small hand-built scenarios on a flat 36 x 24 map. Units that must not move carry the test-only
// effect 'still' (speed -100%); units that must not shoot carry 'holdfire'.
import { describe, expect, it } from 'vitest';
import { COMBAT } from '../src/data/combat';
import { UNITS } from '../src/data/units';
import { splashAmount } from '../src/sim/combat';
import { DEFAULT_RULES } from '../src/sim/rules';
import { scriptedBattle } from '../src/sim/scenario';
import { createBattle, simulate, step } from '../src/sim/sim';
import type {
  EffectDef,
  EffectRef,
  HeightMap,
  SimEvent,
  SimResult,
  SimRules,
  SimState,
  Side,
  Stance,
  UnitKind,
  UnitSetup,
  UnitState,
} from '../src/sim/types';

// ---- helpers ---------------------------------------------------------------------------------

function flatMap(): HeightMap {
  return { width: 36, height: 24, heights: new Int8Array(36 * 24) };
}

const fx = (id: string): EffectRef => ({ id, stacks: 1 });

function unit(id: number, side: Side, kind: UnitKind, x: number, y: number, effects: string[] = [], stance: Stance = 'balanced'): UnitSetup {
  return { id, side, kind, x, y, stance, effects: effects.map(fx) };
}

const STILL: EffectDef = { id: 'still', mods: [{ stat: 'speed', addBp: -10000 }] };
/** Test-only: every attack of the carrier is cancelled. */
const HOLDFIRE: EffectDef = {
  id: 'holdfire',
  hooks: {
    onFire: (_c, _s, _f, plan) => {
      plan.shots = [];
    },
  },
};
/** Test-only: shells land exactly where aimed. */
const NOSCATTER: EffectDef = { id: 'noscatter', mods: [{ stat: 'scatter', addBp: -10000 }] };
/** Test-only: blast radius 2 -> 3 tiles. */
const WIDE: EffectDef = { id: 'wide', mods: [{ stat: 'splash', addBp: 5000 }] };

/** Test-only: the carrier takes `amount` damage at tick 0 (before armour; every unit used has armour 0). */
function hurt(amount: number): EffectDef {
  return {
    id: `hurt${amount}`,
    hooks: { onBattleStart: (ctx, self) => void ctx.damage({ sourceId: self.id, targetId: self.id, amount, weapon: 'effect' }) },
  };
}

const RULES: SimRules = (() => {
  const effects: Record<string, EffectDef> = { ...DEFAULT_RULES.effects };
  for (const d of [STILL, HOLDFIRE, NOSCATTER, WIDE, hurt(5), hurt(10), hurt(22), hurt(40), hurt(55), hurt(80), hurt(100), hurt(125)]) effects[d.id] = d;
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

/** createBattle plus `ticks` steps (fewer if the battle ends). Events include tick 0. */
function run(units: UnitSetup[], ticks: number, roundSeed = 1, map: HeightMap = flatMap()): Run {
  const { world, state, events } = createBattle({ map, roundSeed, units, maxTicks: 2000 }, RULES);
  const all = [...events];
  for (let i = 0; i < ticks && !state.ended; i++) all.push(...step(world, state));
  return { world, state, events: all };
}

function fights(units: UnitSetup[], maxTicks = 1800, roundSeed = 1): SimResult {
  return simulate({ map: flatMap(), roundSeed, units, maxTicks }, RULES);
}

const fires = (events: readonly SimEvent[], owner: number, weapon?: string) =>
  ofType(events, 'fire').filter((e) => e.ownerId === owner && (weapon === undefined || e.weapon === weapon));

const hits = (events: readonly SimEvent[], source: number, target: number, weapon?: string) =>
  ofType(events, 'damage').filter((e) => e.sourceId === source && e.targetId === target && (weapon === undefined || e.weapon === weapon));

const dist2 = (a: UnitState, b: UnitState): number => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;

// ---- 1. damage and armour --------------------------------------------------------------------

describe('damage and armour', () => {
  it('Zippy MG vs Boomer: 3 - armour 1 = 2; Boomer secondary MG vs Zippy: 3 - 0 = 3', () => {
    // Both still, 3 tiles apart: inside the Boomer's minimum range, so it uses its secondary MG.
    const { events } = run([unit(1, 'A', 'zippy', 10, 10, ['still']), unit(2, 'B', 'boomer', 10, 13, ['still'])], 40);
    const zOnB = hits(events, 1, 2);
    const bOnZ = hits(events, 2, 1);
    expect(zOnB.length).toBeGreaterThan(3);
    expect(bOnZ.length).toBeGreaterThan(3);
    for (const e of zOnB) {
      expect(e.amount).toBe(2);
      expect(e.weapon).toBe('mg');
    }
    for (const e of bOnZ) {
      expect(e.amount).toBe(3);
      expect(e.weapon).toBe('mg');
    }
  });

  it('Zippy MG vs Stompy: 3 - armour 3 floors at the minimum of 1', () => {
    const { events } = run([unit(1, 'A', 'zippy', 10, 10, ['still']), unit(2, 'B', 'stompy', 10, 13, ['still'])], 30);
    const zOnS = hits(events, 1, 2);
    expect(zOnS.length).toBeGreaterThan(3);
    for (const e of zOnS) expect(e.amount).toBe(1);
  });
});

// ---- 2. cooldowns ----------------------------------------------------------------------------

describe('cooldowns', () => {
  it('a Zippy MG at a still target fires exactly every 4 ticks', () => {
    // The target is a Patch (no weapon, 60 hp) so nothing dies in 40 ticks.
    const { events } = run([unit(1, 'A', 'zippy', 10, 10, ['still']), unit(2, 'B', 'patch', 10, 13, ['still'])], 40);
    const ticks = fires(events, 1).map((e) => e.tick);
    expect(ticks.length).toBeGreaterThanOrEqual(8);
    for (let i = 1; i < ticks.length; i++) expect(ticks[i]! - ticks[i - 1]!).toBe(4);
    for (const e of fires(events, 1)) expect(e.weapon).toBe('mg');
  });

  it('a Boomer secondary MG fires exactly every 6 ticks', () => {
    const { events } = run([unit(1, 'A', 'boomer', 10, 10, ['still']), unit(2, 'B', 'patch', 10, 13, ['still'])], 60);
    const mg = fires(events, 1, 'mg').map((e) => e.tick);
    expect(mg.length).toBeGreaterThanOrEqual(8);
    for (let i = 1; i < mg.length; i++) expect(mg[i]! - mg[i - 1]!).toBe(6);
    expect(fires(events, 1, 'artillery')).toHaveLength(0);
  });
});

// ---- 3. worked checks (docs/02-gameplay.md) --------------------------------------------------

describe('worked checks', () => {
  it('a lone Zippy loses to a lone Boomer', () => {
    const r = fights([unit(1, 'A', 'zippy', 17, 2), unit(2, 'B', 'boomer', 17, 20)]);
    expect(r.endReason).toBe('eliminated');
    expect(r.winner).toBe('B');
  });

  it('a lone Zippy loses to a lone Stompy', () => {
    const r = fights([unit(1, 'A', 'zippy', 17, 2), unit(2, 'B', 'stompy', 17, 20)]);
    expect(r.endReason).toBe('eliminated');
    expect(r.winner).toBe('B');
  });

  it('four Zippies beat one Boomer', () => {
    const r = fights([
      unit(1, 'A', 'zippy', 14, 2),
      unit(2, 'A', 'zippy', 16, 2),
      unit(3, 'A', 'zippy', 18, 2),
      unit(4, 'A', 'zippy', 20, 2),
      unit(5, 'B', 'boomer', 17, 20),
    ]);
    expect(r.endReason).toBe('eliminated');
    expect(r.winner).toBe('A');
  });

  it('Bruno + Shelly beat four Zippies', () => {
    const r = fights([
      unit(1, 'A', 'bruno', 16, 2),
      unit(2, 'A', 'shelly', 19, 2),
      unit(3, 'B', 'zippy', 13, 20),
      unit(4, 'B', 'zippy', 16, 20),
      unit(5, 'B', 'zippy', 19, 20),
      unit(6, 'B', 'zippy', 22, 20),
    ]);
    expect(r.endReason).toBe('eliminated');
    expect(r.winner).toBe('A');
  });
});

// ---- 4. minimum range ------------------------------------------------------------------------

describe('minimum range', () => {
  it('a Boomer with an enemy 3 tiles away fires only its MG, never artillery', () => {
    const { events } = run([unit(1, 'A', 'boomer', 10, 10, ['still']), unit(2, 'B', 'patch', 10, 13, ['still'])], 60);
    expect(fires(events, 1, 'mg').length).toBeGreaterThan(0);
    expect(fires(events, 1, 'artillery')).toHaveLength(0);
  });

  it('with the enemy 7 tiles away it fires artillery', () => {
    const { events } = run([unit(1, 'A', 'boomer', 10, 10, ['still']), unit(2, 'B', 'patch', 10, 17, ['still'])], 60);
    expect(fires(events, 1, 'artillery').length).toBeGreaterThan(0);
    expect(fires(events, 1, 'mg')).toHaveLength(0);
  });
});

// ---- 5. plant --------------------------------------------------------------------------------

describe('plant', () => {
  it('a still Boomer first fires artillery at tick plantTicks (10), not before', () => {
    const { events } = run([unit(1, 'A', 'boomer', 10, 10, ['still']), unit(2, 'B', 'patch', 10, 17, ['still'])], 40);
    const first = fires(events, 1, 'artillery')[0]!;
    expect(DEFAULT_RULES.weapons.artillery.plantTicks).toBe(10);
    expect(first.tick).toBe(10);
  });

  it('a Boomer that keeps walking never fires artillery', () => {
    // Target 20 tiles away, range 16: the Boomer walks for a long time before it can attack at all.
    const r = run([unit(1, 'A', 'boomer', 10, 2), unit(2, 'B', 'patch', 10, 22, ['still'])], 50);
    expect(unitById(r.state, 1).moveCost).toBeGreaterThan(0);
    expect(fires(r.events, 1)).toHaveLength(0);
  });
});

// ---- 6. projectiles --------------------------------------------------------------------------

describe('projectiles', () => {
  it('artillery flight is 30..36 ticks, the marker is within scatter 500 of the target centre, damage only at landing', () => {
    // Stompy target (260 hp) survives the shell, so the whole sequence is visible.
    const { events } = run([unit(1, 'A', 'boomer', 10, 2, ['still']), unit(2, 'B', 'stompy', 10, 12, ['still', 'holdfire'])], 60, 7);
    const shot = fires(events, 1, 'artillery')[0]!;
    const flight = shot.landTick - shot.tick;
    expect(flight).toBeGreaterThanOrEqual(30);
    expect(flight).toBeLessThanOrEqual(36);
    // Target block (10, 12): centre (11000, 13000).
    expect(Math.abs(shot.toMilliX - 11000)).toBeLessThanOrEqual(500);
    expect(Math.abs(shot.toMilliY - 13000)).toBeLessThanOrEqual(500);
    expect(shot.splashRadiusMilli).toBe(2000);
    const shellHits = ofType(events, 'damage').filter((e) => e.sourceId === 1 && e.weapon === 'artillery');
    expect(shellHits.length).toBeGreaterThan(0);
    for (const h of shellHits) {
      expect(h.tick).toBe(shot.landTick);
      expect(h.splash).toBe(true);
    }
    expect(ofType(events, 'land').find((l) => l.projectileId === shot.projectileId)!.tick).toBe(shot.landTick);
  });

  it('splash: full damage at the centre, less further out, nothing for an ally of the shooter', () => {
    // 'wide' makes the blast 3 tiles so a second block (2 tiles from the first) is inside it.
    // 'noscatter' makes the shell land exactly on unit 2's centre. Targets are Brunos (armour 2).
    const units = [
      unit(1, 'A', 'boomer', 10, 2, ['still', 'noscatter', 'wide']),
      unit(2, 'B', 'bruno', 10, 12, ['still', 'holdfire']),
      unit(3, 'B', 'bruno', 12, 12, ['still', 'holdfire']),
      unit(4, 'A', 'patch', 8, 12, ['still']), // ally, 2 tiles from the blast centre
    ];
    const { events } = run(units, 50, 3);
    const shot = fires(events, 1, 'artillery')[0]!;
    expect(shot.toMilliX).toBe(11000);
    expect(shot.toMilliY).toBe(13000);
    expect(shot.splashRadiusMilli).toBe(3000);
    expect(shot.targetId).toBe(2);
    const centre = hits(events, 1, 2, 'artillery');
    const edge = hits(events, 1, 3, 'artillery');
    expect(centre).toHaveLength(1);
    expect(edge).toHaveLength(1);
    expect(centre[0]!.tick).toBe(shot.landTick);
    expect(centre[0]!.amount).toBe(70 - 2);
    expect(edge[0]!.amount).toBe(splashAmount(70, 2000, 3000, 5000) - 2);
    expect(edge[0]!.amount).toBeLessThan(centre[0]!.amount);
    expect(hits(events, 1, 4)).toHaveLength(0);
    expect(unitById(run(units, 50, 3).state, 4).hp).toBe(UNITS.patch.maxHp);
  });
});

// ---- 7. evade --------------------------------------------------------------------------------

describe('evade', () => {
  // A Boomer shells a unit that is busy shooting an A-side Patch 4 tiles away, so it would
  // otherwise hold its ground. The shell does 70 (before armour).
  const scene = (kind: UnitKind, fxs: string[], stance: Stance): Run =>
    run(
      [
        unit(1, 'A', 'boomer', 10, 2, ['still']),
        unit(2, 'B', kind, 10, 12, fxs, stance),
        unit(3, 'A', 'patch', 10, 16, ['still']),
      ],
      50,
      5,
    );
  const stepsInFlight = (events: readonly SimEvent[]): number => {
    const shot = fires(events, 1, 'artillery')[0]!;
    // A unit reacts COMBAT.evadeDelayTicks after the shot was fired.
    return ofType(events, 'move').filter((m) => m.id === 2 && m.tick >= shot.tick + COMBAT.evadeDelayTicks && m.tick < shot.landTick).length;
  };

  it('a balanced Pip steps out of the blast and takes no artillery damage', () => {
    const { events } = scene('pip', [], 'balanced');
    expect(stepsInFlight(events)).toBeGreaterThan(0);
    expect(hits(events, 1, 2, 'artillery')).toHaveLength(0);
  });

  it('the same Pip with the aggressive stance still evades, because the shell alone (70) is lethal (68 hp)', () => {
    const { events } = scene('pip', ['hurt5'], 'aggressive'); // 68 / 73
    expect(stepsInFlight(events)).toBeGreaterThan(0);
    expect(hits(events, 1, 2, 'artillery')).toHaveLength(0);
  });

  it('an aggressive Bruno at full HP does not evade and is hit; a balanced one does evade', () => {
    const aggressive = scene('bruno', [], 'aggressive');
    const shot = fires(aggressive.events, 1, 'artillery')[0]!;
    expect(ofType(aggressive.events, 'move').filter((m) => m.id === 2 && m.tick >= shot.tick)).toHaveLength(0);
    const h = hits(aggressive.events, 1, 2, 'artillery');
    expect(h).toHaveLength(1);
    expect(h[0]!.tick).toBe(shot.landTick);

    const balanced = scene('bruno', [], 'balanced');
    expect(stepsInFlight(balanced.events)).toBeGreaterThan(0);
    expect(hits(balanced.events, 1, 2, 'artillery')).toHaveLength(0);
  });

  it('an aggressive Bruno below 50% hp evades', () => {
    const { events } = scene('bruno', ['hurt125'], 'aggressive'); // 119 / 244 (below 122)
    expect(stepsInFlight(events)).toBeGreaterThan(0);
    expect(hits(events, 1, 2, 'artillery')).toHaveLength(0);
  });

  it('a still unit cannot evade', () => {
    const { events } = scene('pip', ['still'], 'balanced');
    expect(hits(events, 1, 2, 'artillery')).toHaveLength(1);
  });
});

// ---- 8. shield -------------------------------------------------------------------------------

describe('shield', () => {
  // Boomer (A) shells a Bruno that stands 4 tiles from a Shelly (B). The blast (r 2) does not reach the Shelly.
  const shellScene = (withShelly: boolean): Run => {
    const units = [
      unit(1, 'A', 'boomer', 10, 2, ['still', 'noscatter']),
      unit(2, 'B', 'bruno', 10, 12, ['still', 'holdfire']),
    ];
    if (withShelly) units.push(unit(3, 'B', 'shelly', 10, 16, ['still', 'holdfire']));
    return run(units, 50, 4);
  };

  it('a shell on an ally inside the bubble is absorbed and its damage halved', () => {
    const bare = hits(shellScene(false).events, 1, 2, 'artillery');
    expect(bare).toHaveLength(1);
    expect(bare[0]!.amount).toBe(70 - 2); // no Shelly: full 70 minus armour 2

    const { events } = shellScene(true);
    const shield = ofType(events, 'shield').filter((e) => e.targetId === 2);
    expect(shield).toHaveLength(1);
    expect(shield[0]!.id).toBe(3);
    // halved: floor(70 / 2) - armour 2 = 33, all of it absorbed (pool 60 -> 27)
    expect(shield[0]!.absorbed).toBe(Math.floor(70 / 2) - 2);
    expect(shield[0]!.absorbed).toBeLessThan(bare[0]!.amount);
    expect(shield[0]!.shield).toBe(60 - 33);
    expect(hits(events, 1, 2, 'artillery')).toHaveLength(0);
  });

  it('MG hits on a sheltered ally are absorbed in full (not halved), and pass through once the pool is spent', () => {
    // Zippy (A) shoots a Pip (armour 0, 3 per hit) standing 2 tiles from a Shelly.
    const { events } = run(
      [
        unit(1, 'A', 'zippy', 12, 9, ['still']),
        unit(2, 'B', 'shelly', 10, 12, ['still', 'holdfire']),
        unit(3, 'B', 'pip', 12, 12, ['still', 'holdfire']),
      ],
      100,
    );
    const shield = ofType(events, 'shield').filter((e) => e.targetId === 3);
    expect(shield.length).toBe(20); // 60 / 3
    for (const s of shield) expect(s.absorbed).toBe(3);
    expect(shield[shield.length - 1]!.shield).toBe(0);
    const through = hits(events, 1, 3, 'mg');
    expect(through.length).toBeGreaterThan(0);
    for (const h of through) {
      expect(h.amount).toBe(3);
      expect(h.tick).toBeGreaterThan(shield[shield.length - 1]!.tick);
    }
  });
});

// ---- 9. heal ---------------------------------------------------------------------------------

describe('heal', () => {
  it('Patch heals the most damaged ally within 6 tiles by 2 every 10 ticks, never above maxHp, never itself', () => {
    const units = [
      unit(1, 'A', 'patch', 10, 10, ['still', 'hurt40']), // most damaged of all (35 / 75), must not heal itself
      unit(2, 'A', 'pip', 10, 13, ['still', 'hurt5']), // 51 / 56
      unit(3, 'A', 'zippy', 13, 13, ['still', 'hurt10']), // 21 / 31: most damaged ally
      unit(4, 'B', 'patch', 30, 20, ['still']),
    ];
    const { events, state } = run(units, 150);
    const heals = ofType(events, 'heal').filter((h) => h.sourceId === 1);
    expect(heals.length).toBeGreaterThanOrEqual(8);
    expect(heals[0]!.targetId).toBe(3);
    for (let i = 1; i < heals.length; i++) expect(heals[i]!.tick - heals[i - 1]!.tick).toBe(10);
    for (const h of heals) {
      expect(h.targetId).not.toBe(1);
      expect(h.amount).toBeLessThanOrEqual(2);
      expect(h.hp).toBeLessThanOrEqual(unitById(state, h.targetId).stats.maxHp);
    }
    expect(heals.slice(0, 5).every((h) => h.amount === 2)).toBe(true);
    expect(unitById(state, 1).hp).toBe(UNITS.patch.maxHp - 40);
    expect(unitById(state, 2).hp).toBe(UNITS.pip.maxHp);
    expect(unitById(state, 3).hp).toBe(UNITS.zippy.maxHp);
  });
});

// ---- 10. taunt -------------------------------------------------------------------------------

describe('taunt', () => {
  // Zippy (A) prefers the Boomer. A Patch spotter (A) lets the team see a Bruno that is out of the Zippy's own sight.
  const targetOf = (brunoY: number): number => {
    const { state } = run(
      [
        unit(1, 'A', 'zippy', 10, 10, ['still']),
        unit(4, 'A', 'patch', 10, 12, ['still']),
        unit(2, 'B', 'bruno', 10, brunoY, ['still', 'holdfire']),
        unit(3, 'B', 'boomer', 14, 10, ['still', 'holdfire']),
      ],
      1,
    );
    return unitById(state, 1).targetId;
  };

  it('an enemy within 6 tiles of a Bruno targets the Bruno even with a preferred Boomer visible', () => {
    expect(targetOf(14)).toBe(2); // 4 tiles
  });
  it('outside 6 tiles it targets the Boomer', () => {
    expect(targetOf(17)).toBe(3); // 7 tiles
  });
});

// ---- 11. defensive stance --------------------------------------------------------------------

describe('defensive stance', () => {
  it('never ends a tick farther than the leash (4 tiles) from its start block', () => {
    // No splash weapons on the B side, so nobody evades; B lures the defenders out.
    const units: UnitSetup[] = [
      unit(1, 'A', 'pip', 10, 8, [], 'defensive'),
      unit(3, 'A', 'zippy', 14, 8, [], 'defensive'),
      unit(5, 'A', 'shelly', 18, 8, [], 'defensive'),
      unit(2, 'B', 'zippy', 10, 18),
      unit(4, 'B', 'pip', 14, 18),
      unit(6, 'B', 'patch', 18, 20, ['still']),
    ];
    const { world, state } = createBattle({ map: flatMap(), roundSeed: 9, units, maxTicks: 400 }, RULES);
    const leash2 = DEFAULT_RULES.tuning.leashTiles ** 2;
    let walked = 0;
    for (let i = 0; i < 400 && !state.ended; i++) {
      const ev = step(world, state);
      walked += ofType(ev, 'move').filter((m) => m.id % 2 === 1).length;
      for (const u of state.units) {
        if (u.stance !== 'defensive' || !u.alive) continue;
        expect((u.x - u.homeX) ** 2 + (u.y - u.homeY) ** 2, `tick ${state.tick} unit ${u.id} position`).toBeLessThanOrEqual(leash2);
        expect((u.toX - u.homeX) ** 2 + (u.toY - u.homeY) ** 2, `tick ${state.tick} unit ${u.id} destination`).toBeLessThanOrEqual(leash2);
      }
    }
    expect(walked).toBeGreaterThan(0); // the defenders do move, and the leash is what stops them
  });

  it('falls back when an enemy enters its minimum range', () => {
    // Defensive Boomer, enemy Patch 4 tiles away (inside the minimum range of 6).
    const { events, state } = run([unit(1, 'A', 'boomer', 10, 10, [], 'defensive'), unit(2, 'B', 'patch', 10, 14, ['still'])], 100);
    const boomer = unitById(state, 1);
    const patch = unitById(state, 2);
    const firstMove = ofType(events, 'move').find((m) => m.id === 1)!;
    expect(firstMove.toY).toBeLessThan(10); // away from the Patch (it is to the south)
    expect(dist2(boomer, patch)).toBeGreaterThanOrEqual(36);
    expect((boomer.x - boomer.homeX) ** 2 + (boomer.y - boomer.homeY) ** 2).toBeLessThanOrEqual(16);
    // Artillery only once it is outside the minimum range.
    const art = fires(events, 1, 'artillery')[0];
    expect(art).toBeDefined();
  });
});

// ---- 12. XP ----------------------------------------------------------------------------------

describe('xp', () => {
  it('a kill gives pending XP = victim cost x 10, banked exactly 200 ticks later', () => {
    // Zippy (still) kills a nearly dead Patch (cost 2). Another Patch far away keeps the battle going.
    const { events, state } = run(
      [unit(1, 'A', 'zippy', 10, 10, ['still']), unit(2, 'B', 'patch', 10, 13, ['still', 'hurt55']), unit(3, 'B', 'patch', 30, 20, ['still'])],
      300,
    );
    const death = ofType(events, 'die').find((d) => d.id === 2)!;
    expect(death.killerId).toBe(1);
    const pending = ofType(events, 'xp').filter((e) => e.id === 1 && e.change === 'pending');
    expect(pending).toHaveLength(1);
    expect(pending[0]!.amount).toBe(20);
    expect(pending[0]!.tick).toBe(death.tick);
    const banked = ofType(events, 'xp').filter((e) => e.id === 1 && e.change === 'banked');
    expect(banked).toHaveLength(1);
    expect(banked[0]!.amount).toBe(20);
    expect(banked[0]!.tick - death.tick).toBe(200);
    expect(unitById(state, 1).xp).toBe(20);
    expect(unitById(state, 1).kills).toBe(1);
  });

  it('a killer that dies before banking loses the pending XP', () => {
    // A Pip (still, 6 tiles out) wears the Zippy down after it has killed the weak Patch (18 hp left).
    const { events, state } = run(
      [
        unit(1, 'A', 'zippy', 10, 10, ['still']),
        unit(2, 'B', 'patch', 10, 13, ['still', 'hurt80']),
        unit(3, 'B', 'pip', 10, 16, ['still']),
      ],
      300,
    );
    const patchDeath = ofType(events, 'die').find((d) => d.id === 2)!;
    const zippyDeath = ofType(events, 'die').find((d) => d.id === 1)!;
    expect(zippyDeath.tick - patchDeath.tick).toBeLessThan(200);
    const lost = ofType(events, 'xp').filter((e) => e.id === 1 && e.change === 'lost');
    expect(lost).toHaveLength(1);
    expect(lost[0]!.amount).toBe(20);
    expect(lost[0]!.tick).toBe(zippyDeath.tick);
    expect(ofType(events, 'xp').filter((e) => e.id === 1 && e.change === 'banked')).toHaveLength(0);
    expect(unitById(state, 1).xp).toBe(0);
    expect(unitById(state, 1).kills).toBe(1);
  });

  it('survivors bank their pending XP when the battle ends', () => {
    const r = fights([unit(1, 'A', 'zippy', 10, 10, ['still']), unit(2, 'B', 'patch', 10, 13, ['still', 'hurt55'])], 600);
    expect(r.endReason).toBe('eliminated');
    const banked = ofType(r.events, 'xp').filter((e) => e.id === 1 && e.change === 'banked');
    expect(banked).toHaveLength(1);
    expect(banked[0]!.amount).toBe(20);
    expect(banked[0]!.tick).toBe(r.ticks);
    expect(r.outcomes.find((o) => o.id === 1)!.xp).toBe(20);
  });

  it('SimResult.outcomes matches finalState, sorted by id', () => {
    for (const seed of [3, 11, 25]) {
      const r = simulate(scriptedBattle(seed));
      expect(r.outcomes.map((o) => o.id)).toEqual(r.finalState.units.map((u) => u.id));
      expect(r.outcomes.map((o) => o.id)).toEqual([...r.outcomes.map((o) => o.id)].sort((a, b) => a - b));
      for (const o of r.outcomes) {
        const u = unitById(r.finalState, o.id);
        expect(o).toEqual({ id: u.id, side: u.side, alive: u.alive, hp: u.hp, kills: u.kills, xp: u.xp });
      }
    }
  });
});

// ---- 13. determinism -------------------------------------------------------------------------

describe('determinism of full battles', () => {
  // 20 seeds here keep npm test fast; `npm run battle:stats` runs the same check over 100 seeds.
  it('20 scripted 12 v 12 battles (1800 ticks max) give the same hash and events when simulated twice', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const a = simulate(scriptedBattle(seed, { maxTicks: 1800 }));
      const b = simulate(scriptedBattle(seed, { maxTicks: 1800 }));
      expect(b.finalHash, `seed ${seed} hash`).toBe(a.finalHash);
      expect(b.events.length, `seed ${seed} event count`).toBe(a.events.length);
      expect(b.events === a.events).toBe(false);
      expect(JSON.stringify(b.events) === JSON.stringify(a.events), `seed ${seed} events`).toBe(true);
    }
  }, 60_000);
});
