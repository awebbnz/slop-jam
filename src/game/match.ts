// Phase state machine for a hot-seat match (docs/03-game-flow.md, docs/06-tech-architecture.md).
// Pure: no DOM, no Three.js, no Math.random. Input is only accepted in the phase it belongs to.
import type { Side, SimResult } from '../sim/types';
import type { MatchSettings, MatchState, SetupDraft } from './types';

export interface NewMatchOptions {
  /** uint32 match seed. */
  readonly seed: number;
  /** Nicknames; blank names become "Player A" / "Player B". Trimmed, at most 16 characters. */
  readonly names: Readonly<Record<Side, string>>;
  readonly settings: MatchSettings;
}

export type MatchAction =
  /** handover -> setup for activeSide. Starts the side's draft with emptyDraft if it has none. */
  | { readonly type: 'beginSetup' }
  /** setup only: replace the active side's draft (built with the rules.ts helpers; draft.side must be activeSide). */
  | { readonly type: 'updateDraft'; readonly draft: SetupDraft }
  /**
   * setup only: commit the active draft. canReady must pass unless auto (timer expiry).
   * First setup of the round -> handover for the other side. Second -> buildBattleInput,
   * simulate, resolveRound: players and lastRound updated, history appended, -> battleReady.
   */
  | { readonly type: 'ready'; readonly auto?: boolean }
  /** battleReady -> battle. */
  | { readonly type: 'startBattle' }
  /** battle -> results (replay finished or skipped). */
  | { readonly type: 'battleDone' }
  /** results -> battle (watch again). */
  | { readonly type: 'watchAgain' }
  /** results -> matchEnd if matchEndCheck says so, else round + 1, firstSide, drafts and battle reset, -> handover(firstSide). */
  | { readonly type: 'nextRound' };

export type ReduceResult = { readonly ok: true; readonly state: MatchState } | { readonly ok: false; readonly error: string; readonly state: MatchState };

/** Round 1, both players at startingSupply with empty garages, phase handover for side A. */
export function newMatch(options: NewMatchOptions): MatchState {
  throw new Error('not implemented');
}

/** Apply one action. Never throws for a wrong-phase or invalid action: returns ok false and the unchanged state. */
export function reduce(state: MatchState, action: MatchAction): ReduceResult {
  throw new Error('not implemented');
}

/** Re-run the battle of state.battle (deterministic; memoised on the last state.battle object). Throws if none. */
export function battleResult(state: MatchState): SimResult {
  throw new Error('not implemented');
}

/** Allocate the next unit id: returns the id and the state with nextUnitId + 1. Allowed in setup only (throws otherwise). */
export function allocateUnitId(state: MatchState): { id: number; state: MatchState } {
  throw new Error('not implemented');
}

/** JSON for localStorage. */
export function serializeMatch(state: MatchState): string {
  throw new Error('not implemented');
}

/** Parse a save. Returns null for anything that is not a valid save of SAVE_VERSION (never throws). */
export function deserializeMatch(json: string): MatchState | null {
  throw new Error('not implemented');
}

/**
 * State to resume after a reload: a match saved in setup goes back to the handover cover of the
 * same side (keeping its draft), so the other player cannot see it. Other phases are unchanged.
 */
export function resumeMatch(state: MatchState): MatchState {
  throw new Error('not implemented');
}
