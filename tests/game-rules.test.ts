import { describe, expect, it } from 'vitest';
import { ECONOMY } from '../src/data/economy';
import type { EconomyTuning } from '../src/data/economy';
import { UNIT_NAMES } from '../src/data/names';
import { UNITS } from '../src/data/units';
import {
  blockInHalf,
  blocksOverlap,
  buildBattleInput,
  canReady,
  cheapestCost,
  damageBySource,
  deployCap,
  deploymentCost,
  discardUnit,
  draftBudget,
  draftUnits,
  emptyDraft,
  findPlacement,
  firstSideForRound,
  isBroke,
  levelForXp,
  matchEndCheck,
  moveUnit,
  otherSide,
  pickMvp,
  pickName,
  placementAtTile,
  placeUnit,
  recruitAndPlace,
  recruitCost,
  removePlacement,
  repeatLastPlacements,
  resolveRound,
  roundSeed,
  setStance,
} from '../src/game/rules';
import type { SetupContext } from '../src/game/rules';
import type { PlayerState, SetupDraft, UnitRecord, UnitRoundLine } from '../src/game/types';
import { simulate } from '../src/sim/sim';
import { generateTerrain } from '../src/sim/terrain';
import type { Side, SimEvent, SimResult, UnitKind } from '../src/sim/types';

const map = generateTerrain(1);

function unit(id: number, kind: UnitKind = 'zippy', over: Partial<UnitRecord> = {}): UnitRecord {
  return { id, kind, name: `U${id}`, level: 1, xp: 0, wrecked: false, stance: 'balanced', kills: 0, battles: 0, upgrades: [], offer: null, ...over };
}

function player(side: Side, garage: UnitRecord[], over: Partial<PlayerState> = {}): PlayerState {
  return { side, name: side, supply: 30, garage, roundsWon: 0, lastPlacements: [], ...over };
}

function ctxOf(p: PlayerState, round = 1): SetupContext {
  return { map, round, player: p };
}

function ok(r: { ok: boolean; draft?: SetupDraft; error?: string }): SetupDraft {
  if (!r.ok) throw new Error(`expected ok, got ${r.error}`);
  return r.draft!;
}

function err(r: { ok: boolean; error?: string }): string | undefined {
  return r.ok ? undefined : r.error;
}

describe('economy', () => {
  it('levelForXp thresholds', () => {
    expect(levelForXp(0)).toBe(1);
    expect(levelForXp(39)).toBe(1);
    expect(levelForXp(40)).toBe(2);
    expect(levelForXp(119)).toBe(2);
    expect(levelForXp(120)).toBe(3);
    expect(levelForXp(100000)).toBe(3);
  });

  it('deploymentCost adds level, xp and wrecked surcharges', () => {
    const base = UNITS.bruno.cost;
    expect(deploymentCost(unit(1, 'bruno'))).toBe(base);
    expect(deploymentCost(unit(1, 'bruno', { level: 3 }))).toBe(base + 2 * ECONOMY.levelSurcharge);
    expect(deploymentCost(unit(1, 'bruno', { xp: 250 }))).toBe(base + 2 * ECONOMY.xpSurcharge);
    expect(deploymentCost(unit(1, 'bruno', { xp: 99 }))).toBe(base);
    expect(deploymentCost(unit(1, 'bruno', { wrecked: true }))).toBe(base + ECONOMY.repairFee);
    expect(deploymentCost(unit(1, 'bruno', { level: 2, xp: 100, wrecked: true }))).toBe(
      base + ECONOMY.levelSurcharge + ECONOMY.xpSurcharge + ECONOMY.repairFee,
    );
    const econ: EconomyTuning = { ...ECONOMY, levelSurcharge: 4, xpSurcharge: 3, xpSurchargeStep: 10, repairFee: 7 };
    expect(deploymentCost(unit(1, 'zippy', { level: 2, xp: 25, wrecked: true }), econ)).toBe(1 + 4 + 6 + 7);
  });

  it('recruitCost is the base cost', () => {
    expect(recruitCost('stompy')).toBe(UNITS.stompy.cost);
  });

  it('deployCap grows per round', () => {
    expect(deployCap(1)).toBe(ECONOMY.capBase);
    expect(deployCap(4)).toBe(ECONOMY.capBase + 3 * ECONOMY.capPerRound);
  });

  it('cheapestCost and isBroke', () => {
    const cheapestUnit = Math.min(...Object.values(UNITS).map((u) => u.cost));
    expect(cheapestCost(player('A', []))).toBe(cheapestUnit);
    // A garage unit costing more than the cheapest recruit does not raise the minimum.
    expect(cheapestCost(player('A', [unit(1, 'stompy')]))).toBe(cheapestUnit);
    // A wrecked, levelled garage unit is never cheaper than a new recruit here.
    const costly = unit(1, 'zippy', { level: 3, xp: 500, wrecked: true });
    expect(cheapestCost(player('A', [costly]))).toBe(cheapestUnit);
    // With a tuning where recruits are not the cheapest, the garage still counts via min.
    expect(isBroke(player('A', [], { supply: cheapestUnit - 1 }))).toBe(true);
    expect(isBroke(player('A', [], { supply: cheapestUnit }))).toBe(false);
    expect(isBroke(player('A', [], { supply: 0 }))).toBe(true);
  });
});

describe('round order and seeds', () => {
  it('firstSideForRound alternates', () => {
    expect(firstSideForRound(1)).toBe('A');
    expect(firstSideForRound(2)).toBe('B');
    expect(firstSideForRound(3)).toBe('A');
    expect(firstSideForRound(10)).toBe('B');
    expect(otherSide('A')).toBe('B');
    expect(otherSide('B')).toBe('A');
  });

  it('roundSeed is a uint32, deterministic and differs per round', () => {
    const seeds = new Set<number>();
    for (let r = 1; r <= 10; r++) {
      const s = roundSeed(12345, r);
      expect(Number.isInteger(s)).toBe(true);
      expect(s).toBeGreaterThanOrEqual(0);
      expect(s).toBeLessThan(2 ** 32);
      expect(roundSeed(12345, r)).toBe(s);
      seeds.add(s);
    }
    expect(seeds.size).toBe(10);
    expect(roundSeed(1, 1)).not.toBe(roundSeed(2, 1));
  });

  it('pickName is deterministic and avoids used names', () => {
    const a = pickName(7, 3, []);
    expect(UNIT_NAMES).toContain(a);
    expect(pickName(7, 3, [])).toBe(a);
    const b = pickName(7, 3, [a]);
    expect(b).not.toBe(a);
    expect(UNIT_NAMES).toContain(b);
    // Everything but one used: the last free name is found.
    const free = UNIT_NAMES[10]!;
    expect(pickName(7, 3, UNIT_NAMES.filter((n) => n !== free))).toBe(free);
  });

  it('pickName adds a suffix when all names are used', () => {
    const name = pickName(7, 3, UNIT_NAMES);
    expect(UNIT_NAMES).not.toContain(name);
    expect(name.endsWith(' 2')).toBe(true);
    expect(UNIT_NAMES).toContain(name.slice(0, -2));
    const next = pickName(7, 3, [...UNIT_NAMES, name]);
    expect(next).toBe(`${name.slice(0, -2)} 3`);
  });
});

describe('geometry', () => {
  it('blockInHalf edges for both sides', () => {
    const h = map.height;
    const w = map.width;
    // A
    expect(blockInHalf(map, 'A', 0, 0)).toBe(true);
    expect(blockInHalf(map, 'A', w - 2, h / 2 - 2)).toBe(true);
    expect(blockInHalf(map, 'A', 0, h / 2 - 1)).toBe(false);
    expect(blockInHalf(map, 'A', -1, 0)).toBe(false);
    expect(blockInHalf(map, 'A', 0, -1)).toBe(false);
    expect(blockInHalf(map, 'A', w - 1, 0)).toBe(false);
    expect(blockInHalf(map, 'A', 0, h / 2)).toBe(false);
    // B
    expect(blockInHalf(map, 'B', 0, h / 2)).toBe(true);
    expect(blockInHalf(map, 'B', w - 2, h - 2)).toBe(true);
    expect(blockInHalf(map, 'B', 0, h / 2 - 1)).toBe(false);
    expect(blockInHalf(map, 'B', 0, h - 1)).toBe(false);
    expect(blockInHalf(map, 'B', w - 1, h / 2)).toBe(false);
    expect(blockInHalf(map, 'B', -1, h / 2)).toBe(false);
  });

  it('blocksOverlap', () => {
    expect(blocksOverlap(0, 0, 0, 0)).toBe(true);
    expect(blocksOverlap(0, 0, 1, 1)).toBe(true);
    expect(blocksOverlap(0, 0, 2, 0)).toBe(false);
    expect(blocksOverlap(0, 0, 0, 2)).toBe(false);
    expect(blocksOverlap(3, 3, 2, 4)).toBe(true);
    expect(blocksOverlap(3, 3, 1, 3)).toBe(false);
  });
});

describe('drafts', () => {
  const garage = [unit(1, 'zippy'), unit(2, 'bruno'), unit(3, 'stompy')];
  const p = player('A', garage);
  const ctx = ctxOf(p);

  it('emptyDraft, draftUnits, findPlacement, placementAtTile', () => {
    const d = emptyDraft('A');
    expect(d).toEqual({ side: 'A', placements: [], recruits: [], discarded: [], purchases: [] });
    const recruit = unit(9, 'pip');
    const d2: SetupDraft = { ...d, recruits: [recruit], discarded: [2] };
    expect(draftUnits(p, d2).map((u) => u.id)).toEqual([1, 3, 9]);
    const d3 = ok(placeUnit(ctx, d, 1, 4, 4));
    expect(findPlacement(d3, 1)?.x).toBe(4);
    expect(findPlacement(d3, 2)).toBeUndefined();
    expect(placementAtTile(d3, 5, 5)?.unitId).toBe(1);
    expect(placementAtTile(d3, 4, 4)?.unitId).toBe(1);
    expect(placementAtTile(d3, 6, 4)).toBeUndefined();
    expect(placementAtTile(d3, 3, 4)).toBeUndefined();
  });

  it('placeUnit succeeds, defaults stance to record, does not mutate', () => {
    const q = player('A', [unit(1, 'zippy', { stance: 'aggressive' }), unit(2)]);
    const d = emptyDraft('A');
    const snapshot = JSON.stringify(d);
    const r = ok(placeUnit(ctxOf(q), d, 1, 0, 0));
    expect(JSON.stringify(d)).toBe(snapshot);
    expect(r.placements).toEqual([{ unitId: 1, x: 0, y: 0, stance: 'aggressive' }]);
    const r2 = ok(placeUnit(ctxOf(q), r, 2, 2, 0, 'defensive'));
    expect(r2.placements[1]).toEqual({ unitId: 2, x: 2, y: 0, stance: 'defensive' });
    expect(r.placements.length).toBe(1);
  });

  it('placeUnit errors', () => {
    const d = emptyDraft('A');
    expect(err(placeUnit(ctx, d, 99, 0, 0))).toBe('unknown-unit');
    const d1 = ok(placeUnit(ctx, d, 1, 0, 0));
    expect(err(placeUnit(ctx, d1, 1, 4, 0))).toBe('already-placed');
    expect(err(placeUnit(ctx, d1, 2, 0, 11))).toBe('out-of-half');
    expect(err(placeUnit(ctx, d1, 2, 1, 1))).toBe('overlap');
    // order: out-of-half before overlap, unknown before already-placed
    expect(err(placeUnit(ctx, d1, 99, 0, 0))).toBe('unknown-unit');
    // over-cap: bruno (3) + stompy (5) + zippy (1) = 9 ok, add more beyond 10
    const big = player('A', [unit(1, 'stompy'), unit(2, 'stompy'), unit(3, 'stompy')]);
    let bd = ok(placeUnit(ctxOf(big), emptyDraft('A'), 1, 0, 0));
    bd = ok(placeUnit(ctxOf(big), bd, 2, 2, 0));
    expect(err(placeUnit(ctxOf(big), bd, 3, 4, 0))).toBe('over-cap');
    // over-supply: cap is fine (round 5 cap 18) but supply 6 is not
    const poor = player('A', [unit(1, 'stompy'), unit(2, 'stompy')], { supply: 6 });
    const pd = ok(placeUnit(ctxOf(poor, 5), emptyDraft('A'), 1, 0, 0));
    expect(err(placeUnit(ctxOf(poor, 5), pd, 2, 2, 0))).toBe('over-supply');
    // over-deploy-limit
    const many = Array.from({ length: 13 }, (_, i) => unit(i + 1, 'zippy'));
    const mp = player('A', many, { supply: 100 });
    const mctx = ctxOf(mp, 10);
    let md = emptyDraft('A');
    for (let i = 0; i < 12; i++) md = ok(placeUnit(mctx, md, i + 1, (i % 6) * 2, Math.floor(i / 6) * 2));
    expect(md.placements.length).toBe(12);
    expect(err(placeUnit(mctx, md, 13, 12, 0))).toBe('over-deploy-limit');
  });

  it('recruitAndPlace works and errors', () => {
    const q = player('A', [unit(1)]);
    const d = emptyDraft('A');
    const snapshot = JSON.stringify(d);
    const r = ok(recruitAndPlace(ctxOf(q), d, 'patch', 10, 'Nugget', 6, 6));
    expect(JSON.stringify(d)).toBe(snapshot);
    expect(r.recruits).toEqual([
      { id: 10, kind: 'patch', name: 'Nugget', level: 1, xp: 0, wrecked: false, stance: 'balanced', kills: 0, battles: 0, upgrades: [], offer: null },
    ]);
    expect(r.placements).toEqual([{ unitId: 10, x: 6, y: 6, stance: 'balanced' }]);
    expect(err(recruitAndPlace(ctxOf(q), r, 'zippy', 11, 'X', 6, 6))).toBe('overlap');
    expect(err(recruitAndPlace(ctxOf(q), r, 'zippy', 11, 'X', 0, 11))).toBe('out-of-half');
    // failed recruit leaves the input draft without it
    expect(r.recruits.length).toBe(1);
    // over-cap: patch 2 + stompy 5 + stompy 5 = 12 > 10
    let c = ok(recruitAndPlace(ctxOf(q), emptyDraft('A'), 'stompy', 20, 'S', 0, 0));
    c = ok(recruitAndPlace(ctxOf(q), c, 'stompy', 21, 'S2', 2, 0));
    expect(err(recruitAndPlace(ctxOf(q), c, 'patch', 22, 'P', 4, 0))).toBe('over-cap');
    // over-supply
    const poor = player('A', [], { supply: 4 });
    expect(err(recruitAndPlace(ctxOf(poor), emptyDraft('A'), 'stompy', 30, 'S', 0, 0))).toBe('over-supply');
    // garage-full
    const full = player('A', Array.from({ length: ECONOMY.garageSize }, (_, i) => unit(i + 1)));
    expect(err(recruitAndPlace(ctxOf(full), emptyDraft('A'), 'zippy', 100, 'Z', 0, 0))).toBe('garage-full');
    // discarding one makes room
    const dd = ok(discardUnit(full, emptyDraft('A'), 1));
    expect(err(recruitAndPlace(ctxOf(full), dd, 'zippy', 100, 'Z', 0, 0))).toBeUndefined();
  });

  it('moveUnit', () => {
    const d = ok(placeUnit(ctx, ok(placeUnit(ctx, emptyDraft('A'), 1, 0, 0)), 2, 4, 0));
    const snapshot = JSON.stringify(d);
    const moved = ok(moveUnit(ctx, d, 1, 8, 8));
    expect(JSON.stringify(d)).toBe(snapshot);
    expect(findPlacement(moved, 1)).toMatchObject({ x: 8, y: 8 });
    // moving onto itself (shift by one) is fine
    expect(err(moveUnit(ctx, d, 1, 1, 0))).toBeUndefined();
    expect(err(moveUnit(ctx, d, 3, 8, 8))).toBe('not-placed');
    expect(err(moveUnit(ctx, d, 1, 8, 11))).toBe('out-of-half');
    expect(err(moveUnit(ctx, d, 1, 5, 1))).toBe('overlap');
  });

  it('removePlacement, including dropping a recruit', () => {
    const d = ok(placeUnit(ctx, emptyDraft('A'), 1, 0, 0));
    expect(ok(removePlacement(d, 1)).placements).toEqual([]);
    expect(err(removePlacement(d, 2))).toBe('not-placed');
    const r = ok(recruitAndPlace(ctx, d, 'zippy', 50, 'R', 4, 0));
    const removed = ok(removePlacement(r, 50));
    expect(removed.recruits).toEqual([]);
    expect(removed.placements.length).toBe(1);
    expect(r.recruits.length).toBe(1);
  });

  it('setStance', () => {
    const d = ok(placeUnit(ctx, emptyDraft('A'), 1, 0, 0));
    const s = ok(setStance(d, 1, 'defensive'));
    expect(findPlacement(s, 1)?.stance).toBe('defensive');
    expect(findPlacement(d, 1)?.stance).toBe('balanced');
    expect(err(setStance(d, 2, 'defensive'))).toBe('not-placed');
  });

  it('discardUnit', () => {
    const d = emptyDraft('A');
    const r = ok(discardUnit(p, d, 2));
    expect(r.discarded).toEqual([2]);
    expect(d.discarded).toEqual([]);
    expect(draftUnits(p, r).map((u) => u.id)).toEqual([1, 3]);
    expect(err(discardUnit(p, r, 2))).toBe('unknown-unit');
    expect(err(discardUnit(p, d, 99))).toBe('unknown-unit');
    const placed = ok(placeUnit(ctx, d, 1, 0, 0));
    expect(err(discardUnit(p, placed, 1))).toBe('already-placed');
    // a recruit cannot be discarded
    const rec = ok(recruitAndPlace(ctx, d, 'zippy', 60, 'R', 0, 0));
    expect(err(discardUnit(p, rec, 60))).toBe('unknown-unit');
  });

  it('draftBudget', () => {
    const q = player('A', [unit(1, 'bruno'), unit(2, 'stompy', { wrecked: true }), unit(3)], { supply: 8 });
    const c = ctxOf(q, 2); // cap 12
    let d = ok(placeUnit(c, emptyDraft('A'), 1, 0, 0));
    expect(draftBudget(c, emptyDraft('A'))).toEqual({
      spent: 0,
      cap: 12,
      left: 8,
      upgradeSpent: 0,
      supplyLeft: 8,
      deployed: 0,
      deployLimit: ECONOMY.deployLimit,
      garageCount: 3,
      garageSize: ECONOMY.garageSize,
    });
    expect(draftBudget(c, d)).toMatchObject({ spent: 3, cap: 12, left: 5, deployed: 1 });
    d = ok(recruitAndPlace(c, d, 'pip', 9, 'P', 4, 0));
    d = ok(discardUnit(q, d, 3));
    expect(draftBudget(c, d)).toMatchObject({ spent: 4, left: 4, deployed: 2, garageCount: 3 });
    // cap below supply
    const rich = player('A', [unit(1)], { supply: 100 });
    expect(draftBudget(ctxOf(rich, 1), emptyDraft('A')).left).toBe(10);
  });

  it('repeatLastPlacements skips missing units and ones over cap, keeps stance', () => {
    const q = player('A', [unit(1, 'stompy'), unit(2, 'stompy'), unit(4, 'zippy')], {
      lastPlacements: [
        { unitId: 1, x: 0, y: 0, stance: 'aggressive' },
        { unitId: 2, x: 2, y: 0, stance: 'defensive' },
        { unitId: 3, x: 4, y: 0, stance: 'balanced' }, // no longer in garage
        { unitId: 4, x: 6, y: 0, stance: 'defensive' },
      ],
    });
    const start = emptyDraft('A');
    const r = repeatLastPlacements(ctxOf(q, 1), start);
    expect(start.placements).toEqual([]);
    // stompy 5 + stompy 5 = 10 fits cap 10; zippy would be 11 -> skipped
    expect(r.placements.map((x) => x.unitId)).toEqual([1, 2]);
    expect(r.placements[0]!.stance).toBe('aggressive');
    const r2 = repeatLastPlacements(ctxOf(q, 3), start); // cap 14: all present ones fit
    expect(r2.placements.map((x) => x.unitId)).toEqual([1, 2, 4]);
    expect(r2.placements[2]!.stance).toBe('defensive');
  });

  it('canReady', () => {
    expect(canReady(emptyDraft('A'))).toBe('no-units');
    expect(canReady(ok(placeUnit(ctx, emptyDraft('A'), 1, 0, 0)))).toBeNull();
  });
});

describe('buildBattleInput', () => {
  const pa = player('A', [unit(5, 'zippy'), unit(2, 'bruno', { wrecked: true }), unit(8, 'pip')]);
  const pb = player('B', [unit(11, 'shelly'), unit(12, 'patch')]);
  const players = { A: pa, B: pb };

  function drafts(): Record<Side, SetupDraft> {
    let da = emptyDraft('A');
    da = ok(placeUnit(ctxOf(pa), da, 8, 0, 0));
    da = ok(placeUnit(ctxOf(pa), da, 2, 2, 0, 'aggressive'));
    da = ok(placeUnit(ctxOf(pa), da, 5, 4, 0));
    let db = emptyDraft('B');
    db = ok(placeUnit(ctxOf(pb), db, 12, 0, 12, 'defensive'));
    db = ok(placeUnit(ctxOf(pb), db, 11, 2, 12));
    return { A: da, B: db };
  }

  it('interleaves starting with A in odd rounds', () => {
    const b = buildBattleInput(99, 1, players, drafts());
    expect(b.recordIds).toEqual([2, 11, 5, 12, 8]);
    expect(b.simIds).toEqual([1, 2, 3, 4, 5]);
    expect(b.units.map((u) => u.id)).toEqual([1, 2, 3, 4, 5]);
    expect(b.units.map((u) => u.side)).toEqual(['A', 'B', 'A', 'B', 'A']);
    expect(b.roundSeed).toBe(roundSeed(99, 1));
  });

  it('interleaves starting with B in even rounds', () => {
    const b = buildBattleInput(99, 2, players, drafts());
    expect(b.recordIds).toEqual([11, 2, 12, 5, 8]);
    expect(b.units.map((u) => u.side)).toEqual(['B', 'A', 'B', 'A', 'A']);
    expect(b.roundSeed).toBe(roundSeed(99, 2));
    expect(b.roundSeed).not.toBe(buildBattleInput(99, 1, players, drafts()).roundSeed);
  });

  it('copies kind, position, stance and wrecked effect', () => {
    const b = buildBattleInput(99, 1, players, drafts());
    expect(b.units[0]).toEqual({
      id: 1,
      side: 'A',
      kind: 'bruno',
      x: 2,
      y: 0,
      stance: 'aggressive',
      effects: [{ id: 'wrecked', stacks: 1 }],
    });
    expect(b.units[1]).toMatchObject({ kind: 'shelly', side: 'B', x: 2, y: 12, effects: [] });
    expect(b.units[3]).toMatchObject({ kind: 'patch', stance: 'defensive' });
  });

  it('includes recruits and is accepted by simulate()', () => {
    const d = drafts();
    const dr = ok(recruitAndPlace(ctxOf(pb), d.B, 'stompy', 40, 'Rex', 6, 12));
    const b = buildBattleInput(99, 1, players, { A: d.A, B: dr });
    expect(new Set(b.units.map((u) => u.id)).size).toBe(b.units.length);
    expect(b.units.some((u) => u.kind === 'stompy')).toBe(true);
    const res = simulate({ map: generateTerrain(1), roundSeed: b.roundSeed, units: b.units, maxTicks: 200 });
    expect(res.outcomes.length).toBe(b.units.length);
  });
});

describe('damageBySource and pickMvp', () => {
  it('sums damage events per source', () => {
    const ev = [
      { type: 'damage', tick: 1, targetId: 2, sourceId: 1, amount: 5, hp: 1, weapon: 'mg', splash: false },
      { type: 'damage', tick: 2, targetId: 3, sourceId: 1, amount: 7, hp: 1, weapon: 'mg', splash: false },
      { type: 'damage', tick: 3, targetId: 1, sourceId: 2, amount: 2, hp: 1, weapon: 'mg', splash: false },
      { type: 'die', tick: 3, id: 2, killerId: 1 },
    ] as SimEvent[];
    const m = damageBySource(ev);
    expect(m.get(1)).toBe(12);
    expect(m.get(2)).toBe(2);
    expect(m.get(3)).toBeUndefined();
    expect(damageBySource([]).size).toBe(0);
  });

  function line(unitId: number, over: Partial<UnitRoundLine> = {}): UnitRoundLine {
    return {
      unitId,
      side: 'A',
      kind: 'zippy',
      name: 'n',
      survived: false,
      kills: 0,
      damage: 0,
      xpGained: 0,
      levelBefore: 1,
      levelAfter: 1,
      wrecked: true,
      title: null,
      newTitle: false,
      ...over,
    };
  }

  it('pickMvp tie-breaks', () => {
    expect(pickMvp([])).toBeNull();
    expect(pickMvp([line(4), line(2)])).toBe(2);
    expect(pickMvp([line(1, { kills: 1 }), line(2, { kills: 2 })])).toBe(2);
    expect(pickMvp([line(1, { kills: 2, damage: 5 }), line(2, { kills: 2, damage: 9 })])).toBe(2);
    expect(pickMvp([line(1, { damage: 9 }), line(2, { damage: 9, survived: true })])).toBe(2);
    expect(pickMvp([line(3, { survived: true }), line(2, { survived: true }), line(7, { survived: true })])).toBe(2);
    // kills outrank damage and survival
    expect(pickMvp([line(1, { damage: 100, survived: true }), line(2, { kills: 1 })])).toBe(2);
  });
});

describe('resolveRound', () => {
  it('resolves a real simulated battle', () => {
    const pa = player('A', [unit(1, 'bruno'), unit(2, 'zippy'), unit(3, 'pip')]);
    const pb = player('B', [unit(11, 'bruno'), unit(12, 'sparky', { wrecked: true })]);
    const players = { A: pa, B: pb };
    let da = emptyDraft('A');
    da = ok(placeUnit(ctxOf(pa), da, 1, 10, 8, 'aggressive'));
    da = ok(placeUnit(ctxOf(pa), da, 2, 14, 8, 'aggressive'));
    da = ok(discardUnit(pa, da, 3));
    da = ok(recruitAndPlace(ctxOf(pa), da, 'zippy', 21, 'Newbie', 18, 8));
    let db = emptyDraft('B');
    db = ok(placeUnit(ctxOf(pb), db, 11, 10, 14, 'aggressive'));
    db = ok(placeUnit(ctxOf(pb), db, 12, 14, 14, 'aggressive'));
    const frozenA = JSON.stringify(da);
    const frozenPlayers = JSON.stringify(players);
    const battle = buildBattleInput(5, 1, players, { A: da, B: db });
    const result = simulate({ map: generateTerrain(1), roundSeed: battle.roundSeed, units: battle.units, maxTicks: 1200 });
    const out = resolveRound(1, players, { A: da, B: db }, battle, result);
    expect(JSON.stringify(da)).toBe(frozenA);
    expect(JSON.stringify(players)).toBe(frozenPlayers);

    const { players: np, summary } = out;
    expect(summary.round).toBe(1);
    expect(summary.winner).toBe(result.winner);
    expect(summary.ticks).toBe(result.ticks);
    expect(summary.endReason).toBe(result.endReason);
    expect(summary.units.map((u) => u.unitId)).toEqual([1, 2, 11, 12, 21]);

    // garage: recruit joined, discarded left, sorted
    expect(np.A.garage.map((u) => u.id)).toEqual([1, 2, 21]);
    expect(np.B.garage.map((u) => u.id)).toEqual([11, 12]);

    // per-unit xp / wrecked vs outcomes
    const simIdOf = new Map(battle.recordIds.map((rid, i) => [rid, battle.simIds[i]!]));
    for (const rec of [...np.A.garage, ...np.B.garage]) {
      const oc = result.outcomes.find((o) => o.id === simIdOf.get(rec.id))!;
      const before = [...pa.garage, ...pb.garage].find((u) => u.id === rec.id);
      const base = before?.xp ?? 0;
      expect(rec.battles).toBe((before?.battles ?? 0) + 1);
      expect(rec.kills).toBe(oc.kills);
      expect(rec.wrecked).toBe(!oc.alive);
      expect(rec.xp).toBe(base + (oc.alive ? oc.xp : Math.floor(oc.xp / 2)));
      const pl = [...da.placements, ...db.placements].find((x) => x.unitId === rec.id)!;
      expect(rec.stance).toBe(pl.stance);
    }

    // supply arithmetic
    const survBase = (side: Side) =>
      result.outcomes
        .filter((o) => o.side === side && o.alive)
        .reduce((s, o) => s + UNITS[battle.units.find((u) => u.id === o.id)!.kind].cost, 0);
    const sa = summary.sides.A;
    const sb = summary.sides.B;
    expect(sa.supplyBefore).toBe(30);
    expect(sa.spent).toBe(UNITS.bruno.cost + UNITS.zippy.cost + UNITS.zippy.cost);
    expect(sb.spent).toBe(UNITS.bruno.cost + UNITS.sparky.cost + ECONOMY.repairFee);
    if (result.winner === 'A') {
      expect(sa.income).toBe(ECONOMY.incomeWinner);
      expect(sb.income).toBe(ECONOMY.incomeLoser);
      expect(sb.damage).toBe(Math.floor((ECONOMY.battleDamageBp * survBase('A')) / 10000));
      expect(sa.damage).toBe(0);
      expect(np.A.roundsWon).toBe(1);
      expect(np.B.roundsWon).toBe(0);
    } else if (result.winner === 'B') {
      expect(sb.income).toBe(ECONOMY.incomeWinner);
      expect(sa.damage).toBe(Math.floor((ECONOMY.battleDamageBp * survBase('B')) / 10000));
      expect(np.B.roundsWon).toBe(1);
    } else {
      expect(sa.income).toBe(ECONOMY.incomeDraw);
      expect(sb.income).toBe(ECONOMY.incomeDraw);
      expect(sa.damage + sb.damage).toBe(0);
    }
    expect(np.A.supply).toBe(Math.max(0, sa.supplyBefore - sa.spent + sa.income - sa.damage));
    expect(np.B.supply).toBe(Math.max(0, sb.supplyBefore - sb.spent + sb.income - sb.damage));
    expect(sa.supplyAfter).toBe(np.A.supply);
    expect(sa.fielded).toBe(3);
    expect(sb.fielded).toBe(2);
    expect(np.A.lastPlacements).toEqual(da.placements);
    expect(np.B.lastPlacements).toEqual(db.placements);
    expect(summary.mvp).not.toBeNull();
  });

  it('hand-made result: exact xp halving, levels and damage', () => {
    const pa = player('A', [unit(1, 'bruno', { xp: 30, level: 1 }), unit(2, 'stompy', { xp: 110, level: 2 }), unit(3, 'pip')], {
      supply: 20,
    });
    const pb = player('B', [unit(11, 'stompy'), unit(12, 'patch'), unit(13, 'bruno')], { supply: 20 });
    const players = { A: pa, B: pb };
    let da = emptyDraft('A');
    da = ok(placeUnit(ctxOf(pa), da, 1, 0, 0));
    da = ok(placeUnit(ctxOf(pa), da, 2, 2, 0, 'defensive'));
    let db = emptyDraft('B');
    db = ok(placeUnit(ctxOf(pb), db, 11, 0, 12));
    db = ok(placeUnit(ctxOf(pb), db, 12, 2, 12));
    db = ok(placeUnit(ctxOf(pb), db, 13, 4, 12));
    // Round 1: sim ids 1:A1, 2:B11, 3:A2, 4:B12, 5:B13
    const battle = buildBattleInput(1, 1, players, { A: da, B: db });
    expect(battle.recordIds).toEqual([1, 11, 2, 12, 13]);
    const events = [
      { type: 'damage', tick: 5, targetId: 2, sourceId: 1, amount: 10, hp: 1, weapon: 'mg', splash: false },
      { type: 'damage', tick: 6, targetId: 4, sourceId: 1, amount: 4, hp: 1, weapon: 'mg', splash: false },
      { type: 'damage', tick: 7, targetId: 1, sourceId: 2, amount: 3, hp: 1, weapon: 'mg', splash: false },
    ] as SimEvent[];
    const result = {
      events,
      winner: 'A',
      endReason: 'eliminated',
      ticks: 321,
      outcomes: [
        { id: 1, side: 'A', alive: true, hp: 5, kills: 2, xp: 45 }, // bruno survives: +45 -> 75, level 2
        { id: 2, side: 'B', alive: false, hp: 0, kills: 0, xp: 0 },
        { id: 3, side: 'A', alive: false, hp: 0, kills: 1, xp: 51 }, // stompy dies: +25 -> 135, level 3
        { id: 4, side: 'B', alive: false, hp: 0, kills: 0, xp: 7 }, // patch dies: +3
        { id: 5, side: 'B', alive: false, hp: 0, kills: 0, xp: 0 },
      ],
    } as unknown as SimResult;
    const { players: np, summary } = resolveRound(1, players, { A: da, B: db }, battle, result);

    const a1 = np.A.garage.find((u) => u.id === 1)!;
    expect(a1).toMatchObject({ xp: 75, level: 2, wrecked: false, kills: 2, battles: 1, stance: 'balanced' });
    const a2 = np.A.garage.find((u) => u.id === 2)!;
    expect(a2).toMatchObject({ xp: 135, level: 3, wrecked: true, kills: 1, battles: 1, stance: 'defensive' });
    const a3 = np.A.garage.find((u) => u.id === 3)!;
    expect(a3).toEqual(pa.garage[2]); // unfielded unit untouched
    expect(np.B.garage.find((u) => u.id === 12)).toMatchObject({ xp: 3, wrecked: true, level: 1 });
    expect(np.B.garage.find((u) => u.id === 11)).toMatchObject({ xp: 0, wrecked: true });

    // spend: A: bruno (3 + xp30 -> 0) = 3; stompy (5 + level 1 + xp 1) = 7 -> 10
    expect(summary.sides.A.spent).toBe(10);
    // B: stompy 5 + patch 2 + bruno 3
    expect(summary.sides.B.spent).toBe(10);
    // Winner A income 8, survivors: bruno (3). B loses 3.
    expect(summary.sides.A.income).toBe(8);
    expect(summary.sides.B.income).toBe(5);
    const dmg = Math.floor((ECONOMY.battleDamageBp * UNITS.bruno.cost) / 10000); // 3 at 100%, 2 at 75%
    expect(summary.sides.B.damage).toBe(dmg);
    expect(summary.sides.A.damage).toBe(0);
    expect(np.A.supply).toBe(20 - 10 + 8);
    expect(np.B.supply).toBe(20 - 10 + 5 - dmg);
    expect(np.A.roundsWon).toBe(1);
    expect(np.B.roundsWon).toBe(0);
    expect(summary.sides.A).toMatchObject({ fielded: 2, survivors: 1, supplyBefore: 20, supplyAfter: 18 });
    expect(summary.sides.B).toMatchObject({ fielded: 3, survivors: 0 });

    const l1 = summary.units.find((u) => u.unitId === 1)!;
    expect(l1).toMatchObject({ survived: true, kills: 2, damage: 14, xpGained: 45, levelBefore: 1, levelAfter: 2, wrecked: false });
    const l2 = summary.units.find((u) => u.unitId === 2)!;
    expect(l2).toMatchObject({ survived: false, xpGained: 25, levelBefore: 2, levelAfter: 3, wrecked: true, damage: 0 });
    expect(summary.units.find((u) => u.unitId === 11)!.damage).toBe(3);
    expect(summary.mvp).toBe(1);
    expect(summary.winner).toBe('A');
    expect(summary.ticks).toBe(321);
    expect(np.A.lastPlacements).toEqual(da.placements);
  });

  it('hand-made result: draw, supply floors at zero, level never drops', () => {
    const pa = player('A', [unit(1, 'stompy', { level: 3, xp: 0 })], { supply: 8 });
    const pb = player('B', [unit(11, 'zippy')], { supply: 30 });
    let da = emptyDraft('A');
    da = ok(placeUnit(ctxOf(pa, 5), da, 1, 0, 0));
    let db = emptyDraft('B');
    db = ok(placeUnit(ctxOf(pb), db, 11, 0, 12));
    const battle = buildBattleInput(1, 1, { A: pa, B: pb }, { A: da, B: db });
    const draw = {
      events: [],
      winner: 'draw',
      endReason: 'timeout',
      ticks: 600,
      outcomes: [
        { id: 1, side: 'A', alive: true, hp: 1, kills: 0, xp: 0 },
        { id: 2, side: 'B', alive: true, hp: 1, kills: 0, xp: 0 },
      ],
    } as unknown as SimResult;
    const r = resolveRound(5, { A: pa, B: pb }, { A: da, B: db }, battle, draw);
    expect(r.summary.sides.A.income).toBe(ECONOMY.incomeDraw);
    expect(r.summary.sides.B.income).toBe(ECONOMY.incomeDraw);
    expect(r.summary.sides.A.damage + r.summary.sides.B.damage).toBe(0);
    expect(r.players.A.roundsWon + r.players.B.roundsWon).toBe(0);
    expect(r.players.A.garage[0]!.level).toBe(3); // xp 0 would be level 1; never decreases
    expect(r.summary.sides.A.spent).toBe(UNITS.stompy.cost + 2 * ECONOMY.levelSurcharge);
    expect(r.players.A.supply).toBe(8 - 7 + 6);

    // Loser with heavy damage floors at 0.
    const win = {
      ...draw,
      winner: 'B',
      endReason: 'eliminated',
      outcomes: [
        { id: 1, side: 'A', alive: false, hp: 0, kills: 0, xp: 0 },
        { id: 2, side: 'B', alive: true, hp: 1, kills: 1, xp: 5 },
      ],
    } as unknown as SimResult;
    const poor = player('A', [unit(1, 'stompy')], { supply: 5 });
    const da2 = ok(placeUnit(ctxOf(poor), emptyDraft('A'), 1, 0, 0));
    const b2 = buildBattleInput(1, 1, { A: poor, B: pb }, { A: da2, B: db });
    const r2 = resolveRound(1, { A: poor, B: pb }, { A: da2, B: db }, b2, win);
    // 5 - 5 + 5 - damage (zippy cost 1 at battleDamageBp 7500 rounds down to 0)
    const zippyDamage = Math.floor((ECONOMY.battleDamageBp * UNITS.zippy.cost) / 10000);
    expect(r2.summary.sides.A.damage).toBe(zippyDamage);
    expect(r2.players.A.supply).toBe(5 - zippyDamage);
    const heavy: EconomyTuning = { ...ECONOMY, battleDamageBp: 10000 * 20 };
    const r3 = resolveRound(1, { A: poor, B: pb }, { A: da2, B: db }, b2, win, heavy);
    expect(r3.players.A.supply).toBe(0);
  });
});

describe('matchEndCheck', () => {
  const mk = (a: number, b: number) => ({ A: player('A', [], { supply: a }), B: player('B', [], { supply: b }) });
  it('one broke loses', () => {
    expect(matchEndCheck(mk(0, 10), 2)).toEqual({ winner: 'B', reason: 'supply' });
    expect(matchEndCheck(mk(10, 0), 2)).toEqual({ winner: 'A', reason: 'supply' });
  });
  it('both broke is a draw', () => {
    expect(matchEndCheck(mk(0, 0), 2)).toEqual({ winner: 'draw', reason: 'supply' });
  });
  it('broke outranks maxRounds', () => {
    expect(matchEndCheck(mk(0, 10), ECONOMY.maxRounds)).toEqual({ winner: 'B', reason: 'supply' });
  });
  it('maxRounds: more supply wins, equal draws', () => {
    expect(matchEndCheck(mk(12, 9), ECONOMY.maxRounds)).toEqual({ winner: 'A', reason: 'maxRounds' });
    expect(matchEndCheck(mk(9, 12), ECONOMY.maxRounds)).toEqual({ winner: 'B', reason: 'maxRounds' });
    expect(matchEndCheck(mk(9, 9), ECONOMY.maxRounds)).toEqual({ winner: 'draw', reason: 'maxRounds' });
  });
  it('null otherwise', () => {
    expect(matchEndCheck(mk(12, 9), ECONOMY.maxRounds - 1)).toBeNull();
    expect(matchEndCheck(mk(1, 1), 1)).toBeNull();
  });
});
