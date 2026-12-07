// Match state for the hot-seat match loop (docs/03-game-flow.md, docs/02-gameplay.md "Economy").
// Pure data: no DOM, no Three.js. Everything here is JSON-serialisable (saved to localStorage) and
// whole numbers only, so a saved match rebuilds the same battles.
import type { EndReason, Side, Stance, UnitKind, UnitSetup, Winner } from '../sim/types';

export const SAVE_VERSION = 1;

/** One unit a player owns (in the garage, fielded or not). Persists between rounds. */
export interface UnitRecord {
  /** Unique within the match across both players, positive, allocated from MatchState.nextUnitId. */
  readonly id: number;
  readonly kind: UnitKind;
  readonly name: string;
  /** 1..levelXp.length, derived from xp by levelForXp() at the end of each round. */
  readonly level: number;
  /** Total banked XP over the match. */
  readonly xp: number;
  /** Died in its last battle (returns Wrecked); cleared when it survives a battle. */
  readonly wrecked: boolean;
  /** Stance it was last given; the default for its next placement. */
  readonly stance: Stance;
  /** Career kills and battles fought (stats for results and match end). */
  readonly kills: number;
  readonly battles: number;
}

/** One unit placed on the board during setup. (x, y) is the 2x2 block origin. */
export interface Placement {
  readonly unitId: number;
  readonly x: number;
  readonly y: number;
  readonly stance: Stance;
}

/**
 * A player's setup in progress (or committed once Ready). Changes are only applied to the
 * player's garage and supply when the battle starts, so undo is just editing the draft.
 */
export interface SetupDraft {
  readonly side: Side;
  /** In the order they were placed. */
  readonly placements: readonly Placement[];
  /** Units recruited from the tray this setup (not yet in the garage). Removed again if unplaced. */
  readonly recruits: readonly UnitRecord[];
  /** Garage unit ids discarded this setup (to make room; no refund). */
  readonly discarded: readonly number[];
}

export interface PlayerState {
  readonly side: Side;
  readonly name: string;
  readonly supply: number;
  /** At most ECONOMY.garageSize units. Sorted by id. */
  readonly garage: readonly UnitRecord[];
  readonly roundsWon: number;
  /** Placements of the last battle (for "repeat last setup"). */
  readonly lastPlacements: readonly Placement[];
}

export interface MatchSettings {
  /** Setup timer in seconds; 0 = off. */
  readonly setupSeconds: number;
}

/** What the replay needs to rebuild the battle: simulate({ map: generateTerrain(seed), roundSeed, units }). */
export interface BattleInput {
  readonly roundSeed: number;
  readonly units: readonly UnitSetup[];
  /** simIds[i] is the sim id used for unit record recordIds[i] (sim ids are 1..n). */
  readonly simIds: readonly number[];
  readonly recordIds: readonly number[];
}

/** One fielded unit's result line for the results screen. */
export interface UnitRoundLine {
  readonly unitId: number;
  readonly side: Side;
  readonly kind: UnitKind;
  readonly name: string;
  readonly survived: boolean;
  readonly kills: number;
  /** Damage dealt this battle (sum of its damage events). */
  readonly damage: number;
  /** XP added to the record (halved, rounded down, if it died). */
  readonly xpGained: number;
  readonly levelBefore: number;
  readonly levelAfter: number;
  /** Wrecked for the next round. */
  readonly wrecked: boolean;
}

export interface SideRoundLine {
  readonly supplyBefore: number;
  /** Deployment spend this round (costs of every placement). */
  readonly spent: number;
  readonly income: number;
  /** Battle damage taken (loser only). */
  readonly damage: number;
  /** max(0, supplyBefore - spent + income - damage). */
  readonly supplyAfter: number;
  readonly fielded: number;
  readonly survivors: number;
}

export interface RoundSummary {
  readonly round: number;
  readonly winner: Winner;
  readonly endReason: EndReason;
  readonly ticks: number;
  readonly sides: Readonly<Record<Side, SideRoundLine>>;
  /** Every fielded unit, both sides, ascending unitId. */
  readonly units: readonly UnitRoundLine[];
  /** unitId of the MVP: most kills, then most damage, then survived, then lowest unitId. null if nobody fielded. */
  readonly mvp: number | null;
}

/**
 * Phases (docs/06-tech-architecture.md). The Title screen is outside the match (no MatchState yet).
 * A hand-over cover precedes every setup so the next player takes the laptop before anything of
 * theirs is shown.
 *   newMatch -> handover(first) -> setup(first) -> handover(second) -> setup(second) -> battleReady
 *   -> battle -> results -> (handover(next first) | matchEnd)
 * results -> battle is "watch again". The Upgrade phase is S7; S5 goes from results to the next round.
 */
export type Phase = 'handover' | 'setup' | 'battleReady' | 'battle' | 'results' | 'matchEnd';

export interface MatchState {
  readonly version: number;
  /** Match seed (uint32): terrain and round seeds come from it. */
  readonly seed: number;
  readonly settings: MatchSettings;
  /** 1-based. */
  readonly round: number;
  readonly phase: Phase;
  readonly players: Readonly<Record<Side, PlayerState>>;
  /** Who sets up first this round: A in odd rounds, B in even rounds. */
  readonly firstSide: Side;
  /** Side of the current handover or setup; null in other phases. */
  readonly activeSide: Side | null;
  /** Drafts this round: the active one in progress, the other's committed once Ready; null if not started. */
  readonly drafts: Readonly<Record<Side, SetupDraft | null>>;
  readonly nextUnitId: number;
  /** Set when both are ready (battleReady, battle, results); cleared when the next round starts. */
  readonly battle: BattleInput | null;
  readonly lastRound: RoundSummary | null;
  /** Every finished round, oldest first. */
  readonly history: readonly RoundSummary[];
  /** Set in matchEnd. */
  readonly matchWinner: Winner | null;
  readonly matchEndReason: 'supply' | 'maxRounds' | null;
}

/** Why a setup action was refused. */
export type SetupError =
  | 'wrong-phase'
  | 'unknown-unit'
  | 'already-placed'
  | 'not-placed'
  | 'out-of-half'
  | 'overlap'
  | 'over-cap'
  | 'over-supply'
  | 'over-deploy-limit'
  | 'garage-full'
  | 'no-units';

export type SetupResult = { ok: true; draft: SetupDraft } | { ok: false; error: SetupError };

/** Spend summary for the setup HUD. */
export interface DraftBudget {
  /** Sum of deployment costs of the placed units. */
  readonly spent: number;
  /** Per-round cap for this round. */
  readonly cap: number;
  /** min(cap, supply) - spent: what can still be spent this setup. */
  readonly left: number;
  readonly deployed: number;
  readonly deployLimit: number;
  /** Garage units + recruits - discarded. */
  readonly garageCount: number;
  readonly garageSize: number;
}
