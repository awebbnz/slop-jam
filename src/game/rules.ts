// Match rules: economy, garage, placement legality, building the battle input and applying its
// result. Pure functions, no DOM or Three.js, whole numbers only (docs/02-gameplay.md "Economy",
// "Match structure", "Fallen units return as Wrecked"; docs/04-progression.md "XP").
// Numbers come from src/data/economy.ts; every function takes the tuning as a last optional argument.
import { ECONOMY } from '../data/economy';
import type { EconomyTuning } from '../data/economy';
import { UNIT_NAMES } from '../data/names';
import { UNITS } from '../data/units';
import { createPrng } from '../sim/prng';
import { drawOffer, unitTitle } from './progression';
import { addUpgrade, buyBlock, canonicalUpgrades, nextPrice, upgradeById } from './upgrades';
import type { HeightMap, Side, SimEvent, SimResult, Stance, UnitKind, UnitSetup, Winner } from '../sim/types';
import type {
  BattleInput,
  DraftBudget,
  Placement,
  PlayerState,
  RoundSummary,
  SetupDraft,
  SetupError,
  SetupResult,
  SideRoundLine,
  UnitRecord,
  UnitRoundLine,
} from './types';

/** What a setup action needs to know besides the draft. */
export interface SetupContext {
  readonly map: HeightMap;
  /** 1-based round number. */
  readonly round: number;
  /** The player whose draft it is (draft.side === player.side). */
  readonly player: PlayerState;
}

// ---- Economy ---------------------------------------------------------------------------------

/** Highest level whose levelXp threshold xp reaches (1-based). */
export function levelForXp(xp: number, econ: EconomyTuning = ECONOMY): number {
  let level = 1;
  for (let i = 0; i < econ.levelXp.length; i++) {
    if (xp >= econ.levelXp[i]!) level = i + 1;
  }
  return level;
}

/** UNITS[kind].cost + levelSurcharge * (level - 1) + xpSurcharge * floor(xp / xpSurchargeStep) + (wrecked ? repairFee : 0). */
export function deploymentCost(unit: UnitRecord, econ: EconomyTuning = ECONOMY): number {
  return (
    UNITS[unit.kind].cost +
    econ.levelSurcharge * (unit.level - 1) +
    econ.xpSurcharge * Math.floor(unit.xp / econ.xpSurchargeStep) +
    (unit.wrecked ? econ.repairFee : 0)
  );
}

/** Base cost of a new recruit of this kind (UNITS[kind].cost). */
export function recruitCost(kind: UnitKind): number {
  return UNITS[kind].cost;
}

/** capBase + capPerRound * (round - 1). */
export function deployCap(round: number, econ: EconomyTuning = ECONOMY): number {
  return econ.capBase + econ.capPerRound * (round - 1);
}

/**
 * Cheapest deployment cost the player has: the minimum of every garage unit's deploymentCost and
 * the cheapest recruit cost (a full garage can always discard to make room).
 */
export function cheapestCost(player: PlayerState, econ: EconomyTuning = ECONOMY): number {
  let min = Infinity;
  for (const kind of Object.keys(UNITS) as UnitKind[]) {
    min = Math.min(min, UNITS[kind].cost);
  }
  for (const u of player.garage) min = Math.min(min, deploymentCost(u, econ));
  return min;
}

/** Loss check at the start of a setup: supply below cheapestCost. */
export function isBroke(player: PlayerState, econ: EconomyTuning = ECONOMY): boolean {
  return player.supply < cheapestCost(player, econ);
}

// ---- Round order and seeds -------------------------------------------------------------------

/** A sets up first in odd rounds, B in even rounds. */
export function firstSideForRound(round: number): Side {
  return round % 2 === 1 ? 'A' : 'B';
}

export function otherSide(side: Side): Side {
  return side === 'A' ? 'B' : 'A';
}

/** Round seed from the match seed and round with integer maths only (Math.imul, >>> 0). uint32. Different rounds give different seeds. */
export function roundSeed(matchSeed: number, round: number): number {
  // Offset by a multiple of an odd constant (distinct per round mod 2^32), then a bijective finaliser.
  let h = (matchSeed + Math.imul(round, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

/**
 * Name for a new recruit: deterministic from (matchSeed, unitId) using createPrng from
 * src/sim/prng.ts and UNIT_NAMES from src/data/names.ts. Prefer a name not in `used`; if every
 * name is used, return the drawn name with a number suffix (" 2", " 3", ...) that is not in `used`.
 */
export function pickName(matchSeed: number, unitId: number, used: readonly string[]): string {
  const prng = createPrng((matchSeed ^ Math.imul(unitId, 0x9e3779b1)) >>> 0);
  const n = UNIT_NAMES.length;
  const start = prng.int(n);
  for (let i = 0; i < n; i++) {
    const name = UNIT_NAMES[(start + i) % n]!;
    if (!used.includes(name)) return name;
  }
  const base = UNIT_NAMES[start]!;
  let k = 2;
  while (used.includes(`${base} ${k}`)) k++;
  return `${base} ${k}`;
}

// ---- Drafts ----------------------------------------------------------------------------------

export function emptyDraft(side: Side): SetupDraft {
  return { side, placements: [], recruits: [], discarded: [], purchases: [] };
}

/**
 * The player's units as the draft sees them: garage minus discarded, plus recruits, ascending id.
 * A unit with a purchase in the draft comes back with the upgrade added and its offer cleared.
 */
export function draftUnits(player: PlayerState, draft: SetupDraft): UnitRecord[] {
  const units = player.garage
    .filter((u) => !draft.discarded.includes(u.id))
    .concat(draft.recruits)
    .map((rec) => {
      const p = draft.purchases.find((q) => q.unitId === rec.id);
      return p ? { ...rec, upgrades: addUpgrade(rec.upgrades, p.upgradeId), offer: null } : rec;
    });
  return units.sort((a, b) => a.id - b.id);
}

/** Price of buying upgrade `upgradeId` for garage unit `unitId` now (next rank), or null if unknown unit / upgrade or max rank. */
export function purchasePrice(player: PlayerState, unitId: number, upgradeId: string): number | null {
  const rec = player.garage.find((u) => u.id === unitId);
  const def = upgradeById(upgradeId);
  if (!rec || !def) return null;
  return nextPrice(def, rec.upgrades);
}

/** Sum of the prices of the draft's purchases (each priced against the garage record before the purchase). */
export function upgradeSpent(player: PlayerState, draft: SetupDraft): number {
  let sum = 0;
  for (const p of draft.purchases) {
    const price = purchasePrice(player, p.unitId, p.upgradeId);
    if (price !== null) sum += price;
  }
  return sum;
}

export function findPlacement(draft: SetupDraft, unitId: number): Placement | undefined {
  return draft.placements.find((p) => p.unitId === unitId);
}

/** Placement whose 2x2 block covers tile (tx, ty), if any. */
export function placementAtTile(draft: SetupDraft, tx: number, ty: number): Placement | undefined {
  return draft.placements.find((p) => tx >= p.x && tx < p.x + 2 && ty >= p.y && ty < p.y + 2);
}

function spentOf(player: PlayerState, draft: SetupDraft, econ: EconomyTuning): number {
  const units = draftUnits(player, draft);
  let spent = 0;
  for (const p of draft.placements) {
    const u = units.find((r) => r.id === p.unitId);
    if (u) spent += deploymentCost(u, econ);
  }
  return spent;
}

export function draftBudget(ctx: SetupContext, draft: SetupDraft, econ: EconomyTuning = ECONOMY): DraftBudget {
  const spent = spentOf(ctx.player, draft, econ);
  const cap = deployCap(ctx.round, econ);
  const upgrades = upgradeSpent(ctx.player, draft);
  return {
    spent,
    cap,
    left: Math.min(cap, ctx.player.supply - upgrades) - spent,
    upgradeSpent: upgrades,
    supplyLeft: ctx.player.supply - spent - upgrades,
    deployed: draft.placements.length,
    deployLimit: econ.deployLimit,
    garageCount: draftUnits(ctx.player, draft).length,
    garageSize: econ.garageSize,
  };
}

/**
 * Whole 2x2 block with origin (x, y) on the board and inside the side's half:
 * A owns rows 0 .. height/2 - 1, B owns rows height/2 .. height - 1; columns 0 .. width - 1.
 */
export function blockInHalf(map: HeightMap, side: Side, x: number, y: number): boolean {
  if (x < 0 || x > map.width - 2) return false;
  const half = map.height / 2;
  if (side === 'A') return y >= 0 && y + 1 <= half - 1;
  return y >= half && y + 1 <= map.height - 1;
}

/** Two 2x2 blocks with these origins share a tile. */
export function blocksOverlap(ax: number, ay: number, bx: number, by: number): boolean {
  return Math.abs(ax - bx) < 2 && Math.abs(ay - by) < 2;
}

function fail(error: SetupError): SetupResult {
  return { ok: false, error };
}

function placeImpl(
  ctx: SetupContext,
  draft: SetupDraft,
  unitId: number,
  x: number,
  y: number,
  stance: Stance | undefined,
  econ: EconomyTuning,
): SetupResult {
  const units = draftUnits(ctx.player, draft);
  const unit = units.find((u) => u.id === unitId);
  if (!unit) return fail('unknown-unit');
  if (findPlacement(draft, unitId)) return fail('already-placed');
  if (!blockInHalf(ctx.map, draft.side, x, y)) return fail('out-of-half');
  if (draft.placements.some((p) => blocksOverlap(p.x, p.y, x, y))) return fail('overlap');
  if (draft.placements.length >= econ.deployLimit) return fail('over-deploy-limit');
  const spent = spentOf(ctx.player, draft, econ);
  const cost = deploymentCost(unit, econ);
  if (spent + cost > deployCap(ctx.round, econ)) return fail('over-cap');
  if (spent + cost > ctx.player.supply - upgradeSpent(ctx.player, draft)) return fail('over-supply');
  const placement: Placement = { unitId, x, y, stance: stance ?? unit.stance };
  return { ok: true, draft: { ...draft, placements: [...draft.placements, placement] } };
}

/**
 * Place an unplaced unit from draftUnits at (x, y). Stance defaults to the unit's record stance.
 * Errors, checked in this order: unknown-unit, already-placed, out-of-half, overlap (with any other
 * placement), over-deploy-limit, over-cap (spent + cost > cap), over-supply (spent + cost > supply).
 */
export function placeUnit(ctx: SetupContext, draft: SetupDraft, unitId: number, x: number, y: number, stance?: Stance): SetupResult {
  return placeImpl(ctx, draft, unitId, x, y, stance, ECONOMY);
}

/**
 * Recruit a new level-1 unit of `kind` from the tray and place it at (x, y) in one step. The new
 * record is { id: unitId, kind, name, level: 1, xp: 0, wrecked: false, stance: 'balanced', kills: 0, battles: 0 }.
 * Errors: garage-full (draftUnits count >= garageSize) first, then as placeUnit.
 */
export function recruitAndPlace(
  ctx: SetupContext,
  draft: SetupDraft,
  kind: UnitKind,
  unitId: number,
  name: string,
  x: number,
  y: number,
  econ: EconomyTuning = ECONOMY,
): SetupResult {
  if (draftUnits(ctx.player, draft).length >= econ.garageSize) return fail('garage-full');
  const record: UnitRecord = {
    id: unitId,
    kind,
    name,
    level: 1,
    xp: 0,
    wrecked: false,
    stance: 'balanced',
    kills: 0,
    battles: 0,
    upgrades: [],
    offer: null,
  };
  const withRecruit: SetupDraft = { ...draft, recruits: [...draft.recruits, record] };
  return placeImpl(ctx, withRecruit, unitId, x, y, undefined, econ);
}

/** Move a placed unit to a new origin. Errors: not-placed, out-of-half, overlap (ignoring itself). */
export function moveUnit(ctx: SetupContext, draft: SetupDraft, unitId: number, x: number, y: number): SetupResult {
  const existing = findPlacement(draft, unitId);
  if (!existing) return fail('not-placed');
  if (!blockInHalf(ctx.map, draft.side, x, y)) return fail('out-of-half');
  if (draft.placements.some((p) => p.unitId !== unitId && blocksOverlap(p.x, p.y, x, y))) return fail('overlap');
  const placements = draft.placements.map((p) => (p.unitId === unitId ? { ...p, x, y } : p));
  return { ok: true, draft: { ...draft, placements } };
}

/** Take a placed unit back off the board (refund). A recruit is dropped from draft.recruits too. Error: not-placed. */
export function removePlacement(draft: SetupDraft, unitId: number): SetupResult {
  if (!findPlacement(draft, unitId)) return fail('not-placed');
  return {
    ok: true,
    draft: {
      ...draft,
      placements: draft.placements.filter((p) => p.unitId !== unitId),
      recruits: draft.recruits.filter((r) => r.id !== unitId),
    },
  };
}

/** Change a placed unit's stance. Error: not-placed. */
export function setStance(draft: SetupDraft, unitId: number, stance: Stance): SetupResult {
  if (!findPlacement(draft, unitId)) return fail('not-placed');
  return {
    ok: true,
    draft: { ...draft, placements: draft.placements.map((p) => (p.unitId === unitId ? { ...p, stance } : p)) },
  };
}

/** Discard an unplaced garage unit (not a recruit) to make room; no refund. Errors: unknown-unit, already-placed. */
export function discardUnit(player: PlayerState, draft: SetupDraft, unitId: number): SetupResult {
  const inGarage = player.garage.some((u) => u.id === unitId) && !draft.discarded.includes(unitId);
  if (!inGarage) return fail('unknown-unit');
  if (findPlacement(draft, unitId)) return fail('already-placed');
  return {
    ok: true,
    draft: {
      ...draft,
      discarded: [...draft.discarded, unitId],
      purchases: draft.purchases.filter((p) => p.unitId !== unitId),
    },
  };
}

/**
 * Buy upgrade `upgradeId` for garage unit `unitId` (paid when the battle starts; not counted against
 * the deployment cap). Errors, in order: unknown-unit (not in the garage or discarded), already-bought,
 * no-offer, not-offered, upgrade-blocked (buyBlock), over-supply (deployment + upgrades + price > supply).
 */
export function buyUpgrade(ctx: SetupContext, draft: SetupDraft, unitId: number, upgradeId: string, econ: EconomyTuning = ECONOMY): SetupResult {
  const rec = ctx.player.garage.find((u) => u.id === unitId);
  if (!rec || draft.discarded.includes(unitId)) return fail('unknown-unit');
  if (draft.purchases.some((p) => p.unitId === unitId)) return fail('already-bought');
  if (rec.offer === null) return fail('no-offer');
  if (!rec.offer.ids.includes(upgradeId)) return fail('not-offered');
  if (buyBlock(rec.kind, rec.level, rec.upgrades, upgradeId) !== null) return fail('upgrade-blocked');
  const price = purchasePrice(ctx.player, unitId, upgradeId);
  if (price === null) return fail('upgrade-blocked');
  if (spentOf(ctx.player, draft, econ) + upgradeSpent(ctx.player, draft) + price > ctx.player.supply) return fail('over-supply');
  return { ok: true, draft: { ...draft, purchases: [...draft.purchases, { unitId, upgradeId }] } };
}

/** Undo a purchase of this setup. Error: not-bought. */
export function cancelPurchase(draft: SetupDraft, unitId: number): SetupResult {
  if (!draft.purchases.some((p) => p.unitId === unitId)) return fail('not-bought');
  return { ok: true, draft: { ...draft, purchases: draft.purchases.filter((p) => p.unitId !== unitId) } };
}

/**
 * Rebuild the player's last placements in a fresh draft: each Placement in player.lastPlacements
 * whose unit is still in the garage is placed in order with placeUnit (with its old stance);
 * ones that fail any check are skipped. Starts from `draft` (normally emptyDraft).
 */
export function repeatLastPlacements(ctx: SetupContext, draft: SetupDraft, econ: EconomyTuning = ECONOMY): SetupDraft {
  let current = draft;
  for (const p of ctx.player.lastPlacements) {
    if (!ctx.player.garage.some((u) => u.id === p.unitId)) continue;
    const res = placeImpl(ctx, current, p.unitId, p.x, p.y, p.stance, econ);
    if (res.ok) current = res.draft;
  }
  return current;
}

/** Manual Ready needs at least one placement ('no-units'). Timer auto-Ready skips this check. */
export function canReady(draft: SetupDraft): SetupError | null {
  return draft.placements.length === 0 ? 'no-units' : null;
}

// ---- Battle ----------------------------------------------------------------------------------

/**
 * Build the sim input from both committed drafts.
 * Sim ids: each side's placements sorted by unitId, then interleaved one by one starting with A in
 * odd rounds and B in even rounds (leftovers appended in order); sim ids are 1, 2, 3, ... in that
 * order. UnitSetup: { id: simId, side, kind, x, y, stance, effects: 'wrecked' first (if wrecked), then the unit's
 * upgrades in canonical order (including this setup's purchase) }.
 * Units come from draftUnits(players[side], drafts[side]). roundSeed = roundSeed(matchSeed, round).
 */
export function buildBattleInput(
  matchSeed: number,
  round: number,
  players: Readonly<Record<Side, PlayerState>>,
  drafts: Readonly<Record<Side, SetupDraft>>,
): BattleInput {
  const sorted = (side: Side) =>
    [...drafts[side].placements].sort((a, b) => a.unitId - b.unitId).map((p) => ({ side, p }));
  const lists: Record<Side, { side: Side; p: Placement }[]> = { A: sorted('A'), B: sorted('B') };
  const first = firstSideForRound(round);
  const second = otherSide(first);
  const order: { side: Side; p: Placement }[] = [];
  const n = Math.max(lists.A.length, lists.B.length);
  for (let i = 0; i < n; i++) {
    const a = lists[first][i];
    const b = lists[second][i];
    if (a) order.push(a);
    if (b) order.push(b);
  }
  const recordsBySide: Record<Side, UnitRecord[]> = {
    A: draftUnits(players.A, drafts.A),
    B: draftUnits(players.B, drafts.B),
  };
  const units: UnitSetup[] = [];
  const simIds: number[] = [];
  const recordIds: number[] = [];
  order.forEach(({ side, p }, i) => {
    const rec = recordsBySide[side].find((r) => r.id === p.unitId);
    const simId = i + 1;
    units.push({
      id: simId,
      side,
      kind: rec ? rec.kind : 'zippy',
      x: p.x,
      y: p.y,
      stance: p.stance,
      effects: rec ? [...(rec.wrecked ? [{ id: 'wrecked', stacks: 1 }] : []), ...canonicalUpgrades(rec.upgrades)] : [],
    });
    simIds.push(simId);
    recordIds.push(p.unitId);
  });
  return { roundSeed: roundSeed(matchSeed, round), units, simIds, recordIds };
}

/** Total damage dealt per source sim id (sum of `damage` events' amount). */
export function damageBySource(events: readonly SimEvent[]): Map<number, number> {
  const map = new Map<number, number>();
  for (const e of events) {
    if (e.type === 'damage') map.set(e.sourceId, (map.get(e.sourceId) ?? 0) + e.amount);
  }
  return map;
}

/** MVP: most kills, then most damage, then survived, then lowest unitId. null for an empty list. */
export function pickMvp(lines: readonly UnitRoundLine[]): number | null {
  let best: UnitRoundLine | null = null;
  for (const l of lines) {
    if (best === null) {
      best = l;
      continue;
    }
    let better: boolean;
    if (l.kills !== best.kills) better = l.kills > best.kills;
    else if (l.damage !== best.damage) better = l.damage > best.damage;
    else if (l.survived !== best.survived) better = l.survived;
    else better = l.unitId < best.unitId;
    if (better) best = l;
  }
  return best ? best.unitId : null;
}

/**
 * Apply a finished battle. For each side:
 *  - garage = draftUnits (recruits join, discarded leave), sorted by id;
 *  - spent = sum of deploymentCost of every placed unit (cost as it was before the battle);
 *  - each fielded unit: battles + 1, kills + outcome.kills, stance = its placement stance;
 *    survivor: xp + outcome.xp, wrecked = false; dead: xp + floor(outcome.xp / 2), wrecked = true;
 *    level = levelForXp(xp) (never lower than before);
 *  - income: incomeWinner / incomeLoser, or incomeDraw for both on a draw;
 *  - damage (loser only): floor(battleDamageBp * sum of UNITS[kind].cost of the winner's surviving units / 10000);
 *  - purchases: the draft's upgrades are applied (offer cleared) and charged (upgradeSpent);
 *    a fielded unit whose level rises gets a new offer drawOffer(roundSeed, id, kind, level, upgrades);
 *    title = unitTitle(career kills), newTitle when it changed this round;
 *  - supply = max(0, supply - spent - upgrades + income - damage); roundsWon + 1 for the winner;
 *  - lastPlacements = the draft's placements.
 * Outcomes are matched to records through battle.simIds / battle.recordIds.
 */
export function resolveRound(
  round: number,
  players: Readonly<Record<Side, PlayerState>>,
  drafts: Readonly<Record<Side, SetupDraft>>,
  battle: BattleInput,
  result: SimResult,
  econ: EconomyTuning = ECONOMY,
): { players: Record<Side, PlayerState>; summary: RoundSummary } {
  const winner = result.winner;
  const damageBySim = damageBySource(result.events);

  // record id -> sim id
  const simIdOf = new Map<number, number>();
  battle.recordIds.forEach((rid, i) => simIdOf.set(rid, battle.simIds[i]!));
  const outcomeOf = (simId: number | undefined) =>
    simId === undefined ? undefined : result.outcomes.find((o) => o.id === simId);

  const lines: UnitRoundLine[] = [];
  const newPlayers = {} as Record<Side, PlayerState>;
  const sideInfo: Record<Side, { before: number; spent: number; upgrades: number; fielded: number; survivors: number; survivorBase: number }> = {
    A: { before: 0, spent: 0, upgrades: 0, fielded: 0, survivors: 0, survivorBase: 0 },
    B: { before: 0, spent: 0, upgrades: 0, fielded: 0, survivors: 0, survivorBase: 0 },
  };
  const updatedGarage: Record<Side, UnitRecord[]> = { A: [], B: [] };

  for (const side of ['A', 'B'] as const) {
    const player = players[side];
    const draft = drafts[side];
    const info = sideInfo[side];
    info.before = player.supply;
    info.upgrades = upgradeSpent(player, draft);
    for (const rec of draftUnits(player, draft)) {
      const placement = findPlacement(draft, rec.id);
      if (!placement) {
        updatedGarage[side].push(rec);
        continue;
      }
      const simId = simIdOf.get(rec.id);
      const outcome = outcomeOf(simId);
      const alive = outcome ? outcome.alive : false;
      const kills = outcome ? outcome.kills : 0;
      const outXp = outcome ? outcome.xp : 0;
      const xpGained = alive ? outXp : Math.floor(outXp / 2);
      const xp = rec.xp + xpGained;
      const level = Math.max(rec.level, levelForXp(xp, econ));
      info.spent += deploymentCost(rec, econ);
      info.fielded += 1;
      if (alive) {
        info.survivors += 1;
        info.survivorBase += UNITS[rec.kind].cost;
      }
      const offer = level > rec.level ? drawOffer(battle.roundSeed, rec.id, rec.kind, level, rec.upgrades, econ) : rec.offer;
      const title = unitTitle(rec.kills + kills);
      updatedGarage[side].push({
        ...rec,
        offer,
        xp,
        level,
        wrecked: !alive,
        stance: placement.stance,
        kills: rec.kills + kills,
        battles: rec.battles + 1,
      });
      lines.push({
        unitId: rec.id,
        side,
        kind: rec.kind,
        name: rec.name,
        survived: alive,
        kills,
        damage: simId === undefined ? 0 : (damageBySim.get(simId) ?? 0),
        xpGained,
        levelBefore: rec.level,
        levelAfter: level,
        wrecked: !alive,
        title,
        newTitle: title !== null && title !== unitTitle(rec.kills),
      });
    }
  }

  const summarySides = {} as Record<Side, SideRoundLine>;
  for (const side of ['A', 'B'] as const) {
    const player = players[side];
    const info = sideInfo[side];
    let income: number;
    let damage = 0;
    if (winner === 'draw') {
      income = econ.incomeDraw;
    } else if (winner === side) {
      income = econ.incomeWinner;
    } else {
      income = econ.incomeLoser;
      damage = Math.floor((econ.battleDamageBp * sideInfo[otherSide(side)].survivorBase) / 10000);
    }
    const supplyAfter = Math.max(0, info.before - info.spent - info.upgrades + income - damage);
    summarySides[side] = {
      supplyBefore: info.before,
      spent: info.spent,
      upgrades: info.upgrades,
      income,
      damage,
      supplyAfter,
      fielded: info.fielded,
      survivors: info.survivors,
    };
    newPlayers[side] = {
      ...player,
      supply: supplyAfter,
      garage: updatedGarage[side].sort((a, b) => a.id - b.id),
      roundsWon: player.roundsWon + (winner === side ? 1 : 0),
      lastPlacements: [...drafts[side].placements],
    };
  }

  lines.sort((a, b) => a.unitId - b.unitId);
  const summary: RoundSummary = {
    round,
    winner,
    endReason: result.endReason,
    ticks: result.ticks,
    sides: summarySides,
    units: lines,
    mvp: pickMvp(lines),
  };
  return { players: newPlayers, summary };
}

/**
 * After a round is resolved: if a player isBroke they lose (both broke: draw), reason 'supply'.
 * Otherwise, if round >= maxRounds: more supply wins, equal is a draw, reason 'maxRounds'.
 * Otherwise null (the match goes on).
 */
export function matchEndCheck(
  players: Readonly<Record<Side, PlayerState>>,
  round: number,
  econ: EconomyTuning = ECONOMY,
): { winner: Winner; reason: 'supply' | 'maxRounds' } | null {
  const brokeA = isBroke(players.A, econ);
  const brokeB = isBroke(players.B, econ);
  if (brokeA && brokeB) return { winner: 'draw', reason: 'supply' };
  if (brokeA) return { winner: 'B', reason: 'supply' };
  if (brokeB) return { winner: 'A', reason: 'supply' };
  if (round >= econ.maxRounds) {
    const a = players.A.supply;
    const b = players.B.supply;
    return { winner: a > b ? 'A' : b > a ? 'B' : 'draw', reason: 'maxRounds' };
  }
  return null;
}
