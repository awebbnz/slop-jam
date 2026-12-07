// Independent tests of the two-device session state machine (src/net/session.ts).
// Two sessions (host = side A, guest = side B) are wired back to back by a tiny harness that
// round-trips every message through JSON like the wire, delivers in FIFO order and lets a test
// hold messages back or tamper with them.
import { describe, expect, it } from 'vitest';
import { newMatch, reduce } from '../src/game/match';
import type { MatchAction } from '../src/game/match';
import { draftUnits, emptyDraft, pickName, recruitAndPlace, repeatLastPlacements } from '../src/game/rules';
import type { SetupContext } from '../src/game/rules';
import type { MatchState, SetupDraft, UnitRecord } from '../src/game/types';
import { commitHash, rulesFingerprint, sharedState, sideOf, stateHash, PROTOCOL_VERSION } from '../src/net/protocol';
import type { NetErrorCode, NetMessage, Role } from '../src/net/protocol';
import {
  advanceNetRound,
  allocateNetUnitId,
  createSession,
  resolveNetRound,
  restoreSession,
  serializeSession,
  sessionStep,
} from '../src/net/session';
import type { SessionInput, SessionState, StepResult } from '../src/net/session';
import { generateTerrain } from '../src/sim/terrain';
import type { Side, UnitKind } from '../src/sim/types';

const SEED = 4242;
const START = { matchId: 'match-1', seed: SEED, settings: { setupSeconds: 0 } };
const map = generateTerrain(SEED);

// ---- Harness ------------------------------------------------------------------------------------

interface Pair {
  host: SessionState;
  guest: SessionState;
  inbox: Record<Role, NetMessage[]>;
  log: { from: Role; msg: NetMessage }[];
}

const other = (r: Role): Role => (r === 'host' ? 'guest' : 'host');
const wire = <T>(v: T): unknown => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

/** Deterministic 32 hex chars. */
function nonce(n: number): string {
  return n.toString(16).padStart(32, '0');
}

function newPair(hostName = 'Ann', guestName = 'Bob'): Pair {
  return {
    host: createSession('host', hostName, START),
    guest: createSession('guest', guestName, null),
    inbox: { host: [], guest: [] },
    log: [],
  };
}

/** Feed one local input to `who`; its outgoing messages queue in the other side's inbox. */
function step(p: Pair, who: Role, input: SessionInput): StepResult {
  const r = sessionStep(p[who], input);
  p[who] = r.state;
  for (const msg of r.send) {
    p.log.push({ from: who, msg });
    p.inbox[other(who)].push(msg);
  }
  return r;
}

/** Deliver a (possibly tampered) message to `to` as if it came off the wire. */
function deliver(p: Pair, to: Role, msg: unknown): StepResult {
  return step(p, to, { type: 'message', raw: wire(msg) });
}

/** Deliver everything queued, FIFO per side, except message types listed in `hold` (they stay queued). */
function flush(p: Pair, hold: readonly string[] = []): void {
  for (let guard = 0; guard < 10000; guard++) {
    let progressed = false;
    for (const to of ['host', 'guest'] as const) {
      const i = p.inbox[to].findIndex((m) => !hold.includes(m.t));
      if (i < 0) continue;
      const [msg] = p.inbox[to].splice(i, 1);
      deliver(p, to, msg);
      progressed = true;
    }
    if (!progressed) return;
  }
  throw new Error('flush did not settle');
}

/** Remove (and return) queued messages of a type for `to`. */
function take(p: Pair, to: Role, t: NetMessage['t']): NetMessage[] {
  const out = p.inbox[to].filter((m) => m.t === t);
  p.inbox[to] = p.inbox[to].filter((m) => m.t !== t);
  return out;
}

function openBoth(p: Pair): void {
  step(p, 'host', { type: 'open' });
  step(p, 'guest', { type: 'open' });
}

function connected(hostName?: string, guestName?: string): Pair {
  const p = newPair(hostName, guestName);
  openBoth(p);
  flush(p);
  return p;
}

/** The channel drops: both close, undelivered messages are lost. */
function drop(p: Pair): void {
  step(p, 'host', { type: 'close' });
  step(p, 'guest', { type: 'close' });
  p.inbox = { host: [], guest: [] };
}

function reconnect(p: Pair): void {
  drop(p);
  openBoth(p);
  flush(p);
}

function clonePair(p: Pair): Pair {
  return { host: p.host, guest: p.guest, inbox: { host: [], guest: [] }, log: [] };
}

// ---- Draft building -------------------------------------------------------------------------------

/**
 * A legal two-device draft for `side` from the round-start state `base`: the garage units placed
 * as last round (repeatLastPlacements), then recruits of `kind` until the draft holds `units` units.
 * Positions are close to the middle line so battles are short.
 */
function netDraft(base: MatchState, side: Side, units: number, kind: UnitKind = 'zippy'): SetupDraft {
  const ctx: SetupContext = { map, round: base.round, player: base.players[side] };
  let draft = repeatLastPlacements(ctx, emptyDraft(side));
  let s = base;
  const ys = side === 'A' ? [22, 20, 18, 16, 14] : [24, 26, 28, 30, 32];
  const xs = [34, 36, 32, 38, 30, 40, 28, 42];
  while (draftUnits(ctx.player, draft).length < units) {
    const alloc = allocateNetUnitId(s, side);
    const used = [...base.players.A.garage, ...base.players.B.garage, ...draft.recruits].map((u) => u.name);
    const name = pickName(base.seed, alloc.id, used);
    let placed = false;
    for (const y of ys) {
      for (const x of xs) {
        const res = recruitAndPlace(ctx, draft, kind, alloc.id, name, x, y);
        if (res.ok) {
          draft = res.draft;
          s = alloc.state;
          placed = true;
          break;
        }
      }
      if (placed) break;
    }
    if (!placed) break;
  }
  return draft;
}

/** A draft that breaks the rules: `n` recruits (ignoring cap and supply), optionally in the wrong half. */
function forgedDraft(base: MatchState, side: Side, n: number, opts: { kind?: UnitKind; y?: number } = {}): SetupDraft {
  let draft = emptyDraft(side);
  let id = allocateNetUnitId(base, side).id;
  const recruits: UnitRecord[] = [];
  for (let i = 0; i < n; i++, id += 2) {
    recruits.push({
      id,
      kind: opts.kind ?? 'zippy',
      name: `Forged ${i}`,
      level: 1,
      xp: 0,
      wrecked: false,
      stance: 'balanced',
      kills: 0,
      battles: 0,
      upgrades: [],
      offer: null,
    });
  }
  const y0 = opts.y ?? (side === 'A' ? 0 : 24);
  draft = {
    ...draft,
    recruits,
    placements: recruits.map((r, i) => ({ unitId: r.id, x: (i % 30) * 2, y: y0 + Math.floor(i / 30) * 2, stance: 'balanced' as const })),
  };
  return draft;
}

function baseOf(p: Pair, who: Role): MatchState {
  const m = p[who].match;
  if (!m) throw new Error(`${who} has no match`);
  return m.base;
}

/** Both commit a legal draft (host first), without delivering anything. Returns the drafts. */
function commitBoth(p: Pair, units = 2, n0 = 1): Record<Side, SetupDraft> {
  const dA = netDraft(baseOf(p, 'host'), 'A', units);
  const dB = netDraft(baseOf(p, 'guest'), 'B', units);
  const rh = step(p, 'host', { type: 'commit', draft: dA, nonce: nonce(n0) });
  const rg = step(p, 'guest', { type: 'commit', draft: dB, nonce: nonce(n0 + 1) });
  expect(rh.refused).toBeUndefined();
  expect(rg.refused).toBeUndefined();
  return { A: dA, B: dB };
}

/** Round setup to resolved battle on both devices, results exchanged. */
function playToBattle(p: Pair, units = 2): Record<Side, SetupDraft> {
  const d = commitBoth(p, units);
  flush(p);
  return d;
}

function bothNext(p: Pair): void {
  step(p, 'host', { type: 'next' });
  step(p, 'guest', { type: 'next' });
  flush(p);
}

function sameMatch(p: Pair): void {
  expect(p.host.match).not.toBeNull();
  expect(p.guest.match).not.toBeNull();
  expect(p.host.match!.stage).toBe(p.guest.match!.stage);
  expect(p.host.match!.matchId).toBe(p.guest.match!.matchId);
  expect(stateHash(p.host.match!.base)).toBe(stateHash(p.guest.match!.base));
}

interface PlayedMatch {
  pair: Pair;
  rounds: Record<Side, SetupDraft>[];
}

let playedCache: PlayedMatch | null = null;
/** A whole match played to stage 'ended' (cached: sessions are immutable data). */
function playedMatch(): PlayedMatch {
  if (playedCache) return { pair: clonePair(playedCache.pair), rounds: playedCache.rounds };
  const p = connected();
  const rounds: Record<Side, SetupDraft>[] = [];
  for (let i = 0; i < 12 && p.host.match!.stage !== 'ended'; i++) {
    expect(p.host.match!.stage).toBe('setup');
    rounds.push(playToBattle(p, 3));
    bothNext(p);
  }
  playedCache = { pair: p, rounds };
  return { pair: clonePair(p), rounds };
}

function expectOver(s: SessionState): void {
  for (const input of [{ type: 'open' }, { type: 'next' }, { type: 'message', raw: { t: 'ping', n: 1 } }] as SessionInput[]) {
    const r = sessionStep(s, input);
    expect(r.refused).toBe('the session is over');
    expect(r.send).toEqual([]);
    expect(r.state).toBe(s);
  }
}

// ---- Tests ----------------------------------------------------------------------------------------

describe('handshake', () => {
  it('hellos cross, the host starts the match, both are up with the same match and names', () => {
    const p = newPair('Ann', 'Bob');
    openBoth(p);
    expect(p.host.link).toBe('hello');
    expect(p.log.map((l) => l.msg.t)).toEqual(['hello', 'hello']);
    flush(p);
    expect(p.log.filter((l) => l.msg.t === 'start')).toHaveLength(1);
    expect(p.log.find((l) => l.msg.t === 'start')!.from).toBe('host');
    expect(p.host.link).toBe('up');
    expect(p.guest.link).toBe('up');
    expect(p.host.peerName).toBe('Bob');
    expect(p.guest.peerName).toBe('Ann');
    expect(p.host.pendingStart).toBeNull();
    expect(p.host.match!.stage).toBe('setup');
    expect(p.host.match!.base.round).toBe(1);
    expect(p.host.match!.base.players.A.name).toBe('Ann');
    expect(p.host.match!.base.players.B.name).toBe('Bob');
    sameMatch(p);
    expect(stateHash(p.guest.match!.base)).toBe(stateHash(p.host.match!.base));
  });

  it('a host without a pending start fails with unexpected and tells the guest', () => {
    const p: Pair = { host: createSession('host', 'Ann', null), guest: createSession('guest', 'Bob', null), inbox: { host: [], guest: [] }, log: [] };
    openBoth(p);
    flush(p);
    expect(p.host.error).toMatchObject({ code: 'unexpected', local: true });
    expect(p.guest.error).toMatchObject({ code: 'unexpected', local: false });
    expect(p.host.match).toBeNull();
  });
});

describe('version and rules mismatch', () => {
  function helloMsg(over: Record<string, unknown>): unknown {
    return { t: 'hello', v: PROTOCOL_VERSION, rules: rulesFingerprint(), name: 'Eve', ...over };
  }
  const cases: [string, Record<string, unknown>, NetErrorCode][] = [
    ['a different protocol version', { v: PROTOCOL_VERSION + 1 }, 'version'],
    ['different rules', { rules: 'a'.repeat(64) }, 'rules'],
  ];
  for (const [label, over, code] of cases) {
    it(`${label} -> error '${code}', reported to the peer`, () => {
      const p = newPair();
      openBoth(p);
      take(p, 'host', 'hello');
      deliver(p, 'host', helloMsg(over));
      expect(p.host.error).toMatchObject({ code, local: true });
      expect(p.inbox.guest.some((m) => m.t === 'error' && m.code === code)).toBe(true);
      deliver(p, 'guest', p.inbox.guest.find((m) => m.t === 'error'));
      expect(p.guest.error).toMatchObject({ code, local: false });
      expectOver(p.host);
      expectOver(p.guest);
    });
  }

  it('the guest also checks the host hello', () => {
    const p = newPair();
    openBoth(p);
    take(p, 'guest', 'hello');
    deliver(p, 'guest', helloMsg({ v: 0 }));
    expect(p.guest.error).toMatchObject({ code: 'version', local: true });
  });
});

describe('a round', () => {
  it('commit, reveal, resolve: both reach battle with equal state and results', () => {
    const p = connected();
    playToBattle(p);
    const h = p.host.match!;
    const g = p.guest.match!;
    expect(h.stage).toBe('battle');
    expect(g.stage).toBe('battle');
    expect(h.base.phase).toBe('battleReady');
    expect(stateHash(h.base)).toBe(stateHash(g.base));
    expect(h.myResult).not.toBeNull();
    expect(h.myResult).toEqual(g.myResult);
    expect(h.peerResult).toEqual(g.myResult);
    expect(g.peerResult).toEqual(h.myResult);
    expect(h.desync).toBeNull();
    expect(g.desync).toBeNull();
    expect(h.base.history).toHaveLength(1);
    const types = p.log.map((l) => l.msg.t);
    expect(types.filter((t) => t === 'result')).toHaveLength(2);
    expect(types.filter((t) => t === 'reveal')).toHaveLength(2);
  });

  it('stays secret until both have committed', () => {
    const p = connected();
    const dA = netDraft(baseOf(p, 'host'), 'A', 2);
    const dB = netDraft(baseOf(p, 'guest'), 'B', 2);
    const sentBefore = p.log.length;
    step(p, 'host', { type: 'commit', draft: dA, nonce: nonce(1) });
    flush(p);
    const afterHost = p.log.slice(sentBefore).map((l) => `${l.from}:${l.msg.t}`);
    expect(afterHost).toEqual(['host:commit']);
    expect(p.guest.match!.peerCommit).not.toBeNull();
    expect(p.guest.match!.myDraft).toBeNull();
    step(p, 'guest', { type: 'commit', draft: dB, nonce: nonce(2) });
    flush(p);
    const all = p.log.slice(sentBefore);
    const lastCommit = Math.max(...all.map((l, i) => (l.msg.t === 'commit' ? i : -1)));
    const firstReveal = all.findIndex((l) => l.msg.t === 'reveal');
    expect(lastCommit).toBeGreaterThanOrEqual(0);
    expect(firstReveal).toBeGreaterThan(lastCommit);
    expect(p.host.match!.stage).toBe('battle');
  });

  it('a reveal before I committed, or before the peer committed, is unexpected', () => {
    const base = baseOf(connected(), 'host');
    const dA = netDraft(base, 'A', 1);
    const reveal = { t: 'reveal', round: 1, draft: dA, nonce: nonce(7) };
    // I have not committed (guest, nothing yet)
    const p1 = connected();
    deliver(p1, 'guest', reveal);
    expect(p1.guest.error?.code).toBe('unexpected');
    // I committed but hold no peer commit
    const p2 = connected();
    step(p2, 'guest', { type: 'commit', draft: netDraft(baseOf(p2, 'guest'), 'B', 1), nonce: nonce(8) });
    deliver(p2, 'guest', reveal);
    expect(p2.guest.error?.code).toBe('unexpected');
    // peer committed, I did not
    const p3 = connected();
    deliver(p3, 'guest', { t: 'commit', round: 1, hash: commitHash(dA, nonce(7)) });
    expect(p3.guest.error).toBeNull();
    deliver(p3, 'guest', reveal);
    expect(p3.guest.error?.code).toBe('unexpected');
  });
});

describe('local commit refusals', () => {
  it('commit is final', () => {
    const p = connected();
    const d = netDraft(baseOf(p, 'host'), 'A', 1);
    expect(step(p, 'host', { type: 'commit', draft: d, nonce: nonce(1) }).refused).toBeUndefined();
    const before = p.host;
    const sent = p.log.length;
    const r = step(p, 'host', { type: 'commit', draft: d, nonce: nonce(2) });
    expect(r.refused).toBe('already ready');
    expect(r.send).toEqual([]);
    expect(p.log.length).toBe(sent);
    expect(p.host).toBe(before);
    expect(p.host.match!.myNonce).toBe(nonce(1));
  });

  it('is refused outside a setup', () => {
    const p = connected();
    playToBattle(p, 1);
    const sent = p.log.length;
    const r = step(p, 'host', { type: 'commit', draft: emptyDraft('A'), nonce: nonce(9) });
    expect(r.refused).toBe('not in a setup');
    expect(p.log.length).toBe(sent);
    // and before the link is up
    const q = newPair();
    expect(step(q, 'host', { type: 'commit', draft: emptyDraft('A'), nonce: nonce(9) }).refused).toBe('not in a setup');
  });

  it('refuses a bad nonce and illegal drafts without sending anything', () => {
    const p = connected();
    const base = baseOf(p, 'host');
    const good = netDraft(base, 'A', 1);
    const tries: [string, SessionInput][] = [
      ['short nonce', { type: 'commit', draft: good, nonce: 'abc' }],
      ['upper-case nonce', { type: 'commit', draft: good, nonce: 'A'.repeat(32) }],
      ['non-hex nonce', { type: 'commit', draft: good, nonce: 'g'.repeat(32) }],
      ['the other side half', { type: 'commit', draft: forgedDraft(base, 'A', 1, { y: 30 }), nonce: nonce(1) }],
      ['the other side draft', { type: 'commit', draft: netDraft(baseOf(p, 'guest'), 'B', 1), nonce: nonce(1) }],
      ['over the supply and cap', { type: 'commit', draft: forgedDraft(base, 'A', 12, { kind: 'stompy', y: 0 }), nonce: nonce(1) }],
    ];
    for (const [label, input] of tries) {
      const before = p.host;
      const r = step(p, 'host', input);
      expect(r.refused, label).toEqual(expect.any(String));
      expect(r.send, label).toEqual([]);
      expect(p.host, label).toBe(before);
      expect(p.host.match!.myDraft, label).toBeNull();
    }
    expect(p.log.filter((l) => l.msg.t === 'commit')).toHaveLength(0);
    // the session is still usable afterwards
    expect(step(p, 'host', { type: 'commit', draft: good, nonce: nonce(1) }).refused).toBeUndefined();
  });
});

describe('protocol violations from the peer', () => {
  it("'malformed': garbage raw messages", () => {
    for (const raw of [undefined, 'hello', 42, null, [], { t: 'nope' }, { t: 'commit', round: 1, hash: 'zz' }]) {
      const p = connected();
      deliver(p, 'host', raw);
      expect(p.host.error, JSON.stringify(raw)).toMatchObject({ code: 'malformed', local: true });
      expect(p.inbox.guest.some((m) => m.t === 'error' && m.code === 'malformed')).toBe(true);
      flush(p);
      expect(p.guest.error).toMatchObject({ code: 'malformed', local: false });
      expectOver(p.host);
      expectOver(p.guest);
    }
  });

  it("'unexpected': next during setup, a wrong round, a second commit, a result, a second hello", () => {
    const hash = 'b'.repeat(64);
    const bad: [string, (p: Pair) => void][] = [
      ['next in setup', (p) => deliver(p, 'host', { t: 'next', round: 1 })],
      ['result in setup', (p) => deliver(p, 'host', { t: 'result', round: 1, finalHash: 1, ticks: 1, winner: 'A', checkpoints: [], stateHash: hash })],
      ['commit for round 2', (p) => deliver(p, 'host', { t: 'commit', round: 2, hash })],
      [
        'a second commit',
        (p) => {
          deliver(p, 'host', { t: 'commit', round: 1, hash });
          expect(p.host.error).toBeNull();
          deliver(p, 'host', { t: 'commit', round: 1, hash });
        },
      ],
      ['hello on an open link', (p) => deliver(p, 'host', { t: 'hello', v: PROTOCOL_VERSION, rules: rulesFingerprint(), name: 'x' })],
      ['start sent to the host', (p) => deliver(p, 'host', { t: 'start', matchId: 'm', seed: 1, settings: { setupSeconds: 0 }, names: { A: 'a', B: 'b' } })],
      ['rematch in setup', (p) => deliver(p, 'host', { t: 'rematch' })],
    ];
    for (const [label, act] of bad) {
      const p = connected();
      act(p);
      expect(p.host.error, label).toMatchObject({ code: 'unexpected', local: true });
      flush(p);
      expect(p.guest.error, label).toMatchObject({ code: 'unexpected', local: false });
    }
  });

  it("'unexpected': a commit for the wrong round at the results, and a next for the wrong round", () => {
    const p = connected();
    playToBattle(p, 1);
    deliver(p, 'host', { t: 'commit', round: 1, hash: 'b'.repeat(64) });
    expect(p.host.error?.code).toBe('unexpected');
    const q = connected();
    playToBattle(q, 1);
    deliver(q, 'host', { t: 'next', round: 2 });
    expect(q.host.error?.code).toBe('unexpected');
  });

  /** Host and guest committed and the guest has the host commit; returns the reveal the host sent. */
  function hostRevealForGuest(): { p: Pair; reveal: Extract<NetMessage, { t: 'reveal' }> } {
    const p = connected();
    const dA = netDraft(baseOf(p, 'host'), 'A', 2);
    const dB = netDraft(baseOf(p, 'guest'), 'B', 2);
    step(p, 'host', { type: 'commit', draft: dA, nonce: nonce(1) });
    deliver(p, 'guest', take(p, 'guest', 'commit')[0]);
    step(p, 'guest', { type: 'commit', draft: dB, nonce: nonce(2) });
    deliver(p, 'host', take(p, 'host', 'commit')[0]);
    const reveal = take(p, 'guest', 'reveal')[0] as Extract<NetMessage, { t: 'reveal' }>;
    expect(reveal).toBeDefined();
    return { p, reveal };
  }

  it("'bad-reveal': a reveal that does not hash to the commit", () => {
    const { p, reveal } = hostRevealForGuest();
    deliver(p, 'guest', { ...reveal, nonce: nonce(99) });
    expect(p.guest.error).toMatchObject({ code: 'bad-reveal', local: true });
    // the same reveal untouched would have been fine
    const { p: q, reveal: ok } = hostRevealForGuest();
    deliver(q, 'guest', ok);
    expect(q.guest.error).toBeNull();
    expect(q.guest.match!.stage).toBe('battle');
  });

  it("'bad-reveal': a different draft under the same nonce", () => {
    const { p, reveal } = hostRevealForGuest();
    const other1 = netDraft(baseOf(p, 'host'), 'A', 1);
    deliver(p, 'guest', { ...reveal, draft: other1 });
    expect(p.guest.error?.code).toBe('bad-reveal');
  });

  it("'illegal-draft': a reveal whose commit hash matches but breaks the rules", () => {
    const illegal: [string, (base: MatchState) => SetupDraft][] = [
      ['wrong half', (b) => forgedDraft(b, 'A', 1, { y: 30 })],
      ['over the cap', (b) => forgedDraft(b, 'A', 12, { kind: 'stompy', y: 0 })],
      ['a draft of the other side', (b) => netDraft(b, 'B', 1)],
    ];
    for (const [label, make] of illegal) {
      const p = connected();
      const bad = make(baseOf(p, 'host'));
      const n = nonce(5);
      deliver(p, 'guest', { t: 'commit', round: 1, hash: commitHash(bad, n) });
      step(p, 'guest', { type: 'commit', draft: netDraft(baseOf(p, 'guest'), 'B', 1), nonce: nonce(6) });
      expect(p.guest.match!.revealed, label).toBe(true);
      deliver(p, 'guest', { t: 'reveal', round: 1, draft: bad, nonce: n });
      expect(p.guest.error, label).toMatchObject({ code: 'illegal-draft', local: true });
      const err = take(p, 'host', 'error');
      expect(err, label).toHaveLength(1);
      deliver(p, 'host', err[0]);
      expect(p.host.error, label).toMatchObject({ code: 'illegal-draft', local: false });
    }
  });

  it("'bad-sync': stage and base disagree, or an unsolicited sync", () => {
    // stage disagrees with base.phase (guest waiting for the host's start)
    const p = newPair();
    openBoth(p);
    take(p, 'guest', 'hello');
    deliver(p, 'guest', { t: 'hello', v: PROTOCOL_VERSION, rules: rulesFingerprint(), name: 'Ann' });
    const base = newMatch({ seed: SEED, names: { A: 'Ann', B: 'Bob' }, settings: { setupSeconds: 0 } });
    deliver(p, 'guest', { t: 'sync', matchId: 'match-1', stage: 'battle', base });
    expect(p.guest.error).toMatchObject({ code: 'bad-sync', local: true });
    // an unsolicited (but consistent) sync to a guest that is up
    const q = connected();
    deliver(q, 'guest', { t: 'sync', matchId: 'match-1', stage: 'setup', base: baseOf(q, 'host') });
    expect(q.guest.error?.code).toBe('bad-sync');
    // a sync to the host is not allowed at all
    const r = connected();
    deliver(r, 'host', { t: 'sync', matchId: 'match-1', stage: 'setup', base: baseOf(r, 'host') });
    expect(r.host.error?.code).toBe('unexpected');
  });

  it('after an error every input is ignored', () => {
    const p = connected();
    deliver(p, 'host', 'garbage');
    const s = p.host;
    for (const input of [
      { type: 'open' },
      { type: 'close' },
      { type: 'leave' },
      { type: 'next' },
      { type: 'rematch', seed: 1, matchId: 'x' },
      { type: 'commit', draft: emptyDraft('A'), nonce: nonce(1) },
      { type: 'message', raw: { t: 'ping', n: 1 } },
    ] as SessionInput[]) {
      const r = sessionStep(s, input);
      expect(r.refused).toBe('the session is over');
      expect(r.send).toEqual([]);
      expect(r.state).toBe(s);
    }
  });
});

describe('next round', () => {
  it('both pressing next moves both to the next setup', () => {
    const p = connected();
    playToBattle(p);
    bothNext(p);
    for (const who of ['host', 'guest'] as const) {
      const m = p[who].match!;
      expect(m.stage).toBe('setup');
      expect(m.base.round).toBe(2);
      expect(m.base.phase).toBe('handover');
      expect(m.myDraft).toBeNull();
      expect(m.myResult).toBeNull();
      expect(m.myNext).toBe(false);
      expect(m.peerNext).toBe(false);
    }
    sameMatch(p);
  });

  it('one press alone does not advance; a second local press is refused', () => {
    const p = connected();
    playToBattle(p);
    expect(step(p, 'host', { type: 'next' }).refused).toBeUndefined();
    flush(p);
    expect(p.host.match!.stage).toBe('battle');
    expect(p.guest.match!.stage).toBe('battle');
    expect(p.host.match!.myNext).toBe(true);
    expect(p.guest.match!.peerNext).toBe(true);
    const sent = p.log.length;
    const r = step(p, 'host', { type: 'next' });
    expect(r.refused).toBe('already pressed');
    expect(p.log.length).toBe(sent);
    expect(step(p, 'guest', { type: 'next' }).refused).toBeUndefined();
    flush(p);
    expect(p.host.match!.stage).toBe('setup');
    expect(p.guest.match!.stage).toBe('setup');
  });

  it('next is refused outside the results', () => {
    const p = connected();
    expect(step(p, 'host', { type: 'next' }).refused).toBe('not at the results');
  });

  it('a second round can be played and resolves identically', () => {
    const p = connected();
    playToBattle(p);
    bothNext(p);
    playToBattle(p);
    sameMatch(p);
    expect(p.host.match!.base.round).toBe(2);
    expect(p.host.match!.myResult).toEqual(p.guest.match!.myResult);
  });
});

describe('whole match and rematch', () => {
  it('plays to stage ended and equals the hot-seat reducer played by hand', () => {
    const { pair, rounds } = playedMatch();
    const h = pair.host.match!;
    expect(h.stage).toBe('ended');
    expect(h.base.phase).toBe('matchEnd');
    expect(h.base.matchWinner).not.toBeNull();
    sameMatch(pair);
    expect(rounds.length).toBeGreaterThanOrEqual(1);
    expect(rounds.length).toBeLessThanOrEqual(12);

    // Hand-played hot-seat run of the same drafts.
    const must = (s: MatchState, a: MatchAction): MatchState => {
      const r = reduce(s, a);
      if (!r.ok) throw new Error(`${a.type} refused: ${r.error}`);
      return r.state;
    };
    let s = newMatch({ seed: SEED, names: { A: 'Ann', B: 'Bob' }, settings: { setupSeconds: 0 } });
    let net = newMatch({ seed: SEED, names: { A: 'Ann', B: 'Bob' }, settings: { setupSeconds: 0 } });
    for (const drafts of rounds) {
      let nextUnitId = s.nextUnitId;
      for (const side of ['A', 'B'] as const) for (const r of drafts[side].recruits) nextUnitId = Math.max(nextUnitId, r.id + 1);
      s = { ...s, nextUnitId, drafts: { A: null, B: null } };
      for (const side of [s.firstSide, s.firstSide === 'A' ? 'B' : 'A'] as const) {
        s = must(s, { type: 'beginSetup' });
        s = must(s, { type: 'updateDraft', draft: drafts[side] });
        s = must(s, { type: 'ready', auto: true });
      }
      expect(s.phase).toBe('battleReady');
      const resolved = resolveNetRound(net, drafts);
      expect(stateHash(resolved)).toBe(stateHash(s));
      s = must(must(s, { type: 'startBattle' }), { type: 'battleDone' });
      s = must(s, { type: 'nextRound' });
      net = advanceNetRound(resolved);
      expect(stateHash(net)).toBe(stateHash(s));
    }
    expect(s.phase).toBe('matchEnd');
    expect(stateHash(s)).toBe(stateHash(h.base));
  });

  const rematchOrders: [string, Role[]][] = [
    ['guest presses first', ['guest', 'host']],
    ['host presses first', ['host', 'guest']],
  ];
  for (const [label, order] of rematchOrders) {
    it(`rematch: ${label}`, () => {
      const { pair: p } = playedMatch();
      const oldId = p.host.match!.matchId;
      const [first, second] = order as [Role, Role];
      const press = (who: Role) => step(p, who, { type: 'rematch', seed: 777, matchId: 'match-2' });
      expect(press(first).refused).toBeUndefined();
      flush(p);
      expect(p.host.match!.stage).toBe('ended');
      expect(press(first).refused).toBe('already pressed');
      expect(press(second).refused).toBeUndefined();
      flush(p);
      for (const who of ['host', 'guest'] as const) {
        const m = p[who].match!;
        expect(m.stage).toBe('setup');
        expect(m.matchId).toBe('match-2');
        expect(m.matchId).not.toBe(oldId);
        expect(m.base.round).toBe(1);
        expect(m.base.seed).toBe(777);
        expect(m.base.players.A.name).toBe('Ann');
        expect(m.base.players.B.name).toBe('Bob');
        expect(p[who].error).toBeNull();
      }
      expect(p.host.pendingStart).toBeNull();
      sameMatch(p);
      // and the new match is playable
      playToBattle(p, 1);
      sameMatch(p);
    });
  }

  it('rematch is refused before the match ended', () => {
    const p = connected();
    expect(step(p, 'host', { type: 'rematch', seed: 1, matchId: 'x' }).refused).toBe('the match has not ended');
  });
});

describe('desync fallback', () => {
  /** Guest holds a slightly different base, so its resolved state hash differs. */
  function tamperedPair(): Pair {
    const p = connected();
    const m = p.guest.match!;
    const a = m.base.players.A;
    p.guest = { ...p.guest, match: { ...m, base: { ...m.base, players: { ...m.base.players, A: { ...a, supply: a.supply + 1 } } } } };
    expect(stateHash(p.guest.match!.base)).not.toBe(stateHash(p.host.match!.base));
    return p;
  }

  it('the host sends a sync and the guest adopts the host state', () => {
    const p = tamperedPair();
    playToBattle(p, 1);
    const syncs = p.log.filter((l) => l.msg.t === 'sync' && l.from === 'host');
    expect(syncs.length).toBeGreaterThanOrEqual(1);
    const last = syncs[syncs.length - 1]!.msg;
    expect(last).toMatchObject({ t: 'sync', stage: 'battle' });
    expect(p.host.match!.desync).toMatchObject({ round: 1, adopted: false });
    expect(p.guest.match!.desync).toMatchObject({ round: 1, adopted: true });
    expect(stateHash(p.guest.match!.base)).toBe(stateHash(p.host.match!.base));
    expect(p.guest.error).toBeNull();
    expect(p.host.error).toBeNull();
    // the guest sent no sync, only the host did
    expect(p.log.some((l) => l.msg.t === 'sync' && l.from === 'guest')).toBe(false);
    // and the match can go on
    bothNext(p);
    expect(p.host.match!.stage).toBe('setup');
    expect(p.guest.match!.stage).toBe('setup');
    sameMatch(p);
  });

  it("the guest's next is refused until the host state is adopted", () => {
    const p = tamperedPair();
    playToBattle(p, 1);
    // rerun, but hold the host's sync
    const q = tamperedPair();
    commitBoth(q, 1);
    flush(q, ['sync']);
    expect(q.guest.match!.desync).toMatchObject({ adopted: false });
    expect(q.inbox.guest.some((m) => m.t === 'sync')).toBe(true);
    const before = q.guest;
    const r = step(q, 'guest', { type: 'next' });
    expect(r.refused).toBe('waiting for the host');
    expect(r.send).toEqual([]);
    expect(q.guest).toBe(before);
    flush(q);
    expect(q.guest.match!.desync).toMatchObject({ adopted: true });
    expect(step(q, 'guest', { type: 'next' }).refused).toBeUndefined();
  });

  it('both pressed next before the sync arrives: the guest waits, then advances on the sync', () => {
    const p = tamperedPair();
    commitBoth(p, 1);
    flush(p, ['result']);
    expect(p.host.match!.stage).toBe('battle');
    expect(p.guest.match!.stage).toBe('battle');
    // both press next while the results are still on the wire
    expect(step(p, 'host', { type: 'next' }).refused).toBeUndefined();
    expect(step(p, 'guest', { type: 'next' }).refused).toBeUndefined();
    // the guest receives, in order, the host's result and next
    const toGuest = p.inbox.guest.splice(0);
    expect(toGuest.map((m) => m.t)).toEqual(['result', 'next']);
    for (const m of toGuest) deliver(p, 'guest', m);
    expect(p.guest.match!.stage).toBe('battle');
    expect(p.guest.match!.myNext && p.guest.match!.peerNext).toBe(true);
    expect(p.guest.match!.desync).toMatchObject({ adopted: false });
    // the host gets the guest's result (desync, sends sync) and next (advances)
    const toHost = p.inbox.host.splice(0);
    for (const m of toHost) deliver(p, 'host', m);
    expect(p.host.match!.stage).toBe('setup');
    const sync = take(p, 'guest', 'sync');
    expect(sync).toHaveLength(1);
    expect(p.guest.match!.stage).toBe('battle');
    deliver(p, 'guest', sync[0]);
    expect(p.guest.match!.stage).toBe('setup');
    expect(p.guest.match!.base.round).toBe(2);
    flush(p);
    sameMatch(p);
    expect(p.guest.error).toBeNull();
  });
});

describe('reconnect', () => {
  it('(a) a drop in setup clears the commit; both commit again and finish the round', () => {
    const p = connected();
    const d = netDraft(baseOf(p, 'host'), 'A', 2);
    step(p, 'host', { type: 'commit', draft: d, nonce: nonce(1) });
    flush(p);
    expect(p.guest.match!.peerCommit).not.toBeNull();
    drop(p);
    openBoth(p);
    expect(p.host.match!.myDraft).toBeNull();
    flush(p);
    expect(p.log.filter((l) => l.msg.t === 'sync' && l.from === 'host')).toHaveLength(1);
    expect(p.log.find((l) => l.msg.t === 'sync')!.msg).toMatchObject({ stage: 'setup' });
    for (const who of ['host', 'guest'] as const) {
      expect(p[who].link).toBe('up');
      const m = p[who].match!;
      expect(m.stage).toBe('setup');
      expect(m.myDraft).toBeNull();
      expect(m.myNonce).toBeNull();
      expect(m.peerCommit).toBeNull();
      expect(m.revealed).toBe(false);
    }
    sameMatch(p);
    playToBattle(p, 2);
    sameMatch(p);
    expect(p.host.match!.stage).toBe('battle');
    expect(p.host.match!.base.round).toBe(1);
  });

  it('(b) a drop at the results after one next: flags cleared, both pressing next advances', () => {
    const p = connected();
    playToBattle(p, 1);
    step(p, 'host', { type: 'next' });
    flush(p);
    expect(p.guest.match!.peerNext).toBe(true);
    reconnect(p);
    for (const who of ['host', 'guest'] as const) {
      const m = p[who].match!;
      expect(m.stage).toBe('battle');
      expect(m.base.round).toBe(1);
      expect(m.myNext).toBe(false);
      expect(m.peerNext).toBe(false);
    }
    sameMatch(p);
    bothNext(p);
    expect(p.host.match!.stage).toBe('setup');
    expect(p.guest.match!.stage).toBe('setup');
    expect(p.host.match!.base.round).toBe(2);
    sameMatch(p);
  });

  it('(c) a guest one step ahead adopts the host stage', () => {
    const p = connected();
    playToBattle(p, 1);
    step(p, 'host', { type: 'next' });
    step(p, 'guest', { type: 'next' });
    // the host's next reaches the guest (it advances) but the guest's next never reaches the host
    deliver(p, 'guest', take(p, 'guest', 'next')[0]);
    expect(p.guest.match!.stage).toBe('setup');
    expect(p.guest.match!.base.round).toBe(2);
    expect(p.host.match!.stage).toBe('battle');
    reconnect(p);
    for (const who of ['host', 'guest'] as const) {
      const m = p[who].match!;
      expect(m.stage).toBe('battle');
      expect(m.base.round).toBe(1);
      expect(m.myNext || m.peerNext).toBe(false);
    }
    sameMatch(p);
    expect(p.guest.error).toBeNull();
    bothNext(p);
    expect(p.guest.match!.stage).toBe('setup');
    expect(p.guest.match!.base.round).toBe(2);
    sameMatch(p);
  });

  it('(d) a guest that lost everything adopts the host match through sync', () => {
    const p = connected();
    playToBattle(p, 1);
    bothNext(p);
    drop(p);
    p.guest = createSession('guest', 'Bob', null);
    expect(p.guest.match).toBeNull();
    openBoth(p);
    flush(p);
    expect(p.guest.link).toBe('up');
    expect(p.guest.peerName).toBe('Ann');
    expect(p.guest.match).not.toBeNull();
    expect(p.guest.match!.base.round).toBe(2);
    sameMatch(p);
    playToBattle(p, 1);
    sameMatch(p);
  });

  it('(e) serialize/restore: down link, same match, and the pair carries on', () => {
    const p = connected();
    playToBattle(p, 1);
    const hs = restoreSession(serializeSession(p.host));
    const gs = restoreSession(serializeSession(p.guest));
    expect(hs).not.toBeNull();
    expect(gs).not.toBeNull();
    for (const [orig, back] of [[p.host, hs!], [p.guest, gs!]] as const) {
      expect(back.link).toBe('down');
      expect(back.role).toBe(orig.role);
      expect(back.name).toBe(orig.name);
      expect(back.match!.stage).toBe(orig.match!.stage);
      expect(back.match!.matchId).toBe(orig.match!.matchId);
      expect(stateHash(back.match!.base)).toBe(stateHash(orig.match!.base));
    }
    const q: Pair = { host: hs!, guest: gs!, inbox: { host: [], guest: [] }, log: [] };
    openBoth(q);
    flush(q);
    expect(q.host.link).toBe('up');
    expect(q.guest.link).toBe('up');
    expect(q.host.match!.stage).toBe('battle');
    sameMatch(q);
    bothNext(q);
    expect(q.host.match!.stage).toBe('setup');
    playToBattle(q, 1);
    sameMatch(q);
    expect(q.host.match!.base.round).toBe(2);
  });

  it('(e) restoreSession rejects garbage, a wrong version and a stage that disagrees with the base', () => {
    const p = connected();
    const good = JSON.parse(serializeSession(p.host)) as Record<string, any>;
    expect(restoreSession(JSON.stringify(good))).not.toBeNull();
    expect(restoreSession('not json')).toBeNull();
    expect(restoreSession('')).toBeNull();
    expect(restoreSession('null')).toBeNull();
    expect(restoreSession('{}')).toBeNull();
    expect(restoreSession('[1,2]')).toBeNull();
    expect(restoreSession(JSON.stringify({ ...good, v: 99 }))).toBeNull();
    expect(restoreSession(JSON.stringify({ ...good, role: 'spectator' }))).toBeNull();
    expect(restoreSession(JSON.stringify({ ...good, name: 5 }))).toBeNull();
    expect(restoreSession(JSON.stringify({ ...good, match: { ...good.match, stage: 'battle' } }))).toBeNull();
    expect(restoreSession(JSON.stringify({ ...good, match: { ...good.match, stage: 'ended' } }))).toBeNull();
    expect(restoreSession(JSON.stringify({ ...good, match: { ...good.match, base: { ...good.match.base, phase: 'battleReady' } } }))).toBeNull();
    expect(restoreSession(JSON.stringify({ ...good, match: { ...good.match, base: { nonsense: true } } }))).toBeNull();
    expect(restoreSession(JSON.stringify({ ...good, match: { ...good.match, matchId: 5 } }))).toBeNull();
  });
});

describe('leave, ping and pong', () => {
  it('leave is sent, marks me as left, and the peer sees peerLeft', () => {
    const p = connected();
    const r = step(p, 'guest', { type: 'leave' });
    expect(r.send).toEqual([{ t: 'leave' }]);
    expect(p.guest.left).toBe(true);
    expect(p.guest.link).toBe('down');
    flush(p);
    expect(p.host.peerLeft).toBe(true);
    expect(p.host.error).toBeNull();
    expect(p.host.left).toBe(false);
    expect(sessionStep(p.guest, { type: 'next' }).refused).toBe('the session is over');
  });

  it('ping and pong change nothing', () => {
    const p = connected();
    const before = p.host;
    for (const raw of [{ t: 'ping', n: 3 }, { t: 'pong', n: 3 }]) {
      const r = sessionStep(before, { type: 'message', raw });
      expect(r.state).toBe(before);
      expect(r.send).toEqual([]);
      expect(r.refused).toBeUndefined();
    }
    // also during a stage that would reject other messages
    playToBattle(p, 1);
    const b = p.guest;
    expect(sessionStep(b, { type: 'message', raw: { t: 'ping', n: 1 } }).state).toBe(b);
  });
});

describe('message size', () => {
  it('a sync at the end of a whole match is well under the 256 KiB limit', () => {
    const { pair, rounds } = playedMatch();
    const base = pair.host.match!.base;
    const msg: NetMessage = { t: 'sync', matchId: pair.host.match!.matchId, stage: 'ended', base };
    const size = JSON.stringify(msg).length;
    console.log(`sync message at match end: ${size} bytes after ${rounds.length} rounds`);
    expect(size).toBeLessThan(200000);
    expect(sideOf('host')).toBe('A');
  });
});

describe('render-only match fields (visual v2 propsDestroyed)', () => {
  const withProps = (s: MatchState, ids: number[]): MatchState => ({ ...s, propsDestroyed: ids }) as unknown as MatchState;
  const propsOf = (s: MatchState): unknown => (s as unknown as Record<string, unknown>).propsDestroyed;

  it('stateHash ignores them and sharedState drops them', () => {
    const base = connected().host.match!.base;
    expect(stateHash(withProps(base, [3, 7]))).toBe(stateHash(base));
    expect('propsDestroyed' in sharedState(withProps(base, [3, 7]))).toBe(false);
    expect(sharedState(base)).toBe(base);
  });

  it('are never sent in a sync, and the guest keeps its own on reconnect', () => {
    const p = connected();
    p.host = { ...p.host, match: { ...p.host.match!, base: withProps(p.host.match!.base, [1, 2]) } };
    p.guest = { ...p.guest, match: { ...p.guest.match!, base: withProps(p.guest.match!.base, [5]) } };
    drop(p);
    reconnect(p);
    const syncs = p.log.filter((l) => l.msg.t === 'sync');
    expect(syncs.length).toBeGreaterThan(0);
    for (const l of syncs) expect(JSON.stringify(l.msg)).not.toContain('propsDestroyed');
    expect(propsOf(p.guest.match!.base)).toEqual([5]);
    expect(propsOf(p.host.match!.base)).toEqual([1, 2]);
    expect(stateHash(p.guest.match!.base)).toBe(stateHash(p.host.match!.base));
    expect(p.guest.error).toBeNull();
  });

  it('a received sync carrying the field is still accepted (unknown optional fields pass through)', () => {
    const p = connected();
    const m = p.host.match!;
    drop(p);
    p.guest = step(p, 'guest', { type: 'open' }).state;
    const res = deliver(p, 'guest', { t: 'hello', v: PROTOCOL_VERSION, rules: rulesFingerprint(), name: 'Ann' });
    expect(res.state.error).toBeNull();
    const r = deliver(p, 'guest', wire({ t: 'sync', matchId: m.matchId, stage: m.stage, base: withProps(m.base, [9]) }));
    expect(r.state.error).toBeNull();
    expect(r.state.link).toBe('up');
  });
});
