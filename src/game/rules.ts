// Match rules: economy, garage, placement legality, building the battle input and applying its
// result. Pure functions, no DOM or Three.js, whole numbers only (docs/02-gameplay.md "Economy",
// "Match structure", "Fallen units return as Wrecked"; docs/04-progression.md "XP").
// Numbers come from src/data/economy.ts; every function takes the tuning as a last optional argument.
import { ECONOMY } from '../data/economy';
import type { EconomyTuning } from '../data/economy';
import type { HeightMap, Side, SimEvent, SimResult, Stance, UnitKind, Winner } from '../sim/types';
import type {
  BattleInput,
  DraftBudget,
  Placement,
  PlayerState,
  RoundSummary,
  SetupDraft,
  SetupError,
  SetupResult,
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
  throw new Error('not implemented');
}

/** UNITS[kind].cost + levelSurcharge * (level - 1) + xpSurcharge * floor(xp / xpSurchargeStep) + (wrecked ? repairFee : 0). */
export function deploymentCost(unit: UnitRecord, econ: EconomyTuning = ECONOMY): number {
  throw new Error('not implemented');
}

/** Base cost of a new recruit of this kind (UNITS[kind].cost). */
export function recruitCost(kind: UnitKind): number {
  throw new Error('not implemented');
}

/** capBase + capPerRound * (round - 1). */
export function deployCap(round: number, econ: EconomyTuning = ECONOMY): number {
  throw new Error('not implemented');
}

/**
 * Cheapest deployment cost the player has: the minimum of every garage unit's deploymentCost and
 * the cheapest recruit cost (a full garage can always discard to make room).
 */
export function cheapestCost(player: PlayerState, econ: EconomyTuning = ECONOMY): number {
  throw new Error('not implemented');
}

/** Loss check at the start of a setup: supply below cheapestCost. */
export function isBroke(player: PlayerState, econ: EconomyTuning = ECONOMY): boolean {
  throw new Error('not implemented');
}

// ---- Round order and seeds -------------------------------------------------------------------

/** A sets up first in odd rounds, B in even rounds. */
export function firstSideForRound(round: number): Side {
  throw new Error('not implemented');
}

export function otherSide(side: Side): Side {
  throw new Error('not implemented');
}

/** Round seed from the match seed and round with integer maths only (Math.imul, >>> 0). uint32. Different rounds give different seeds. */
export function roundSeed(matchSeed: number, round: number): number {
  throw new Error('not implemented');
}

/**
 * Name for a new recruit: deterministic from (matchSeed, unitId) using createPrng from
 * src/sim/prng.ts and UNIT_NAMES from src/data/names.ts. Prefer a name not in `used`; if every
 * name is used, return the drawn name with a number suffix (" 2", " 3", ...) that is not in `used`.
 */
export function pickName(matchSeed: number, unitId: number, used: readonly string[]): string {
  throw new Error('not implemented');
}

// ---- Drafts ----------------------------------------------------------------------------------

export function emptyDraft(side: Side): SetupDraft {
  throw new Error('not implemented');
}

/** The player's units as the draft sees them: garage minus discarded, plus recruits, ascending id. */
export function draftUnits(player: PlayerState, draft: SetupDraft): UnitRecord[] {
  throw new Error('not implemented');
}

export function findPlacement(draft: SetupDraft, unitId: number): Placement | undefined {
  throw new Error('not implemented');
}

/** Placement whose 2x2 block covers tile (tx, ty), if any. */
export function placementAtTile(draft: SetupDraft, tx: number, ty: number): Placement | undefined {
  throw new Error('not implemented');
}

export function draftBudget(ctx: SetupContext, draft: SetupDraft, econ: EconomyTuning = ECONOMY): DraftBudget {
  throw new Error('not implemented');
}

/**
 * Whole 2x2 block with origin (x, y) on the board and inside the side's half:
 * A owns rows 0 .. height/2 - 1, B owns rows height/2 .. height - 1; columns 0 .. width - 1.
 */
export function blockInHalf(map: HeightMap, side: Side, x: number, y: number): boolean {
  throw new Error('not implemented');
}

/** Two 2x2 blocks with these origins share a tile. */
export function blocksOverlap(ax: number, ay: number, bx: number, by: number): boolean {
  throw new Error('not implemented');
}

/**
 * Place an unplaced unit from draftUnits at (x, y). Stance defaults to the unit's record stance.
 * Errors, checked in this order: unknown-unit, already-placed, out-of-half, overlap (with any other
 * placement), over-deploy-limit, over-cap (spent + cost > cap), over-supply (spent + cost > supply).
 */
export function placeUnit(ctx: SetupContext, draft: SetupDraft, unitId: number, x: number, y: number, stance?: Stance): SetupResult {
  throw new Error('not implemented');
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
  throw new Error('not implemented');
}

/** Move a placed unit to a new origin. Errors: not-placed, out-of-half, overlap (ignoring itself). */
export function moveUnit(ctx: SetupContext, draft: SetupDraft, unitId: number, x: number, y: number): SetupResult {
  throw new Error('not implemented');
}

/** Take a placed unit back off the board (refund). A recruit is dropped from draft.recruits too. Error: not-placed. */
export function removePlacement(draft: SetupDraft, unitId: number): SetupResult {
  throw new Error('not implemented');
}

/** Change a placed unit's stance. Error: not-placed. */
export function setStance(draft: SetupDraft, unitId: number, stance: Stance): SetupResult {
  throw new Error('not implemented');
}

/** Discard an unplaced garage unit (not a recruit) to make room; no refund. Errors: unknown-unit, already-placed. */
export function discardUnit(player: PlayerState, draft: SetupDraft, unitId: number): SetupResult {
  throw new Error('not implemented');
}

/**
 * Rebuild the player's last placements in a fresh draft: each Placement in player.lastPlacements
 * whose unit is still in the garage is placed in order with placeUnit (with its old stance);
 * ones that fail any check are skipped. Starts from `draft` (normally emptyDraft).
 */
export function repeatLastPlacements(ctx: SetupContext, draft: SetupDraft, econ: EconomyTuning = ECONOMY): SetupDraft {
  throw new Error('not implemented');
}

/** Manual Ready needs at least one placement ('no-units'). Timer auto-Ready skips this check. */
export function canReady(draft: SetupDraft): SetupError | null {
  throw new Error('not implemented');
}

// ---- Battle ----------------------------------------------------------------------------------

/**
 * Build the sim input from both committed drafts.
 * Sim ids: each side's placements sorted by unitId, then interleaved one by one starting with A in
 * odd rounds and B in even rounds (leftovers appended in order); sim ids are 1, 2, 3, ... in that
 * order. UnitSetup: { id: simId, side, kind, x, y, stance, effects: wrecked ? [{ id: 'wrecked', stacks: 1 }] : [] }.
 * Units come from draftUnits(players[side], drafts[side]). roundSeed = roundSeed(matchSeed, round).
 */
export function buildBattleInput(
  matchSeed: number,
  round: number,
  players: Readonly<Record<Side, PlayerState>>,
  drafts: Readonly<Record<Side, SetupDraft>>,
): BattleInput {
  throw new Error('not implemented');
}

/** Total damage dealt per source sim id (sum of `damage` events' amount). */
export function damageBySource(events: readonly SimEvent[]): Map<number, number> {
  throw new Error('not implemented');
}

/** MVP: most kills, then most damage, then survived, then lowest unitId. null for an empty list. */
export function pickMvp(lines: readonly UnitRoundLine[]): number | null {
  throw new Error('not implemented');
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
 *  - supply = max(0, supply - spent + income - damage); roundsWon + 1 for the winner;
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
  throw new Error('not implemented');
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
  throw new Error('not implemented');
}
