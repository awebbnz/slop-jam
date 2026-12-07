import { describe, expect, it } from 'vitest';
import { newMatch, reduce } from '../src/game/match';
import type { MatchAction } from '../src/game/match';
import { buyUpgrade, emptyDraft, placeUnit, recruitAndPlace, setStance } from '../src/game/rules';
import type { SetupContext } from '../src/game/rules';
import type { MatchState, SetupDraft, UnitRecord } from '../src/game/types';
import { HASH_LENGTH, NONCE_LENGTH } from '../src/net/protocol';
import type { NetMessage } from '../src/net/protocol';
import { parseDraft, parseMessage, validateDraft } from '../src/net/validate';
import { generateTerrain } from '../src/sim/terrain';
import type { Side, Stance, UnitKind } from '../src/sim/types';

const SEED = 4242;
const hash = 'ab'.repeat(HASH_LENGTH / 2);
const nonce = '0f'.repeat(NONCE_LENGTH / 2);
const map = generateTerrain(SEED);
const fresh = () => newMatch({ seed: SEED, names: { A: 'Ann', B: 'Bob' }, settings: { setupSeconds: 0 } });

const json = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const ctxOf = (base: MatchState, side: Side): SetupContext => ({ map, round: base.round, player: base.players[side] });

interface Spec {
  readonly kind: UnitKind;
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly stance?: Stance;
}

/** Build a draft through the rules functions. */
function build(base: MatchState, side: Side, specs: readonly Spec[], start: SetupDraft = emptyDraft(side)): SetupDraft {
  let d = start;
  for (const s of specs) {
    const r = recruitAndPlace(ctxOf(base, side), d, s.kind, s.id, `U${s.id}`, s.x, s.y);
    if (!r.ok) throw new Error(`recruit failed: ${r.error}`);
    d = r.draft;
    if (s.stance) {
      const st = setStance(d, s.id, s.stance);
      if (!st.ok) throw new Error('stance failed');
      d = st.draft;
    }
  }
  return d;
}

const yA = 0;
const yB = 30;
const specsA: Spec[] = [
  { kind: 'zippy', id: 1, x: 0, y: yA },
  { kind: 'pip', id: 3, x: 4, y: yA, stance: 'aggressive' },
  { kind: 'shelly', id: 5, x: 8, y: yA + 4, stance: 'defensive' },
];
const specsB: Spec[] = [
  { kind: 'zippy', id: 2, x: 0, y: yB },
  { kind: 'pip', id: 4, x: 4, y: yB, stance: 'aggressive' },
  { kind: 'shelly', id: 6, x: 8, y: yB + 4 },
];

const recruit = (kind: UnitKind, id: number): UnitRecord => ({
  id,
  kind,
  name: `U${id}`,
  level: 1,
  xp: 0,
  wrecked: false,
  stance: 'balanced',
  kills: 0,
  battles: 0,
  upgrades: [],
  offer: null,
});

describe('parseMessage', () => {
  const base = fresh();
  const draft = build(base, 'A', specsA);
  const samples: NetMessage[] = [
    { t: 'hello', v: 1, rules: hash, name: 'Ann' },
    { t: 'start', matchId: 'abc-123', seed: SEED, settings: { setupSeconds: 60 }, names: { A: 'Ann', B: 'Bob' } },
    { t: 'sync', matchId: 'abc-123', stage: 'setup', base },
    { t: 'commit', round: 1, hash },
    { t: 'reveal', round: 1, draft, nonce },
    { t: 'result', round: 2, finalHash: 123456, ticks: 900, winner: 'draw', checkpoints: [1, 2, 3], stateHash: hash },
    { t: 'next', round: 3 },
    { t: 'rematch' },
    { t: 'leave' },
    { t: 'ping', n: 0 },
    { t: 'pong', n: 7 },
    { t: 'error', code: 'illegal-draft', detail: 'nope' },
  ];

  for (const m of samples) {
    it(`round-trips ${m.t}`, () => {
      expect(parseMessage(json(m))).toEqual(m);
    });
  }

  it('drops unknown keys', () => {
    expect(parseMessage({ t: 'next', round: 2, extra: 1 })).toEqual({ t: 'next', round: 2 });
    expect(parseMessage({ t: 'leave', x: 'y' })).toEqual({ t: 'leave' });
    const r = parseMessage({ t: 'start', matchId: 'm', seed: 1, settings: { setupSeconds: 0, z: 1 }, names: { A: 'a', B: 'b', C: 'c' }, q: 1 });
    expect(r).toEqual({ t: 'start', matchId: 'm', seed: 1, settings: { setupSeconds: 0 }, names: { A: 'a', B: 'b' } });
  });

  it('rejects bad input', () => {
    for (const bad of [null, undefined, 5, 'x', [], [{ t: 'leave' }], {}, { t: 'nope' }, { t: 5 }]) {
      expect(parseMessage(bad)).toBeNull();
    }
    expect(parseMessage({ t: 'next', round: 1.5 })).toBeNull();
    expect(parseMessage({ t: 'ping', n: -1 })).toBeNull();
    expect(parseMessage({ t: 'ping', n: Number.MAX_SAFE_INTEGER + 1 })).toBeNull();
    expect(parseMessage({ t: 'ping', n: '1' })).toBeNull();
    expect(parseMessage({ t: 'next', round: 0 })).toBeNull();
    expect(parseMessage({ t: 'commit', round: 1, hash: hash.slice(1) })).toBeNull();
    expect(parseMessage({ t: 'commit', round: 1, hash: hash.toUpperCase() })).toBeNull();
    expect(parseMessage({ t: 'commit', round: 1, hash: hash + 'a' })).toBeNull();
    expect(parseMessage({ t: 'hello', v: 1, rules: hash, name: 'x'.repeat(17) })).toBeNull();
    expect(parseMessage({ t: 'hello', v: 1, rules: hash, name: 'x'.repeat(16) })).not.toBeNull();
    expect(parseMessage({ t: 'reveal', round: 1, draft: draft, nonce: nonce.slice(1) })).toBeNull();
    expect(parseMessage({ t: 'reveal', round: 1, draft: draft, nonce: nonce.toUpperCase().replace(/0/g, 'G') })).toBeNull();
    expect(parseMessage({ t: 'start', matchId: 'bad id!', seed: 1, settings: { setupSeconds: 0 }, names: { A: 'a', B: 'b' } })).toBeNull();
    expect(parseMessage({ t: 'start', matchId: '', seed: 1, settings: { setupSeconds: 0 }, names: { A: 'a', B: 'b' } })).toBeNull();
    expect(parseMessage({ t: 'error', code: 'whatever', detail: 'x' })).toBeNull();
    expect(parseMessage({ t: 'sync', matchId: 'm', stage: 'lobby', base })).toBeNull();
  });

  it('rejects a bad result', () => {
    const ok = { t: 'result', round: 1, finalHash: 1, ticks: 2, winner: 'A', checkpoints: [1], stateHash: hash };
    expect(parseMessage(ok)).not.toBeNull();
    expect(parseMessage({ ...ok, winner: 'C' })).toBeNull();
    expect(parseMessage({ ...ok, checkpoints: [1.5] })).toBeNull();
    expect(parseMessage({ ...ok, checkpoints: new Array<number>(1001).fill(0) })).toBeNull();
    expect(parseMessage({ ...ok, checkpoints: new Array<number>(1000).fill(0) })).not.toBeNull();
    expect(parseMessage({ ...ok, ticks: -1 })).toBeNull();
  });

  it('checks sync.base with deserializeMatch', () => {
    expect(parseMessage({ t: 'sync', matchId: 'm', stage: 'battle', base: json(base) })).toEqual({ t: 'sync', matchId: 'm', stage: 'battle', base });
    expect(parseMessage({ t: 'sync', matchId: 'm', stage: 'battle', base: { nope: 1 } })).toBeNull();
    expect(parseMessage({ t: 'sync', matchId: 'm', stage: 'battle', base: null })).toBeNull();
    expect(parseMessage({ t: 'sync', matchId: 'm', stage: 'battle' })).toBeNull();
  });

  it('rejects a reveal with a malformed draft', () => {
    expect(parseMessage({ t: 'reveal', round: 1, draft: { side: 'C' }, nonce })).toBeNull();
    expect(parseMessage({ t: 'reveal', round: 1, nonce })).toBeNull();
  });

  it('cuts error.detail to 200 chars', () => {
    const m = parseMessage({ t: 'error', code: 'malformed', detail: 'x'.repeat(500) });
    expect(m).toEqual({ t: 'error', code: 'malformed', detail: 'x'.repeat(200) });
  });
});

describe('parseDraft', () => {
  const base = fresh();
  const draft = build(base, 'A', specsA);

  it('accepts a real draft after a JSON round trip', () => {
    expect(parseDraft(json(draft))).toEqual(draft);
    expect(parseDraft(json(emptyDraft('B')))).toEqual(emptyDraft('B'));
  });

  it('keeps the key order of the rules functions', () => {
    const parsed = parseDraft({ purchases: [], discarded: [], recruits: json(draft.recruits), placements: json(draft.placements), side: 'A', extra: 1 });
    expect(parsed).not.toBeNull();
    expect(Object.keys(parsed!)).toEqual(Object.keys(draft));
    expect(Object.keys(parsed!.placements[0]!)).toEqual(Object.keys(draft.placements[0]!));
    expect(Object.keys(parsed!.recruits[0]!)).toEqual(Object.keys(draft.recruits[0]!));
  });

  it('rejects wrong types and shapes', () => {
    expect(parseDraft(null)).toBeNull();
    expect(parseDraft('x')).toBeNull();
    expect(parseDraft([])).toBeNull();
    expect(parseDraft({ ...json(draft), side: 'C' })).toBeNull();
    expect(parseDraft({ ...json(draft), placements: 'no' })).toBeNull();
    expect(parseDraft({ ...json(draft), discarded: [0] })).toBeNull();
    expect(parseDraft({ ...json(draft), discarded: [1.5] })).toBeNull();
    expect(parseDraft({ ...json(draft), purchases: [{ unitId: 1 }] })).toBeNull();
    const { purchases: _p, ...noPurchases } = json(draft);
    expect(parseDraft(noPurchases)).toBeNull();
  });

  it('rejects more than 64 placements', () => {
    const p = { unitId: 1, x: 0, y: 0, stance: 'balanced' as const };
    expect(parseDraft({ ...json(emptyDraft('A')), placements: new Array(64).fill(p) })).not.toBeNull();
    expect(parseDraft({ ...json(emptyDraft('A')), placements: new Array(65).fill(p) })).toBeNull();
  });

  it('rejects a bad stance, kind, negative or float number', () => {
    const d = json(draft);
    expect(parseDraft({ ...d, placements: [{ ...d.placements[0]!, stance: 'sneaky' }] })).toBeNull();
    expect(parseDraft({ ...d, placements: [{ ...d.placements[0]!, x: -1 }] })).toBeNull();
    expect(parseDraft({ ...d, placements: [{ ...d.placements[0]!, y: 0.5 }] })).toBeNull();
    expect(parseDraft({ ...d, recruits: [{ ...d.recruits[0]!, kind: 'dragon' }] })).toBeNull();
    expect(parseDraft({ ...d, recruits: [{ ...d.recruits[0]!, stance: 'x' }] })).toBeNull();
    expect(parseDraft({ ...d, recruits: [{ ...d.recruits[0]!, name: 'n'.repeat(25) }] })).toBeNull();
    expect(parseDraft({ ...d, recruits: [{ ...d.recruits[0]!, wrecked: 0 }] })).toBeNull();
    expect(parseDraft({ ...d, recruits: [{ ...d.recruits[0]!, upgrades: [{ id: 'a', stacks: 0 }] }] })).toBeNull();
    expect(parseDraft({ ...d, recruits: [{ ...d.recruits[0]!, offer: { level: 2, ids: new Array(9).fill('a') } }] })).toBeNull();
  });
});

describe('validateDraft round 1', () => {
  const base = fresh();
  const dA = build(base, 'A', specsA);
  const dB = build(base, 'B', specsB);

  it('accepts legal drafts for A and B', () => {
    expect(validateDraft(base, map, 'A', dA)).toBeNull();
    expect(validateDraft(base, map, 'B', dB)).toBeNull();
    expect(validateDraft(base, map, 'A', json(dA))).toBeNull();
  });

  it('accepts an empty draft', () => {
    expect(validateDraft(base, map, 'A', emptyDraft('A'))).toBeNull();
    expect(validateDraft(base, map, 'B', emptyDraft('B'))).toBeNull();
  });

  it('rejects the wrong side', () => {
    expect(validateDraft(base, map, 'B', dA)).not.toBeNull();
    expect(validateDraft(base, map, 'A', emptyDraft('B'))).not.toBeNull();
  });

  it('rejects a recruit id of the wrong parity', () => {
    expect(validateDraft(base, map, 'A', build(base, 'A', [{ kind: 'zippy', id: 2, x: 0, y: yA }]))).not.toBeNull();
    expect(validateDraft(base, map, 'B', build(base, 'B', [{ kind: 'zippy', id: 3, x: 0, y: yB }]))).not.toBeNull();
  });

  it('rejects a recruit id below nextUnitId', () => {
    const later: MatchState = { ...base, nextUnitId: 10 };
    expect(validateDraft(later, map, 'A', build(later, 'A', [{ kind: 'zippy', id: 7, x: 0, y: yA }]))).not.toBeNull();
    expect(validateDraft(later, map, 'A', build(later, 'A', [{ kind: 'zippy', id: 11, x: 0, y: yA }]))).toBeNull();
    expect(validateDraft(later, map, 'B', build(later, 'B', [{ kind: 'zippy', id: 10, x: 0, y: yB }]))).toBeNull();
  });

  it('rejects duplicate recruit ids', () => {
    const one = build(base, 'A', [{ kind: 'zippy', id: 1, x: 0, y: yA }]);
    const dup: SetupDraft = { ...one, recruits: [...one.recruits, one.recruits[0]!], placements: [...one.placements, { unitId: 1, x: 4, y: yA, stance: 'balanced' }] };
    expect(validateDraft(base, map, 'A', dup)).not.toBeNull();
  });

  it('rejects recruits that are not fresh', () => {
    const one = build(base, 'A', [{ kind: 'zippy', id: 1, x: 0, y: yA }]);
    const r = one.recruits[0]!;
    const withRecruit = (rec: UnitRecord): SetupDraft => ({ ...one, recruits: [rec] });
    expect(validateDraft(base, map, 'A', withRecruit({ ...r, level: 2 }))).not.toBeNull();
    expect(validateDraft(base, map, 'A', withRecruit({ ...r, xp: 5 }))).not.toBeNull();
    expect(validateDraft(base, map, 'A', withRecruit({ ...r, wrecked: true }))).not.toBeNull();
    expect(validateDraft(base, map, 'A', withRecruit({ ...r, upgrades: [{ id: 'hp_up', stacks: 1 }] }))).not.toBeNull();
    expect(validateDraft(base, map, 'A', withRecruit({ ...r, stance: 'aggressive' }))).not.toBeNull();
    expect(validateDraft(base, map, 'A', withRecruit({ ...r, offer: { level: 2, ids: ['hp_up'] } }))).not.toBeNull();
    expect(validateDraft(base, map, 'A', withRecruit(r))).toBeNull();
  });

  it('rejects a recruit without a placement', () => {
    const one = build(base, 'A', [{ kind: 'zippy', id: 1, x: 0, y: yA }]);
    expect(validateDraft(base, map, 'A', { ...one, placements: [] })).not.toBeNull();
  });

  it('rejects a placement in the enemy half', () => {
    expect(validateDraft(base, map, 'A', { ...dA, placements: dA.placements.map((p, i) => (i === 0 ? { ...p, y: yB } : p)) })).not.toBeNull();
    expect(validateDraft(base, map, 'B', { ...dB, placements: dB.placements.map((p, i) => (i === 0 ? { ...p, y: 0 } : p)) })).not.toBeNull();
  });

  it('rejects overlapping placements', () => {
    const d = { ...dA, placements: dA.placements.map((p, i) => (i === 1 ? { ...p, x: 1, y: 1 } : p)) };
    expect(validateDraft(base, map, 'A', d)).not.toBeNull();
  });

  it('rejects spending over the deployment cap', () => {
    // stompy costs 5; the round 1 cap is 10.
    const specs: Spec[] = [
      { kind: 'stompy', id: 1, x: 0, y: yA },
      { kind: 'stompy', id: 3, x: 4, y: yA },
    ];
    expect(validateDraft(base, map, 'A', build(base, 'A', specs))).toBeNull();
    const d = build(base, 'A', specs);
    const over: SetupDraft = {
      ...d,
      recruits: [...d.recruits, recruit('stompy', 5)],
      placements: [...d.placements, { unitId: 5, x: 8, y: yA, stance: 'balanced' }],
    };
    expect(validateDraft(base, map, 'A', over)).not.toBeNull();
  });

  it('rejects a placement of an unknown unit id', () => {
    const d: SetupDraft = { ...dA, placements: [...dA.placements, { unitId: 99, x: 20, y: yA, stance: 'balanced' }] };
    expect(validateDraft(base, map, 'A', d)).not.toBeNull();
  });

  it('rejects a purchase for a unit with no offer', () => {
    const d: SetupDraft = { ...dA, purchases: [{ unitId: 1, upgradeId: 'hp_up' }] };
    expect(validateDraft(base, map, 'A', d)).not.toBeNull();
    expect(validateDraft(base, map, 'A', { ...emptyDraft('A'), discarded: [4] })).not.toBeNull();
  });

  it('does not depend on key order', () => {
    const shuffled = JSON.parse(JSON.stringify(dA, ['unitId', 'stance', 'y', 'x', 'side', 'purchases', 'discarded', 'recruits', 'placements', 'id', 'kind', 'name', 'level', 'xp', 'wrecked', 'kills', 'battles', 'upgrades', 'offer'])) as SetupDraft;
    expect(validateDraft(base, map, 'A', shuffled)).toBeNull();
  });
});

describe('validateDraft round 2', () => {
  function must(state: MatchState, action: MatchAction): MatchState {
    const r = reduce(state, action);
    if (!r.ok) throw new Error(`${action.type} refused: ${r.error}`);
    return r.state;
  }
  function playRound1(): MatchState {
    let s = fresh();
    for (const [side, specs] of [['A', specsA], ['B', specsB]] as const) {
      s = must(s, { type: 'beginSetup' });
      s = must(s, { type: 'updateDraft', draft: build(s, side, specs) });
      s = must(s, { type: 'ready' });
    }
    s = must(s, { type: 'startBattle' });
    s = must(s, { type: 'battleDone' });
    return must(s, { type: 'nextRound' });
  }

  const r2 = playRound1();

  it('is a handover base with garages', () => {
    expect(r2.phase).toBe('handover');
    expect(r2.round).toBe(2);
    expect(r2.players.A.garage.length).toBe(3);
    expect(r2.players.B.garage.length).toBe(3);
    expect(r2.nextUnitId).toBeGreaterThan(0);
  });

  it('accepts re-placing garage units and recruiting with parity ids', () => {
    for (const side of ['A', 'B'] as const) {
      const garage = r2.players[side].garage;
      const first = garage[0]!;
      const y = side === 'A' ? 0 : 30;
      const ctx = ctxOf(r2, side);
      const placed = ctx.player.garage.slice(0, 2);
      let d = emptyDraft(side);
      placed.forEach((u, i) => {
        const res = ctx.player.garage.length > 0 ? placeVia(ctx, d, u.id, i * 4, y) : d;
        d = res;
      });
      expect(validateDraft(r2, map, side, d)).toBeNull();
      const floor = Math.max(r2.nextUnitId, 20);
      const parityId = side === 'A' ? floor + 1 - (floor % 2 === 0 ? 0 : 1) + 0 : floor + (floor % 2 === 0 ? 0 : 1);
      const withRecruit = build(r2, side, [{ kind: 'zippy', id: parityId, x: 12, y }], d);
      expect(validateDraft(r2, map, side, withRecruit)).toBeNull();
      expect(first.id).toBeGreaterThan(0);
    }
  });

  it('accepts discarding a garage unit', () => {
    const victim = r2.players.A.garage[0]!;
    const d: SetupDraft = { ...emptyDraft('A'), discarded: [victim.id] };
    expect(validateDraft(r2, map, 'A', d)).toBeNull();
    expect(validateDraft(r2, map, 'A', { ...d, discarded: [victim.id, victim.id] })).not.toBeNull();
    expect(validateDraft(r2, map, 'A', { ...d, discarded: [9999] })).not.toBeNull();
  });

  it('accepts a legal purchase (offer set by hand if needed)', () => {
    const player = r2.players.A;
    let target = player.garage.find((u) => u.offer !== null);
    let base2 = r2;
    if (!target) {
      const u = player.garage[0]!;
      target = { ...u, level: 2, offer: { level: 2, ids: ['hp_up', 'speed_up'] } };
      const garage = player.garage.map((g) => (g.id === u.id ? target! : g));
      base2 = { ...r2, players: { ...r2.players, A: { ...player, garage } } };
    }
    const upgradeId = target.offer!.ids[0]!;
    const bought = buyUpgrade(ctxOf(base2, 'A'), emptyDraft('A'), target.id, upgradeId);
    expect(bought.ok).toBe(true);
    if (!bought.ok) return;
    expect(validateDraft(base2, map, 'A', bought.draft)).toBeNull();
    // A tampered purchase (an id that was not offered) is refused.
    const bad: SetupDraft = { ...bought.draft, purchases: [{ unitId: target.id, upgradeId: 'not_an_upgrade' }] };
    expect(validateDraft(base2, map, 'A', bad)).not.toBeNull();
    // Two purchases for one unit are refused.
    const twice: SetupDraft = { ...bought.draft, purchases: [...bought.draft.purchases, ...bought.draft.purchases] };
    expect(validateDraft(base2, map, 'A', twice)).not.toBeNull();
  });
});

function placeVia(ctx: SetupContext, d: SetupDraft, id: number, x: number, y: number): SetupDraft {
  const r = placeUnit(ctx, d, id, x, y);
  if (!r.ok) throw new Error(`place failed: ${r.error}`);
  return r.draft;
}
