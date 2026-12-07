// Phase state machine for a hot-seat match (docs/03-game-flow.md, docs/06-tech-architecture.md).
// Pure: no DOM, no Three.js, no Math.random. Input is only accepted in the phase it belongs to.
import { ECONOMY } from '../data/economy';
import { simulate } from '../sim/sim';
import { generateTerrain } from '../sim/terrain';
import type { HeightMap, Side, SimResult } from '../sim/types';
import { buildBattleInput, canReady, emptyDraft, firstSideForRound, matchEndCheck, otherSide, resolveRound } from './rules';
import { SAVE_VERSION } from './types';
import type { BattleInput, MatchSettings, MatchState, Phase, PlayerState, SetupDraft } from './types';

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

const PHASES: readonly Phase[] = ['handover', 'setup', 'battleReady', 'battle', 'results', 'matchEnd'];

const terrainCache = new Map<number, HeightMap>();
function terrainFor(seed: number): HeightMap {
  let map = terrainCache.get(seed);
  if (!map) {
    if (terrainCache.size >= 8) terrainCache.clear();
    map = generateTerrain(seed);
    terrainCache.set(seed, map);
  }
  return map;
}

let lastBattle: BattleInput | null = null;
let lastBattleSeed = -1;
let lastResult: SimResult | null = null;

function runBattle(seed: number, battle: BattleInput): SimResult {
  if (lastBattle === battle && lastBattleSeed === seed && lastResult) return lastResult;
  const result = simulate({ map: terrainFor(seed), roundSeed: battle.roundSeed, units: battle.units });
  lastBattle = battle;
  lastBattleSeed = seed;
  lastResult = result;
  return result;
}

function cleanName(name: string, side: Side): string {
  const t = (name ?? '').trim().slice(0, 16).trim();
  return t === '' ? `Player ${side}` : t;
}

function newPlayer(side: Side, name: string): PlayerState {
  return { side, name: cleanName(name, side), supply: ECONOMY.startingSupply, garage: [], roundsWon: 0, lastPlacements: [] };
}

/** Round 1, both players at startingSupply with empty garages, phase handover for side A. */
export function newMatch(options: NewMatchOptions): MatchState {
  return {
    version: SAVE_VERSION,
    seed: options.seed >>> 0,
    settings: options.settings,
    round: 1,
    phase: 'handover',
    players: { A: newPlayer('A', options.names.A), B: newPlayer('B', options.names.B) },
    firstSide: 'A',
    activeSide: 'A',
    drafts: { A: null, B: null },
    nextUnitId: 1,
    battle: null,
    lastRound: null,
    history: [],
    matchWinner: null,
    matchEndReason: null,
  };
}

function refuse(state: MatchState, error: string): ReduceResult {
  return { ok: false, error, state };
}

/** Apply one action. Never throws for a wrong-phase or invalid action: returns ok false and the unchanged state. */
export function reduce(state: MatchState, action: MatchAction): ReduceResult {
  const ok = (next: MatchState): ReduceResult => ({ ok: true, state: next });
  switch (action.type) {
    case 'beginSetup': {
      if (state.phase !== 'handover' || state.activeSide === null) return refuse(state, 'wrong phase');
      const side = state.activeSide;
      const draft = state.drafts[side] ?? emptyDraft(side);
      return ok({ ...state, phase: 'setup', drafts: { ...state.drafts, [side]: draft } });
    }
    case 'updateDraft': {
      if (state.phase !== 'setup' || state.activeSide === null) return refuse(state, 'wrong phase');
      const d = action.draft;
      if (!d || d.side !== state.activeSide) return refuse(state, 'draft is for the wrong side');
      return ok({ ...state, drafts: { ...state.drafts, [state.activeSide]: d } });
    }
    case 'ready': {
      if (state.phase !== 'setup' || state.activeSide === null) return refuse(state, 'wrong phase');
      const side = state.activeSide;
      const draft = state.drafts[side];
      if (!draft) return refuse(state, 'no draft');
      if (!action.auto) {
        const err = canReady(draft);
        if (err !== null) return refuse(state, err);
      }
      if (side === state.firstSide) {
        return ok({ ...state, phase: 'handover', activeSide: otherSide(side) });
      }
      const a = state.drafts.A;
      const b = state.drafts.B;
      if (!a || !b) return refuse(state, 'other side has no draft');
      const drafts = { A: a, B: b };
      const battle = buildBattleInput(state.seed, state.round, state.players, drafts);
      const result = runBattle(state.seed, battle);
      const { players, summary } = resolveRound(state.round, state.players, drafts, battle, result);
      return ok({
        ...state,
        players,
        battle,
        lastRound: summary,
        history: [...state.history, summary],
        phase: 'battleReady',
        activeSide: null,
      });
    }
    case 'startBattle':
      if (state.phase !== 'battleReady') return refuse(state, 'wrong phase');
      return ok({ ...state, phase: 'battle' });
    case 'battleDone':
      if (state.phase !== 'battle') return refuse(state, 'wrong phase');
      return ok({ ...state, phase: 'results' });
    case 'watchAgain':
      if (state.phase !== 'results') return refuse(state, 'wrong phase');
      return ok({ ...state, phase: 'battle' });
    case 'nextRound': {
      if (state.phase !== 'results') return refuse(state, 'wrong phase');
      const end = matchEndCheck(state.players, state.round);
      if (end) {
        return ok({ ...state, phase: 'matchEnd', activeSide: null, matchWinner: end.winner, matchEndReason: end.reason });
      }
      const round = state.round + 1;
      const first = firstSideForRound(round);
      return ok({
        ...state,
        round,
        firstSide: first,
        activeSide: first,
        phase: 'handover',
        drafts: { A: null, B: null },
        battle: null,
      });
    }
    default:
      return refuse(state, 'unknown action');
  }
}

/** Re-run the battle of state.battle (deterministic; memoised on the last state.battle object). Throws if none. */
export function battleResult(state: MatchState): SimResult {
  if (!state.battle) throw new Error('battleResult: no battle in this state');
  return runBattle(state.seed, state.battle);
}

/** Allocate the next unit id: returns the id and the state with nextUnitId + 1. Allowed in setup only (throws otherwise). */
export function allocateUnitId(state: MatchState): { id: number; state: MatchState } {
  if (state.phase !== 'setup') throw new Error('allocateUnitId: only allowed in the setup phase');
  return { id: state.nextUnitId, state: { ...state, nextUnitId: state.nextUnitId + 1 } };
}

/** JSON for localStorage. */
export function serializeMatch(state: MatchState): string {
  return JSON.stringify(state);
}

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function validPlayer(v: unknown): boolean {
  return isObj(v) && Number.isInteger(v.supply) && Array.isArray(v.garage);
}

function migrateRecord(r: unknown): unknown {
  if (!isObj(r)) return r;
  return { ...r, upgrades: r.upgrades ?? [], offer: r.offer ?? null };
}

function migrateDraft(d: unknown): unknown {
  if (!isObj(d)) return d;
  return {
    ...d,
    recruits: Array.isArray(d.recruits) ? d.recruits.map(migrateRecord) : d.recruits,
    purchases: d.purchases ?? [],
  };
}

function migrateSummary(r: unknown): unknown {
  if (!isObj(r)) return r;
  let sides = r.sides;
  if (isObj(sides)) {
    const out: Record<string, unknown> = { ...sides };
    for (const k of ['A', 'B']) {
      const line = sides[k];
      if (isObj(line)) out[k] = { ...line, upgrades: line.upgrades ?? 0 };
    }
    sides = out;
  }
  const units = Array.isArray(r.units)
    ? r.units.map((u) => (isObj(u) ? { ...u, title: u.title ?? null, newTitle: u.newTitle ?? false } : u))
    : r.units;
  return { ...r, sides, units };
}

/** Migrate a version 1 save object to version 2 (fills in the new fields). Anything else is returned unchanged. Never throws. */
export function migrateSave(o: unknown): unknown {
  try {
    if (!isObj(o) || o.version !== 1) return o;
    const out: Record<string, unknown> = { ...o, version: 2 };
    if (isObj(o.players)) {
      const players: Record<string, unknown> = { ...o.players };
      for (const k of ['A', 'B']) {
        const p = players[k];
        if (isObj(p) && Array.isArray(p.garage)) players[k] = { ...p, garage: p.garage.map(migrateRecord) };
      }
      out.players = players;
    }
    if (isObj(o.drafts)) {
      const drafts: Record<string, unknown> = { ...o.drafts };
      for (const k of ['A', 'B']) if (drafts[k] !== null && drafts[k] !== undefined) drafts[k] = migrateDraft(drafts[k]);
      out.drafts = drafts;
    }
    if (o.lastRound !== null && o.lastRound !== undefined) out.lastRound = migrateSummary(o.lastRound);
    if (Array.isArray(o.history)) out.history = o.history.map(migrateSummary);
    return out;
  } catch {
    return o;
  }
}

/** Parse a save (version 1 saves are migrated to SAVE_VERSION). Returns null for anything invalid (never throws). */
export function deserializeMatch(json: string): MatchState | null {
  let o: unknown;
  try {
    o = JSON.parse(json);
  } catch {
    return null;
  }
  o = migrateSave(o);
  if (!isObj(o)) return null;
  if (o.version !== SAVE_VERSION) return null;
  if (!Number.isInteger(o.seed)) return null;
  if (!Number.isInteger(o.round) || (o.round as number) < 1) return null;
  if (typeof o.phase !== 'string' || !PHASES.includes(o.phase as Phase)) return null;
  if (!isObj(o.players) || !validPlayer(o.players.A) || !validPlayer(o.players.B)) return null;
  if (!isObj(o.drafts)) return null;
  if (!Number.isInteger(o.nextUnitId)) return null;
  return o as unknown as MatchState;
}

/**
 * State to resume after a reload: a match saved in setup goes back to the handover cover of the
 * same side (keeping its draft), so the other player cannot see it. Other phases are unchanged.
 */
export function resumeMatch(state: MatchState): MatchState {
  if (state.phase !== 'setup') return state;
  return { ...state, phase: 'handover' };
}
