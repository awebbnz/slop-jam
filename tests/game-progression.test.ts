// Level-up offers, titles, upgrade purchases in a setup draft, and their effect on the round.
import { describe, expect, it } from 'vitest';
import { ECONOMY } from '../src/data/economy';
import type { EconomyTuning } from '../src/data/economy';
import { deserializeMatch, migrateSave, serializeMatch } from '../src/game/match';
import { displayName, drawOffer, nextLevelXp, offerSeed, unitTitle } from '../src/game/progression';
import {
  buildBattleInput,
  buyUpgrade,
  cancelPurchase,
  discardUnit,
  draftBudget,
  draftUnits,
  emptyDraft,
  placeUnit,
  purchasePrice,
  recruitAndPlace,
  resolveRound,
  roundSeed,
  upgradeSpent,
} from '../src/game/rules';
import type { SetupContext } from '../src/game/rules';
import { buyBlock, upgradePool } from '../src/game/upgrades';
import { newMatch } from '../src/game/match';
import type { PlayerState, SetupDraft, UnitRecord } from '../src/game/types';
import { simulate } from '../src/sim/sim';
import { generateTerrain } from '../src/sim/terrain';
import { UNIT_KINDS } from '../src/sim/types';
import type { EffectRef, Side, SimResult, UnitKind } from '../src/sim/types';

const map = generateTerrain(1);

function unit(id: number, kind: UnitKind = 'bruno', over: Partial<UnitRecord> = {}): UnitRecord {
  return { id, kind, name: `U${id}`, level: 1, xp: 0, wrecked: false, stance: 'balanced', kills: 0, battles: 0, upgrades: [], offer: null, ...over };
}
function player(side: Side, garage: UnitRecord[], over: Partial<PlayerState> = {}): PlayerState {
  return { side, name: side, supply: 30, garage, roundsWon: 0, lastPlacements: [], ...over };
}
const ctxOf = (p: PlayerState, round = 1): SetupContext => ({ map, round, player: p });
function ok(r: { ok: boolean; draft?: SetupDraft; error?: string }): SetupDraft {
  if (!r.ok) throw new Error(`refused: ${r.error}`);
  return r.draft!;
}
const err = (r: { ok: boolean; error?: string }) => (r.ok ? undefined : r.error);
const offerOf = (level: number, ...ids: string[]) => ({ level, ids });

describe('offerSeed and drawOffer', () => {
  it('offerSeed formula', () => {
    expect(offerSeed(77, 5, 2)).toBe((77 ^ Math.imul(5, 0x9e3779b1) ^ Math.imul(2, 0x85ebca6b)) >>> 0);
    expect(offerSeed(77, 5, 2)).not.toBe(offerSeed(77, 6, 2));
  });

  it('is deterministic with distinct ids, at most offerSize, all buyable', () => {
    for (const kind of UNIT_KINDS) {
      for (let seed = 1; seed <= 20; seed++) {
        const a = drawOffer(seed, 3, kind, 2, []);
        const b = drawOffer(seed, 3, kind, 2, []);
        expect(a).toEqual(b);
        expect(a).not.toBeNull();
        expect(a!.level).toBe(2);
        expect(a!.ids.length).toBeLessThanOrEqual(ECONOMY.offerSize);
        expect(new Set(a!.ids).size).toBe(a!.ids.length);
        for (const id of a!.ids) expect(buyBlock(kind, 2, [], id)).toBeNull();
      }
    }
  });

  it('respects kind and level', () => {
    for (let seed = 0; seed < 200; seed++) {
      const z = drawOffer(seed, 1, 'zippy', 2, [])!;
      expect(z.ids).not.toContain('cluster_shot');
      expect(z.ids).not.toContain('afterimage');
    }
    const rare = upgradePool('zippy', 3).find((u) => u.tier === 'rare')!.id;
    let seen = false;
    for (let seed = 0; seed < 300; seed++) {
      const o = drawOffer(seed, 1, 'zippy', 3, [])!;
      if (o.ids.includes(rare)) seen = true;
    }
    expect(seen).toBe(true);
  });

  it('excludes blocked upgrades', () => {
    for (let seed = 0; seed < 200; seed++) {
      const o = drawOffer(seed, 1, 'bruno', 2, [{ id: 'homing', stacks: 1 }])!;
      expect(o.ids).not.toContain('lead');
      expect(o.ids).not.toContain('homing');
    }
  });

  it('returns fewer than offerSize or null when the pool is small', () => {
    const big: EconomyTuning = { ...ECONOMY, offerSize: 500 };
    const o = drawOffer(1, 1, 'zippy', 1, [], big)!;
    const pool = upgradePool('zippy', 1).filter((u) => buyBlock('zippy', 1, [], u.id) === null);
    expect(o.ids.length).toBe(pool.length);
    expect(new Set(o.ids)).toEqual(new Set(pool.map((u) => u.id)));
    // own everything buyable at max rank: nothing left
    const all: EffectRef[] = upgradePool('zippy', 1).map((u) => ({ id: u.id, stacks: u.prices.length }));
    expect(drawOffer(1, 1, 'zippy', 1, all)).toBeNull();
  });

  it('different seeds give different offers sometimes', () => {
    const set = new Set<string>();
    for (let seed = 0; seed < 30; seed++) set.add(drawOffer(seed, 1, 'boomer', 2, [])!.ids.join(','));
    expect(set.size).toBeGreaterThan(1);
  });
});

describe('titles and xp', () => {
  it('unitTitle thresholds', () => {
    expect(unitTitle(0)).toBeNull();
    expect(unitTitle(2)).toBeNull();
    expect(unitTitle(3)).toBe('the Brave');
    expect(unitTitle(5)).toBe('the Slayer');
    expect(unitTitle(9)).toBe('the Slayer');
    expect(unitTitle(10)).toBe('the Legend');
    expect(unitTitle(50)).toBe('the Legend');
  });
  it('displayName and nextLevelXp', () => {
    expect(displayName({ name: 'Pip', kills: 2 })).toBe('Pip');
    expect(displayName({ name: 'Pip', kills: 3 })).toBe('Pip the Brave');
    expect(nextLevelXp(1)).toBe(40);
    expect(nextLevelXp(2)).toBe(120);
    expect(nextLevelXp(3)).toBeNull();
  });
});

describe('buyUpgrade and friends', () => {
  const rec = unit(1, 'bruno', { level: 2, offer: offerOf(2, 'lead', 'hp_up', 'barrage') });
  const p = player('A', [rec, unit(2, 'zippy'), unit(3, 'pip', { level: 2, offer: offerOf(2, 'hp_up') })]);
  const c = ctxOf(p);

  it('errors in order', () => {
    const d = emptyDraft('A');
    expect(err(buyUpgrade(c, d, 99, 'lead'))).toBe('unknown-unit');
    const dd = ok(discardUnit(p, d, 1));
    expect(err(buyUpgrade(c, dd, 1, 'lead'))).toBe('unknown-unit');
    const rc = ok(recruitAndPlace(c, d, 'pip', 50, 'R', 0, 0));
    expect(err(buyUpgrade(c, rc, 50, 'hp_up'))).toBe('unknown-unit');
    const bought = ok(buyUpgrade(c, d, 1, 'lead'));
    expect(err(buyUpgrade(c, bought, 1, 'nonsense'))).toBe('already-bought');
    expect(err(buyUpgrade(c, d, 2, 'hp_up'))).toBe('no-offer');
    expect(err(buyUpgrade(c, d, 1, 'speed_up'))).toBe('not-offered');
    // offered but blocked by kind / level
    const bad = player('A', [unit(1, 'bruno', { level: 2, offer: offerOf(2, 'barrage') })]);
    expect(err(buyUpgrade(ctxOf(bad), d, 1, 'barrage'))).toBe('upgrade-blocked');
    const poor = player('A', [rec], { supply: 1 });
    expect(err(buyUpgrade(ctxOf(poor), d, 1, 'lead'))).toBe('over-supply');
  });

  it('success appends the purchase and does not mutate', () => {
    const d = emptyDraft('A');
    const snap = JSON.stringify(d);
    const r = ok(buyUpgrade(c, d, 1, 'lead'));
    expect(JSON.stringify(d)).toBe(snap);
    expect(r.purchases).toEqual([{ unitId: 1, upgradeId: 'lead' }]);
    const r2 = ok(buyUpgrade(c, r, 3, 'hp_up'));
    expect(r2.purchases.length).toBe(2);
  });

  it('over-supply counts deployment and earlier purchases', () => {
    const q = player('A', [rec, unit(3, 'pip', { level: 2, offer: offerOf(2, 'hp_up') })], { supply: 9 });
    const qc = ctxOf(q);
    const placed = ok(placeUnit(qc, emptyDraft('A'), 1, 0, 0)); // bruno costs more than 1
    const spent = draftBudget(qc, placed).spent;
    const lead = purchasePrice(q, 1, 'lead')!;
    const left = 9 - spent;
    expect(err(buyUpgrade(qc, placed, 3, 'hp_up'))).toBe(purchasePrice(q, 3, 'hp_up')! > left ? 'over-supply' : undefined);
    const tight = player('A', [rec], { supply: spent + lead - 1 });
    const placedT = ok(placeUnit(ctxOf(tight), emptyDraft('A'), 1, 0, 0));
    expect(err(buyUpgrade(ctxOf(tight), placedT, 1, 'lead'))).toBe('over-supply');
    const fine = player('A', [rec], { supply: spent + lead });
    const placedF = ok(placeUnit(ctxOf(fine), emptyDraft('A'), 1, 0, 0));
    expect(ok(buyUpgrade(ctxOf(fine), placedF, 1, 'lead')).purchases.length).toBe(1);
  });

  it('does not count against the cap', () => {
    const q = player('A', [unit(1, 'bruno', { level: 2, offer: offerOf(2, 'lead') }), unit(2, 'bruno'), unit(4, 'bruno')], { supply: 60 });
    const qc = ctxOf(q, 1); // cap 10
    let d = ok(placeUnit(qc, emptyDraft('A'), 2, 0, 0));
    for (let i = 0; i < 6; i++) {
      const r = placeUnit(qc, d, i % 2 === 0 ? 4 : 1, 4 * (i + 1), 0);
      if (r.ok) d = r.draft;
    }
    const b = draftBudget(qc, d);
    expect(b.spent).toBeGreaterThan(0);
    const before = b.cap - b.spent;
    expect(before).toBeLessThan(2);
    const d2 = ok(buyUpgrade(qc, d, 1, 'lead'));
    expect(draftBudget(qc, d2).spent).toBe(b.spent);
  });

  it('cancelPurchase', () => {
    const d = ok(buyUpgrade(c, emptyDraft('A'), 1, 'lead'));
    expect(err(cancelPurchase(emptyDraft('A'), 1))).toBe('not-bought');
    expect(ok(cancelPurchase(d, 1)).purchases).toEqual([]);
  });

  it('discardUnit drops the purchase', () => {
    const d = ok(buyUpgrade(c, emptyDraft('A'), 1, 'lead'));
    const dd = ok(discardUnit(p, d, 1));
    expect(dd.purchases).toEqual([]);
    expect(dd.discarded).toEqual([1]);
  });

  it('draftBudget with a purchase and placement over-supply', () => {
    const d = ok(buyUpgrade(c, emptyDraft('A'), 1, 'lead'));
    const price = purchasePrice(p, 1, 'lead')!;
    expect(upgradeSpent(p, d)).toBe(price);
    const b = draftBudget(c, d);
    expect(b).toMatchObject({ spent: 0, upgradeSpent: price, supplyLeft: 30 - price, left: Math.min(10, 30 - price) });
    const q = player('A', [rec, unit(2, 'zippy')], { supply: 4 });
    const qd = ok(buyUpgrade(ctxOf(q), emptyDraft('A'), 1, 'lead'));
    // supply 4, lead costs 2: a bruno-sized cost no longer fits
    const cost = draftBudget(ctxOf(q), ok(placeUnit(ctxOf(q), emptyDraft('A'), 2, 0, 0))).spent;
    expect(cost).toBeGreaterThan(0);
    expect(err(placeUnit(ctxOf(q), qd, 2, 0, 0))).toBe(4 - price >= cost ? undefined : 'over-supply');
    const tiny = player('A', [rec, unit(2, 'zippy')], { supply: price + cost - 1 });
    const td = ok(buyUpgrade(ctxOf(tiny), emptyDraft('A'), 1, 'lead'));
    expect(err(placeUnit(ctxOf(tiny), td, 2, 0, 0))).toBe('over-supply');
  });

  it('Lead rank 2 costs 4 when rank 1 is owned', () => {
    const q = player('A', [unit(1, 'bruno', { level: 2, upgrades: [{ id: 'lead', stacks: 1 }], offer: offerOf(2, 'lead') })]);
    expect(purchasePrice(q, 1, 'lead')).toBe(4);
    expect(purchasePrice(q, 1, 'nope')).toBeNull();
    expect(purchasePrice(q, 9, 'lead')).toBeNull();
    const d = ok(buyUpgrade(ctxOf(q), emptyDraft('A'), 1, 'lead'));
    expect(upgradeSpent(q, d)).toBe(4);
  });
});

describe('draftUnits and buildBattleInput with upgrades', () => {
  const rec = unit(1, 'bruno', { level: 2, wrecked: true, upgrades: [{ id: 'hp_up', stacks: 1 }], offer: offerOf(2, 'lead') });
  const pa = player('A', [rec]);
  const pb = player('B', [unit(11, 'pip')]);

  it('draftUnits applies the purchase', () => {
    const d = ok(buyUpgrade(ctxOf(pa), emptyDraft('A'), 1, 'lead'));
    const [u] = draftUnits(pa, d);
    expect(u!.upgrades.map((r) => r.id).sort()).toEqual(['hp_up', 'lead']);
    expect(u!.offer).toBeNull();
    expect(draftUnits(pa, emptyDraft('A'))[0]).toBe(rec);
    expect(pa.garage[0]!.offer).not.toBeNull();
  });

  it('puts wrecked first, then upgrades in canonical order, and simulate accepts it', () => {
    let da = ok(buyUpgrade(ctxOf(pa), emptyDraft('A'), 1, 'lead'));
    da = ok(placeUnit(ctxOf(pa), da, 1, 2, 0));
    const db = ok(placeUnit(ctxOf(pb), emptyDraft('B'), 11, 2, 24));
    const b = buildBattleInput(9, 1, { A: pa, B: pb }, { A: da, B: db });
    const fx = b.units[0]!.effects;
    expect(fx[0]).toEqual({ id: 'wrecked', stacks: 1 });
    expect(fx.slice(1).map((r) => r.id)).toEqual(draftUnits(pa, da)[0]!.upgrades.map((r) => r.id));
    expect(fx.length).toBe(3);
    const res = simulate({ map, roundSeed: b.roundSeed, units: b.units, maxTicks: 100 });
    expect(res.outcomes.length).toBe(2);
  });
});

function fakeResult(outcomes: { id: number; side: Side; alive: boolean; kills: number; xp: number }[], winner: 'A' | 'B' | 'draw' = 'A'): SimResult {
  return {
    events: [],
    finalState: {} as never,
    finalHash: 0,
    checkpoints: [],
    winner,
    endReason: 'eliminated',
    ticks: 10,
    outcomes: outcomes.map((o) => ({ ...o, hp: o.alive ? 10 : 0 })),
  };
}

describe('resolveRound with progression', () => {
  const pa = player('A', [unit(1, 'bruno', { level: 2, xp: 50, offer: offerOf(2, 'lead', 'hp_up'), kills: 2 }), unit(2, 'zippy', { offer: offerOf(1, 'hp_up') })]);
  const pb = player('B', [unit(11, 'pip')]);
  const players = { A: pa, B: pb };

  function run(da: SetupDraft, xp1: number, kills1: number) {
    let d = da;
    d = ok(placeUnit(ctxOf(pa), d, 1, 0, 0));
    const db = ok(placeUnit(ctxOf(pb), emptyDraft('B'), 11, 0, 24));
    const drafts = { A: d, B: db };
    const battle = buildBattleInput(5, 1, players, drafts);
    const sim1 = battle.simIds[battle.recordIds.indexOf(1)]!;
    const sim11 = battle.simIds[battle.recordIds.indexOf(11)]!;
    const result = fakeResult([
      { id: sim1, side: 'A', alive: true, kills: kills1, xp: xp1 },
      { id: sim11, side: 'B', alive: false, kills: 0, xp: 0 },
    ]);
    return { out: resolveRound(1, players, drafts, battle, result), battle };
  }

  it('charges upgrades, clears the offer and records the line', () => {
    const da = ok(buyUpgrade(ctxOf(pa), emptyDraft('A'), 1, 'lead'));
    const price = purchasePrice(pa, 1, 'lead')!;
    const { out } = run(da, 5, 0);
    const line = out.summary.sides.A;
    expect(line.upgrades).toBe(price);
    expect(line.supplyAfter).toBe(Math.max(0, line.supplyBefore - line.spent - price + line.income - line.damage));
    expect(out.summary.sides.B.upgrades).toBe(0);
    const rec = out.players.A.garage.find((u) => u.id === 1)!;
    expect(rec.offer).toBeNull();
    expect(rec.upgrades.some((r) => r.id === 'lead')).toBe(true);
    expect(out.players.A.garage.find((u) => u.id === 2)!.offer).toEqual(offerOf(1, 'hp_up')); // unfielded unchanged
  });

  it('keeps the offer without a level-up and draws a new one on level-up', () => {
    const { out: keep } = run(emptyDraft('A'), 5, 0);
    expect(keep.players.A.garage.find((u) => u.id === 1)!.offer).toEqual(offerOf(2, 'lead', 'hp_up'));
    const { out: up, battle } = run(emptyDraft('A'), 100, 0); // 150 xp -> level 3
    const rec = up.players.A.garage.find((u) => u.id === 1)!;
    expect(rec.level).toBe(3);
    expect(rec.offer).toEqual(drawOffer(battle.roundSeed, 1, 'bruno', 3, []));
    expect(battle.roundSeed).toBe(roundSeed(5, 1));
    // a purchase in the same round: the new offer is drawn against the upgraded list
    const da = ok(buyUpgrade(ctxOf(pa), emptyDraft('A'), 1, 'lead'));
    const { out: both } = run(da, 100, 0);
    const r2 = both.players.A.garage.find((u) => u.id === 1)!;
    expect(r2.offer).toEqual(drawOffer(battle.roundSeed, 1, 'bruno', 3, r2.upgrades));
  });

  it('titles and newTitle', () => {
    const { out } = run(emptyDraft('A'), 5, 1); // 2 -> 3 kills
    const l = out.summary.units.find((u) => u.unitId === 1)!;
    expect(l.title).toBe('the Brave');
    expect(l.newTitle).toBe(true);
    const { out: none } = run(emptyDraft('A'), 5, 0);
    const l0 = none.summary.units.find((u) => u.unitId === 1)!;
    expect(l0).toMatchObject({ title: null, newTitle: false });
    const veteran = player('A', [unit(1, 'bruno', { level: 2, xp: 50, kills: 4 })]);
    const da = ok(placeUnit(ctxOf(veteran), emptyDraft('A'), 1, 0, 0));
    const db = ok(placeUnit(ctxOf(pb), emptyDraft('B'), 11, 0, 24));
    const battle = buildBattleInput(5, 1, { A: veteran, B: pb }, { A: da, B: db });
    const res = resolveRound(1, { A: veteran, B: pb }, { A: da, B: db }, battle, fakeResult([
      { id: battle.simIds[battle.recordIds.indexOf(1)]!, side: 'A', alive: true, kills: 0, xp: 1 },
      { id: battle.simIds[battle.recordIds.indexOf(11)]!, side: 'B', alive: false, kills: 0, xp: 0 },
    ]));
    expect(res.summary.units.find((u) => u.unitId === 1)).toMatchObject({ title: 'the Brave', newTitle: false });
  });
});

describe('match flow and saves', () => {
  it('migrateSave leaves non-v1 and garbage alone, never throws', () => {
    expect(migrateSave(null)).toBeNull();
    expect(migrateSave(5)).toBe(5);
    expect(migrateSave({ version: 3 })).toEqual({ version: 3 });
    expect(() => migrateSave({ version: 1, players: 7, drafts: [], history: 'x' })).not.toThrow();
  });

  it('round trips v2 and migrates v1', () => {
    const s = newMatch({ seed: 3, names: { A: 'A', B: 'B' }, settings: { setupSeconds: 0 } });
    expect(deserializeMatch(serializeMatch(s))).toEqual(s);

    const withData = JSON.parse(serializeMatch(s)) as Record<string, any>;
    withData.players.A.garage = [unit(1)];
    withData.drafts.A = { side: 'A', placements: [], recruits: [unit(2)], discarded: [], purchases: [] };
    const line = { supplyBefore: 1, spent: 0, upgrades: 0, income: 0, damage: 0, supplyAfter: 1, fielded: 0, survivors: 0 };
    const uline = { unitId: 1, side: 'A', kind: 'pip', name: 'x', survived: true, kills: 0, damage: 0, xpGained: 0, levelBefore: 1, levelAfter: 1, wrecked: false, title: null, newTitle: false };
    const sum = { round: 1, winner: 'A', endReason: 'eliminated', ticks: 1, sides: { A: line, B: line }, units: [uline], mvp: 1 };
    withData.lastRound = sum;
    withData.history = [sum];
    const v2 = JSON.stringify(withData);
    expect(deserializeMatch(v2)).toEqual(withData);

    // strip the new fields and call it version 1
    const old = JSON.parse(v2) as Record<string, any>;
    old.version = 1;
    for (const r of [...old.players.A.garage, ...old.drafts.A.recruits]) {
      delete r.upgrades;
      delete r.offer;
    }
    delete old.drafts.A.purchases;
    for (const rs of [old.lastRound, ...old.history]) {
      for (const k of ['A', 'B']) delete rs.sides[k].upgrades;
      for (const u of rs.units) {
        delete u.title;
        delete u.newTitle;
      }
    }
    // Saves from before S8b (versions 1 and 2) were made on the 36 x 24 board and are refused.
    expect(deserializeMatch(JSON.stringify(old))).toBeNull();
    expect(deserializeMatch(JSON.stringify({ ...withData, version: 2 }))).toBeNull();
  });

  it('garbage still returns null', () => {
    expect(deserializeMatch('nope')).toBeNull();
    expect(deserializeMatch(JSON.stringify({ version: 1 }))).toBeNull();
    expect(deserializeMatch(JSON.stringify({ version: 7 }))).toBeNull();
  });
});
