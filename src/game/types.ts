// Match state for the hot-seat match loop (docs/03-game-flow.md, docs/02-gameplay.md "Economy").
// Pure data: no DOM, no Three.js. Everything here is JSON-serialisable (saved to localStorage) and
// whole numbers only, so a saved match rebuilds the same battles.
import type { EffectRef, EndReason, Side, Stance, UnitKind, UnitSetup, Winner } from '../sim/types';

/**
 * Save format version. 2 (S7) adds UnitRecord.upgrades / offer, SetupDraft.purchases,
 * SideRoundLine.upgrades and UnitRoundLine.title / newTitle; deserializeMatch migrates a
 * version 1 save by filling in the defaults ([], null, 0, null, false).
 * 3 (S8b): the board grew to 72 x 48, so the same seed builds a different board and saved
 * positions no longer fit; older saves are refused (deserializeMatch returns null) and the app
 * starts at the title screen.
 */
export const SAVE_VERSION = 3;

/**
 * A level-up offer (docs/04-progression.md): up to 3 upgrade ids drawn for the unit when it
 * reached `level`. The player may buy one of them in a later setup; the offer stays until it is
 * used or the next level-up replaces it.
 */
export interface UpgradeOffer {
  /** The level that unlocked it. */
  readonly level: number;
  /** Upgrade ids (src/data/upgrades.ts), distinct, in draw order. 1..offerSize entries. */
  readonly ids: readonly string[];
}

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
  /** Upgrades owned, canonical order (src/game/upgrades.ts canonicalUpgrades), stacks = rank. Never 'wrecked'. */
  readonly upgrades: readonly EffectRef[];
  /** Unbought level-up offer, or null. */
  readonly offer: UpgradeOffer | null;
}

/** An upgrade bought during a setup (paid when the battle starts, like deployment). */
export interface Purchase {
  readonly unitId: number;
  readonly upgradeId: string;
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
  /**
   * Upgrades bought this setup, at most one per unit (it uses up the unit's offer). Garage units
   * only (not recruits, not discarded). Applied to the records by draftUnits.
   */
  readonly purchases: readonly Purchase[];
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
  /** Title after this round (unitTitle of the career kills), or null. */
  readonly title: string | null;
  /** The title was earned or improved this round. */
  readonly newTitle: boolean;
}

export interface SideRoundLine {
  readonly supplyBefore: number;
  /** Deployment spend this round (costs of every placement). */
  readonly spent: number;
  /** Upgrade spend this round (prices of the draft's purchases). */
  readonly upgrades: number;
  readonly income: number;
  /** Battle damage taken (loser only). */
  readonly damage: number;
  /** max(0, supplyBefore - spent - upgrades + income - damage). */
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
 * results -> battle is "watch again". There is no separate Upgrade phase: level-up offers are
 * bought inside each player's own setup (S7).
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
  | 'no-units'
  // Upgrade purchases (S7):
  | 'no-offer'
  | 'not-offered'
  | 'already-bought'
  | 'upgrade-blocked'
  | 'not-bought';

export type SetupResult = { ok: true; draft: SetupDraft } | { ok: false; error: SetupError };

/** Spend summary for the setup HUD. */
export interface DraftBudget {
  /** Sum of deployment costs of the placed units. */
  readonly spent: number;
  /** Per-round cap for this round. */
  readonly cap: number;
  /** min(cap, supply - upgradeSpent) - spent: what can still be spent on deployment this setup. */
  readonly left: number;
  /** Prices of the draft's purchases (not counted against the cap). */
  readonly upgradeSpent: number;
  /** supply - spent - upgradeSpent: supply left for anything (deployment within the cap, upgrades). */
  readonly supplyLeft: number;
  readonly deployed: number;
  readonly deployLimit: number;
  /** Garage units + recruits - discarded. */
  readonly garageCount: number;
  readonly garageSize: number;
}
