// Two-device session: a pure state machine over the protocol in ./protocol.ts.
// sessionStep(state, input) returns the next state and the messages to send; it never touches
// the network, the clock, storage or Math.random (seeds, match ids and nonces come in with the
// inputs), so two sessions can be wired back to back in a test.
import { deserializeMatch, battleResult, newMatch, reduce } from '../game/match';
import type { MatchSettings, MatchState, SetupDraft } from '../game/types';
import { otherSide } from '../game/rules';
import { HASH_INTERVAL } from '../sim/sim';
import { generateTerrain } from '../sim/terrain';
import type { HeightMap, Side } from '../sim/types';
import { NONCE_LENGTH, PROTOCOL_VERSION, RENDER_ONLY_MATCH_FIELDS, commitHash, rulesFingerprint, sharedState, sideOf, stateHash } from './protocol';
import type { NetErrorCode, NetMessage, ResultInfo, Role, Stage } from './protocol';
import { parseDraft, parseMessage, validateDraft } from './validate';

/** What the host needs to start a match (it picks them; the guest receives them in `start`). */
export interface StartParams {
  readonly matchId: string;
  readonly seed: number;
  readonly settings: MatchSettings;
}

export interface DesyncInfo {
  readonly round: number;
  /** First hash checkpoint (in ticks) at which the two battles differed; null if the battles agree but the states do not. */
  readonly tick: number | null;
  /** Guest: the host's state has been adopted. Host: always false (its state stands). */
  readonly adopted: boolean;
}

export interface NetMatch {
  readonly matchId: string;
  readonly stage: Stage;
  /** The shared state at the start of the stage (see protocol.ts STAGES). */
  readonly base: MatchState;
  // stage setup: the commit-reveal exchange of round base.round
  /** My committed draft (Ready pressed), else null. */
  readonly myDraft: SetupDraft | null;
  readonly myNonce: string | null;
  readonly peerCommit: string | null;
  /** I have sent my reveal. */
  readonly revealed: boolean;
  // stage battle
  readonly myResult: ResultInfo | null;
  readonly peerResult: ResultInfo | null;
  readonly desync: DesyncInfo | null;
  readonly myNext: boolean;
  readonly peerNext: boolean;
  // stage ended
  readonly myRematch: boolean;
  readonly peerRematch: boolean;
}

export interface SessionError {
  readonly code: NetErrorCode;
  readonly detail: string;
  /** True if this device found the problem, false if the peer reported it. */
  readonly local: boolean;
}

export interface SessionState {
  readonly role: Role;
  /** My nickname. */
  readonly name: string;
  /**
   * down: no channel. hello: the channel is open and the handshake is running (host: waiting
   * for the guest's hello; guest: waiting for the host's start or sync). up: playing.
   */
  readonly link: 'down' | 'hello' | 'up';
  /** The peer's hello has arrived on this channel. */
  readonly helloSeen: boolean;
  readonly peerName: string | null;
  readonly match: NetMatch | null;
  /** Host only: parameters of the next match to start (first match, or after a rematch press). */
  readonly pendingStart: StartParams | null;
  /** Set once; after that every input is ignored. */
  readonly error: SessionError | null;
  readonly peerLeft: boolean;
  readonly left: boolean;
}

export type SessionInput =
  /** The data channel opened (first pairing or a new pairing after a drop). */
  | { readonly type: 'open' }
  /** The data channel is gone. */
  | { readonly type: 'close' }
  /** A message from the peer, already JSON.parse'd (undefined if it was not JSON). */
  | { readonly type: 'message'; readonly raw: unknown }
  /** Local Ready: commit this draft. nonce: NONCE_LENGTH lower-case hex chars from a CSPRNG. */
  | { readonly type: 'commit'; readonly draft: SetupDraft; readonly nonce: string }
  /** Local "next round" on the results screen. */
  | { readonly type: 'next' }
  /** Local "rematch" at match end. The host's seed and matchId are used; the guest's are ignored. */
  | { readonly type: 'rematch'; readonly seed: number; readonly matchId: string }
  | { readonly type: 'leave' };

export interface StepResult {
  readonly state: SessionState;
  /** Messages to send to the peer, in order. */
  readonly send: readonly NetMessage[];
  /** Why a local input (commit, next, rematch) was not accepted; undefined if it was. */
  readonly refused?: string;
}

const terrainCache = new Map<number, HeightMap>();
function terrainFor(seed: number): HeightMap {
  let map = terrainCache.get(seed);
  if (!map) {
    if (terrainCache.size >= 4) terrainCache.clear();
    map = generateTerrain(seed);
    terrainCache.set(seed, map);
  }
  return map;
}

/** A new session. The host passes the parameters of the first match. */
export function createSession(role: Role, name: string, firstMatch: StartParams | null): SessionState {
  return {
    role,
    name,
    link: 'down',
    helloSeen: false,
    peerName: null,
    match: null,
    pendingStart: role === 'host' ? firstMatch : null,
    error: null,
    peerLeft: false,
    left: false,
  };
}

function stageOfPhase(phase: MatchState['phase']): Stage | null {
  return phase === 'handover' ? 'setup' : phase === 'battleReady' ? 'battle' : phase === 'matchEnd' ? 'ended' : null;
}

/** A match at the start of `stage` with nothing exchanged yet. */
function cleared(matchId: string, stage: Stage, base: MatchState, desync: DesyncInfo | null = null): NetMatch {
  return {
    matchId,
    stage,
    base,
    myDraft: null,
    myNonce: null,
    peerCommit: null,
    revealed: false,
    myResult: null,
    peerResult: null,
    desync,
    myNext: false,
    peerNext: false,
    myRematch: false,
    peerRematch: false,
  };
}

function createMatch(p: StartParams, names: Readonly<Record<Side, string>>): NetMatch {
  return cleared(p.matchId, 'setup', newMatch({ seed: p.seed, names, settings: p.settings }));
}

/**
 * Next free unit id for `side` in a two-device setup: the players recruit at the same time, so
 * side A takes odd ids and side B even ids, never below state.nextUnitId. Returns the id and
 * the state with nextUnitId moved past it (the caller's local view; validateDraft checks the
 * same rule on the other device).
 */
export function allocateNetUnitId(state: MatchState, side: Side): { id: number; state: MatchState } {
  let id = state.nextUnitId;
  if (id % 2 !== (side === 'A' ? 1 : 0)) id += 1;
  return { id, state: { ...state, nextUnitId: id + 1 } };
}

/**
 * Resolve a round from both drafts with the hot-seat reducer: from the round-start state
 * (phase 'handover', activeSide = firstSide) play beginSetup, updateDraft, ready for the first
 * side, then for the second. Returns the state in phase 'battleReady' (battle simulated, round
 * applied). nextUnitId is first moved past every recruit id. Throws if the reducer refuses a step.
 */
export function resolveNetRound(base: MatchState, drafts: Readonly<Record<Side, SetupDraft>>): MatchState {
  if (base.phase !== 'handover' || base.activeSide !== base.firstSide) throw new Error('resolveNetRound: not a round-start state');
  let nextUnitId = base.nextUnitId;
  for (const side of ['A', 'B'] as const) for (const r of drafts[side].recruits) nextUnitId = Math.max(nextUnitId, r.id + 1);
  let s: MatchState = { ...base, nextUnitId, drafts: { A: null, B: null } };
  const must = (action: Parameters<typeof reduce>[1]): void => {
    const r = reduce(s, action);
    if (!r.ok) throw new Error(`resolveNetRound: ${action.type} refused: ${r.error}`);
    s = r.state;
  };
  for (const side of [base.firstSide, otherSide(base.firstSide)]) {
    must({ type: 'beginSetup' });
    must({ type: 'updateDraft', draft: drafts[side] });
    must({ type: 'ready', auto: true });
  }
  if (s.phase !== 'battleReady') throw new Error('resolveNetRound: the round did not resolve');
  return s;
}

/** The hot-seat `nextRound` applied to a resolved round: the next round's start state, or the match end. */
export function advanceNetRound(resolved: MatchState): MatchState {
  const r = reduce({ ...resolved, phase: 'results' }, { type: 'nextRound' });
  if (!r.ok) throw new Error(`advanceNetRound: ${r.error}`);
  return r.state;
}

/** This device's hashes for a resolved round (runs or reuses the battle). */
export function resultInfo(resolved: MatchState): ResultInfo {
  const sim = battleResult(resolved);
  return {
    finalHash: sim.finalHash,
    ticks: sim.ticks,
    winner: sim.winner,
    checkpoints: sim.checkpoints.map((c) => c.hash),
    stateHash: stateHash(resolved),
  };
}

function firstDesyncTick(a: ResultInfo, b: ResultInfo): number | null {
  const n = Math.min(a.checkpoints.length, b.checkpoints.length);
  for (let i = 0; i < n; i++) if (a.checkpoints[i] !== b.checkpoints[i]) return (i + 1) * HASH_INTERVAL;
  if (a.checkpoints.length !== b.checkpoints.length) return (n + 1) * HASH_INTERVAL;
  if (a.finalHash !== b.finalHash || a.ticks !== b.ticks) return Math.max(a.ticks, b.ticks);
  return null;
}

/** An adopted state keeps this device's own render-only fields (they are never sent). */
function keepRenderOnly(adopted: MatchState, mine: MatchState): MatchState {
  const own = mine as unknown as Record<string, unknown>;
  const keep = RENDER_ONLY_MATCH_FIELDS.filter((k) => k in own);
  if (keep.length === 0) return adopted;
  const out: Record<string, unknown> = { ...sharedState(adopted) };
  for (const k of keep) out[k] = own[k];
  return out as unknown as MatchState;
}

export function sessionStep(state: SessionState, input: SessionInput): StepResult {
  if (state.error !== null || state.left) return { state, send: [], refused: 'the session is over' };
  const me = sideOf(state.role);
  const peer = otherSide(me);
  const done = (next: SessionState, send: readonly NetMessage[] = []): StepResult => ({ state: next, send });
  const refuse = (why: string): StepResult => ({ state, send: [], refused: why });
  const fail = (code: NetErrorCode, detail: string): StepResult => ({
    state: { ...state, error: { code, detail, local: true } },
    send: state.link === 'down' ? [] : [{ t: 'error', code, detail: detail.slice(0, 200) }],
  });
  const withMatch = (match: NetMatch, extra?: Partial<SessionState>): SessionState => ({ ...state, ...extra, match });

  /** Both pressed next: move on. A guest that knows of a desync waits for the host's state first. */
  const maybeAdvance = (m: NetMatch): NetMatch => {
    if (m.stage !== 'battle' || !m.myNext || !m.peerNext) return m;
    if (state.role === 'guest' && m.desync !== null && !m.desync.adopted) return m;
    const base = advanceNetRound(m.base);
    return cleared(m.matchId, base.phase === 'matchEnd' ? 'ended' : 'setup', base);
  };

  switch (input.type) {
    case 'open': {
      const m = state.match;
      const match = m ? cleared(m.matchId, m.stage, m.base, m.desync) : null;
      return done({ ...state, link: 'hello', helloSeen: false, match }, [
        { t: 'hello', v: PROTOCOL_VERSION, rules: rulesFingerprint(), name: state.name },
      ]);
    }
    case 'close':
      return done({ ...state, link: 'down', helloSeen: false });
    case 'leave':
      return { state: { ...state, left: true, link: 'down' }, send: state.link === 'down' ? [] : [{ t: 'leave' }] };

    case 'commit': {
      const m = state.match;
      if (state.link !== 'up' || !m || m.stage !== 'setup') return refuse('not in a setup');
      if (m.myDraft !== null) return refuse('already ready');
      if (!new RegExp(`^[0-9a-f]{${NONCE_LENGTH}}$`).test(input.nonce)) return refuse('bad nonce');
      const draft = parseDraft(JSON.parse(JSON.stringify(input.draft)));
      if (!draft) return refuse('malformed draft');
      const why = validateDraft(m.base, terrainFor(m.base.seed), me, draft);
      if (why !== null) return refuse(why);
      const send: NetMessage[] = [{ t: 'commit', round: m.base.round, hash: commitHash(draft, input.nonce) }];
      const reveal = m.peerCommit !== null;
      if (reveal) send.push({ t: 'reveal', round: m.base.round, draft, nonce: input.nonce });
      return done(withMatch({ ...m, myDraft: draft, myNonce: input.nonce, revealed: reveal }), send);
    }
    case 'next': {
      const m = state.match;
      if (state.link !== 'up' || !m || m.stage !== 'battle') return refuse('not at the results');
      if (m.myNext) return refuse('already pressed');
      if (state.role === 'guest' && m.desync !== null && !m.desync.adopted) return refuse('waiting for the host');
      return done(withMatch(maybeAdvance({ ...m, myNext: true })), [{ t: 'next', round: m.base.round }]);
    }
    case 'rematch': {
      const m = state.match;
      if (state.link !== 'up' || !m || m.stage !== 'ended') return refuse('the match has not ended');
      if (m.myRematch) return refuse('already pressed');
      if (state.role === 'guest') return done(withMatch({ ...m, myRematch: true }), [{ t: 'rematch' }]);
      const start: StartParams = { matchId: input.matchId, seed: input.seed >>> 0, settings: m.base.settings };
      if (!m.peerRematch) return done(withMatch({ ...m, myRematch: true }, { pendingStart: start }), [{ t: 'rematch' }]);
      const names = { A: m.base.players.A.name, B: m.base.players.B.name };
      return done(withMatch(createMatch(start, names), { pendingStart: null }), [
        { t: 'rematch' },
        { t: 'start', matchId: start.matchId, seed: start.seed, settings: start.settings, names },
      ]);
    }

    case 'message': {
      if (state.link === 'down') return done(state);
      const msg = parseMessage(input.raw);
      if (msg === null) return fail('malformed', 'a message could not be read');
      const m = state.match;
      const unexpected = (): StepResult => fail('unexpected', `"${msg.t}" does not belong here`);
      switch (msg.t) {
        case 'ping':
        case 'pong':
          return done(state);
        case 'leave':
          return done({ ...state, peerLeft: true });
        case 'error':
          return done({ ...state, error: { code: msg.code, detail: msg.detail, local: false } });

        case 'hello': {
          if (state.link !== 'hello' || state.helloSeen) return unexpected();
          if (msg.v !== PROTOCOL_VERSION) return fail('version', `protocol ${msg.v} here ${PROTOCOL_VERSION}`);
          if (msg.rules !== rulesFingerprint()) return fail('rules', 'the two devices run different versions of the game');
          const seen: SessionState = { ...state, helloSeen: true, peerName: msg.name };
          if (state.role === 'guest') return done(seen);
          if (m) return done({ ...seen, link: 'up' }, [{ t: 'sync', matchId: m.matchId, stage: m.stage, base: sharedState(m.base) }]);
          const start = state.pendingStart;
          if (!start) return fail('unexpected', 'the host has no match to start');
          const names = { A: state.name, B: msg.name };
          const match = createMatch(start, names);
          // Names as the match holds them (newMatch cleans blanks), so both devices build the same state.
          const clean = { A: match.base.players.A.name, B: match.base.players.B.name };
          return done({ ...seen, link: 'up', match, pendingStart: null }, [
            { t: 'start', matchId: start.matchId, seed: start.seed, settings: start.settings, names: clean },
          ]);
        }
        case 'start': {
          if (state.role !== 'guest') return unexpected();
          const handshake = state.link === 'hello' && state.helloSeen;
          const rematch = state.link === 'up' && !!m && m.stage === 'ended' && m.myRematch && m.peerRematch;
          if (!handshake && !rematch) return unexpected();
          const match = createMatch({ matchId: msg.matchId, seed: msg.seed, settings: msg.settings }, msg.names);
          return done({ ...state, link: 'up', match });
        }
        case 'sync': {
          if (state.role !== 'guest') return unexpected();
          if (stageOfPhase(msg.base.phase) !== msg.stage) return fail('bad-sync', 'stage and state disagree');
          if (state.link === 'hello' && state.helloSeen) {
            let desync: DesyncInfo | null = null;
            if (m && m.matchId === msg.matchId && m.stage === 'battle' && msg.stage === 'battle' && m.base.round === msg.base.round) {
              desync = stateHash(m.base) !== stateHash(msg.base) ? { round: m.base.round, tick: null, adopted: true } : m.desync;
            }
            const base = m && m.matchId === msg.matchId ? keepRenderOnly(msg.base, m.base) : msg.base;
            return done({ ...state, link: 'up', match: cleared(msg.matchId, msg.stage, base, desync) });
          }
          const fallback =
            state.link === 'up' &&
            !!m &&
            m.stage === 'battle' &&
            msg.stage === 'battle' &&
            m.matchId === msg.matchId &&
            m.base.round === msg.base.round &&
            m.desync !== null &&
            !m.desync.adopted;
          if (!fallback || !m || !m.desync) return fail('bad-sync', 'a sync that was not asked for');
          return done(withMatch(maybeAdvanceAdopted(m, keepRenderOnly(msg.base, m.base))));
        }

        case 'commit': {
          if (state.link !== 'up' || !m || m.stage !== 'setup' || msg.round !== m.base.round || m.peerCommit !== null) return unexpected();
          if (m.myDraft === null || m.myNonce === null) return done(withMatch({ ...m, peerCommit: msg.hash }));
          return done(withMatch({ ...m, peerCommit: msg.hash, revealed: true }), [
            { t: 'reveal', round: m.base.round, draft: m.myDraft, nonce: m.myNonce },
          ]);
        }
        case 'reveal': {
          if (state.link !== 'up' || !m || m.stage !== 'setup' || msg.round !== m.base.round) return unexpected();
          // The peer may only reveal once it holds my commit, and I only accept it against its own.
          if (m.peerCommit === null || m.myDraft === null || !m.revealed) return unexpected();
          if (commitHash(msg.draft, msg.nonce) !== m.peerCommit) return fail('bad-reveal', 'the setup does not match its commit');
          const why = validateDraft(m.base, terrainFor(m.base.seed), peer, msg.draft);
          if (why !== null) return fail('illegal-draft', why);
          let resolved: MatchState;
          try {
            resolved = resolveNetRound(m.base, { [me]: m.myDraft, [peer]: msg.draft } as Record<Side, SetupDraft>);
          } catch (e) {
            return fail('illegal-draft', e instanceof Error ? e.message : 'the round could not be resolved');
          }
          const mine = resultInfo(resolved);
          return done(withMatch({ ...cleared(m.matchId, 'battle', resolved), myResult: mine }), [
            { t: 'result', round: resolved.round, ...mine },
          ]);
        }
        case 'result': {
          if (state.link !== 'up' || !m || m.stage !== 'battle' || msg.round !== m.base.round) return unexpected();
          if (m.peerResult !== null || m.myResult === null) return unexpected();
          const theirs: ResultInfo = {
            finalHash: msg.finalHash,
            ticks: msg.ticks,
            winner: msg.winner,
            checkpoints: msg.checkpoints,
            stateHash: msg.stateHash,
          };
          if (theirs.stateHash === m.myResult.stateHash) return done(withMatch({ ...m, peerResult: theirs }));
          const desync: DesyncInfo = { round: m.base.round, tick: firstDesyncTick(m.myResult, theirs), adopted: false };
          const send: NetMessage[] = state.role === 'host' ? [{ t: 'sync', matchId: m.matchId, stage: 'battle', base: sharedState(m.base) }] : [];
          return done(withMatch({ ...m, peerResult: theirs, desync }), send);
        }
        case 'next': {
          if (state.link !== 'up' || !m || m.stage !== 'battle' || msg.round !== m.base.round || m.peerNext) return unexpected();
          return done(withMatch(maybeAdvance({ ...m, peerNext: true })));
        }
        case 'rematch': {
          if (state.link !== 'up' || !m || m.stage !== 'ended' || m.peerRematch) return unexpected();
          if (state.role === 'guest' || !m.myRematch) return done(withMatch({ ...m, peerRematch: true }));
          const start = state.pendingStart;
          if (!start) return fail('unexpected', 'the host has no match to start');
          const names = { A: m.base.players.A.name, B: m.base.players.B.name };
          return done(withMatch(createMatch(start, names), { pendingStart: null }), [
            { t: 'start', matchId: start.matchId, seed: start.seed, settings: start.settings, names },
          ]);
        }
      }
    }
  }

  /** Guest, desync fallback: take the host's resolved state, then move on if both already pressed next. */
  function maybeAdvanceAdopted(m: NetMatch, base: MatchState): NetMatch {
    const adopted: NetMatch = { ...m, base, desync: m.desync ? { ...m.desync, adopted: true } : null };
    if (!adopted.myNext || !adopted.peerNext) return adopted;
    const next = advanceNetRound(adopted.base);
    return cleared(adopted.matchId, next.phase === 'matchEnd' ? 'ended' : 'setup', next);
  }
}

// ---- Snapshot (sessionStorage) ----------------------------------------------------------------

/** Bumped when the snapshot shape changes; older snapshots are dropped. */
export const SNAPSHOT_VERSION = 1;

/**
 * What survives a reload or a dropped connection: who I am and the shared state at the start
 * of the current stage. The unfinished exchange is not saved: a reconnect clears it anyway.
 */
export function serializeSession(state: SessionState): string {
  const m = state.match;
  return JSON.stringify({
    v: SNAPSHOT_VERSION,
    role: state.role,
    name: state.name,
    peerName: state.peerName,
    pendingStart: state.pendingStart,
    match: m ? { matchId: m.matchId, stage: m.stage, base: m.base, desync: m.desync } : null,
  });
}

/** A session restored from a snapshot, link down. null for anything invalid; never throws. */
export function restoreSession(json: string): SessionState | null {
  try {
    const o = JSON.parse(json) as Record<string, unknown> | null;
    if (!o || o.v !== SNAPSHOT_VERSION) return null;
    if (o.role !== 'host' && o.role !== 'guest') return null;
    if (typeof o.name !== 'string') return null;
    const s = createSession(o.role, o.name, null);
    const pm = o.match as { matchId?: unknown; stage?: unknown; base?: unknown; desync?: unknown } | null;
    let match: NetMatch | null = null;
    if (pm) {
      const base = deserializeMatch(JSON.stringify(pm.base));
      if (!base || typeof pm.matchId !== 'string') return null;
      const stage = stageOfPhase(base.phase);
      if (stage === null || stage !== pm.stage) return null;
      match = cleared(pm.matchId, stage, base, (pm.desync as DesyncInfo | null) ?? null);
    }
    const ps = o.pendingStart as StartParams | null;
    return {
      ...s,
      peerName: typeof o.peerName === 'string' ? o.peerName : null,
      match,
      pendingStart: o.role === 'host' && ps && typeof ps.matchId === 'string' && Number.isSafeInteger(ps.seed) ? ps : null,
    };
  } catch {
    return null;
  }
}
