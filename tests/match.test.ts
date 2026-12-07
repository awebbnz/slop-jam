import { describe, expect, it } from 'vitest';
import { ECONOMY } from '../src/data/economy';
import { allocateUnitId, battleResult, deserializeMatch, newMatch, reduce, resumeMatch, serializeMatch } from '../src/game/match';
import type { MatchAction } from '../src/game/match';
import { buyUpgrade, canReady, emptyDraft, pickName, recruitAndPlace, repeatLastPlacements } from '../src/game/rules';
import type { SetupContext } from '../src/game/rules';
import { SAVE_VERSION } from '../src/game/types';
import type { MatchState, Phase, SetupDraft } from '../src/game/types';
import { generateTerrain } from '../src/sim/terrain';
import type { Side, UnitKind } from '../src/sim/types';

const SEED = 12345;
const settings = { setupSeconds: 0 };
const fresh = (seed = SEED) => newMatch({ seed, names: { A: 'Ann', B: 'Bob' }, settings });

function deepFreeze<T>(o: T): T {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const v of Object.values(o as object)) deepFreeze(v);
  }
  return o;
}

function must(state: MatchState, action: MatchAction): MatchState {
  const r = reduce(state, action);
  if (!r.ok) throw new Error(`action ${action.type} refused: ${r.error}`);
  return r.state;
}

/** Recruit and place units for the active side (garage units first via repeat-last), rows of its half. */
function fillDraft(state: MatchState, kinds: readonly UnitKind[], maxUnits = 99): MatchState {
  const side = state.activeSide as Side;
  const map = generateTerrain(state.seed);
  let s = state;
  const ctx = (st: MatchState): SetupContext => ({ map, round: st.round, player: st.players[side] });
  let draft: SetupDraft = repeatLastPlacements(ctx(s), s.drafts[side] ?? emptyDraft(side));
  const y0 = side === 'A' ? 0 : map.height / 2;
  let i = 0;
  for (let y = y0; y + 1 <= y0 + map.height / 2 - 1 && draft.placements.length < maxUnits; y += 2) {
    for (let x = 0; x + 1 < map.width && draft.placements.length < maxUnits; x += 2) {
      const kind = kinds[i % kinds.length]!;
      const alloc = allocateUnitId(s);
      const used = [...s.players.A.garage, ...s.players.B.garage, ...draft.recruits].map((u) => u.name);
      const name = pickName(s.seed, alloc.id, used);
      const res = recruitAndPlace(ctx(s), draft, kind, alloc.id, name, x, y);
      if (!res.ok) continue;
      draft = res.draft;
      s = alloc.state;
      i++;
    }
  }
  return must(s, { type: 'updateDraft', draft });
}

function playSetup(state: MatchState, kinds: readonly UnitKind[], maxUnits?: number): MatchState {
  let s = must(state, { type: 'beginSetup' });
  s = fillDraft(s, kinds, maxUnits);
  return s;
}

function readySetup(state: MatchState): MatchState {
  const draft = state.drafts[state.activeSide as Side]!;
  return must(state, { type: 'ready', auto: canReady(draft) !== null });
}

function playRoundSetups(state: MatchState, kinds: readonly UnitKind[], maxUnits?: number): MatchState {
  let s = readySetup(playSetup(state, kinds, maxUnits));
  s = readySetup(playSetup(s, kinds, maxUnits));
  return s;
}

describe('newMatch', () => {
  it('has the documented defaults', () => {
    const s = fresh();
    expect(s.version).toBe(SAVE_VERSION);
    expect(s.seed).toBe(SEED);
    expect(s.round).toBe(1);
    expect(s.phase).toBe('handover');
    expect(s.firstSide).toBe('A');
    expect(s.activeSide).toBe('A');
    expect(s.drafts).toEqual({ A: null, B: null });
    expect(s.nextUnitId).toBe(1);
    expect(s.battle).toBeNull();
    expect(s.lastRound).toBeNull();
    expect(s.history).toEqual([]);
    expect(s.matchWinner).toBeNull();
    expect(s.matchEndReason).toBeNull();
    for (const side of ['A', 'B'] as const) {
      expect(s.players[side]).toEqual({
        side,
        name: side === 'A' ? 'Ann' : 'Bob',
        supply: ECONOMY.startingSupply,
        garage: [],
        roundsWon: 0,
        lastPlacements: [],
      });
    }
  });

  it('cleans names and the seed', () => {
    const s = newMatch({ seed: -1, names: { A: '   ', B: '  abcdefghijklmnopqrstuvwxyz ' }, settings });
    expect(s.seed).toBe(0xffffffff);
    expect(s.players.A.name).toBe('Player A');
    expect(s.players.B.name).toBe('abcdefghijklmnop');
    expect(newMatch({ seed: 1, names: { A: '', B: '' }, settings }).players.B.name).toBe('Player B');
  });
});

describe('reduce phase gating', () => {
  // Build one state per phase.
  const states: Record<Phase, MatchState> = (() => {
    const handover = fresh();
    const setup = playSetup(handover, ['zippy'], 2);
    const afterA = readySetup(setup);
    const bSetup = playSetup(afterA, ['zippy'], 2);
    const battleReady = readySetup(bSetup);
    const battle = must(battleReady, { type: 'startBattle' });
    const results = must(battle, { type: 'battleDone' });
    const matchEnd: MatchState = { ...results, phase: 'matchEnd', matchWinner: 'A', matchEndReason: 'supply' };
    return { handover, setup, battleReady, battle, results, matchEnd };
  })();

  const actions: Record<string, { action: MatchAction; allowed: Phase[] }> = {
    beginSetup: { action: { type: 'beginSetup' }, allowed: ['handover'] },
    updateDraft: { action: { type: 'updateDraft', draft: emptyDraft('A') }, allowed: ['setup'] },
    ready: { action: { type: 'ready', auto: true }, allowed: ['setup'] },
    startBattle: { action: { type: 'startBattle' }, allowed: ['battleReady'] },
    battleDone: { action: { type: 'battleDone' }, allowed: ['battle'] },
    watchAgain: { action: { type: 'watchAgain' }, allowed: ['results'] },
    nextRound: { action: { type: 'nextRound' }, allowed: ['results'] },
  };

  for (const [name, { action, allowed }] of Object.entries(actions)) {
    for (const phase of Object.keys(states) as Phase[]) {
      if (allowed.includes(phase)) continue;
      it(`${name} is refused in ${phase}`, () => {
        const s = states[phase];
        const before = JSON.stringify(s);
        const r = reduce(deepFreeze(JSON.parse(before) as MatchState), action);
        expect(r.ok).toBe(false);
        if (!r.ok) {
          expect(r.error.length).toBeGreaterThan(0);
          expect(JSON.stringify(r.state)).toBe(before);
        }
      });
    }
  }

  it('updateDraft refuses a draft for the other side', () => {
    const r = reduce(states.setup, { type: 'updateDraft', draft: emptyDraft('B') });
    expect(r.ok).toBe(false);
    expect(r.state).toBe(states.setup);
  });

  it('allocateUnitId throws outside setup and counts up inside', () => {
    expect(() => allocateUnitId(states.handover)).toThrow();
    expect(() => allocateUnitId(states.results)).toThrow();
    const a = allocateUnitId(states.setup);
    expect(a.id).toBe(states.setup.nextUnitId);
    expect(a.state.nextUnitId).toBe(states.setup.nextUnitId + 1);
  });
});

describe('a full round', () => {
  it('runs setup, handover, battle, results and into round 2', () => {
    deepFreeze(fresh());
    let s = fresh();
    s = must(s, { type: 'beginSetup' });
    expect(s.phase).toBe('setup');
    expect(s.drafts.A).toEqual(emptyDraft('A'));
    s = fillDraft(s, ['pip', 'zippy', 'bruno']);
    expect(s.drafts.A!.placements.length).toBeGreaterThan(0);
    s = must(s, { type: 'ready' });
    expect(s.phase).toBe('handover');
    expect(s.activeSide).toBe('B');
    expect(s.battle).toBeNull();

    s = must(s, { type: 'beginSetup' });
    expect(s.drafts.A).not.toBeNull();
    s = fillDraft(s, ['bruno', 'pip']);
    const before = s;
    s = must(s, { type: 'ready' });
    expect(s.phase).toBe('battleReady');
    expect(s.activeSide).toBeNull();
    expect(s.battle).not.toBeNull();
    expect(s.lastRound).not.toBeNull();
    expect(s.history).toHaveLength(1);
    expect(s.history[0]).toBe(s.lastRound);
    expect(s.drafts.A).not.toBeNull();
    expect(s.drafts.B).not.toBeNull();
    for (const side of ['A', 'B'] as const) {
      expect(s.players[side].supply).toBe(s.lastRound!.sides[side].supplyAfter);
      // The supply moved by exactly the round line (spend and income can cancel out, S8b).
      const l = s.lastRound!.sides[side];
      expect(l.supplyBefore).toBe(before.players[side].supply);
      expect(l.supplyAfter).toBe(Math.max(0, l.supplyBefore - l.spent - l.upgrades + l.income - l.damage));
      expect(l.spent).toBeGreaterThan(0);
      expect(s.players[side].garage.length).toBeGreaterThan(0);
    }

    s = must(s, { type: 'startBattle' });
    expect(s.phase).toBe('battle');
    s = must(s, { type: 'battleDone' });
    expect(s.phase).toBe('results');
    s = must(s, { type: 'watchAgain' });
    expect(s.phase).toBe('battle');
    s = must(s, { type: 'battleDone' });
    s = must(s, { type: 'nextRound' });
    expect(s.phase).toBe('handover');
    expect(s.round).toBe(2);
    expect(s.firstSide).toBe('B');
    expect(s.activeSide).toBe('B');
    expect(s.drafts).toEqual({ A: null, B: null });
    expect(s.battle).toBeNull();
    expect(s.lastRound).not.toBeNull();
    expect(s.history).toHaveLength(1);
  });

  it('refuses a manual ready with no units but accepts an auto ready', () => {
    let s = must(fresh(), { type: 'beginSetup' });
    const r = reduce(s, { type: 'ready' });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toBe('no-units');
    s = must(s, { type: 'ready', auto: true });
    expect(s.phase).toBe('handover');
    s = must(s, { type: 'beginSetup' });
    s = fillDraft(s, ['bruno'], 1);
    s = must(s, { type: 'ready' });
    expect(s.phase).toBe('battleReady');
    expect(s.lastRound!.winner).toBe('B');
    expect(s.lastRound!.sides.A.fielded).toBe(0);
  });

  it('an empty side loses even when both go auto with nothing', () => {
    let s = must(fresh(), { type: 'beginSetup' });
    s = must(s, { type: 'ready', auto: true });
    s = must(s, { type: 'beginSetup' });
    s = must(s, { type: 'ready', auto: true });
    expect(s.phase).toBe('battleReady');
    expect(s.history).toHaveLength(1);
  });

  it('never mutates its input', () => {
    let s = deepFreeze(fresh());
    s = deepFreeze(must(s, { type: 'beginSetup' }));
    s = deepFreeze(fillDraft(s, ['pip', 'bruno']));
    s = deepFreeze(must(s, { type: 'ready' }));
    s = deepFreeze(must(s, { type: 'beginSetup' }));
    s = deepFreeze(fillDraft(s, ['zippy']));
    s = deepFreeze(must(s, { type: 'ready' }));
    s = deepFreeze(must(s, { type: 'startBattle' }));
    s = deepFreeze(must(s, { type: 'battleDone' }));
    s = deepFreeze(must(s, { type: 'watchAgain' }));
    s = deepFreeze(must(s, { type: 'battleDone' }));
    s = deepFreeze(must(s, { type: 'nextRound' }));
    expect(s.round).toBe(2);
    expect(() => battleResult(deepFreeze(fresh()))).toThrow();
  });
});

describe('battleResult', () => {
  it('matches the summary used in ready and is deterministic', () => {
    let s = playRoundSetups(fresh(777), ['pip', 'zippy', 'bruno']);
    const r1 = battleResult(s);
    const r2 = battleResult(s);
    expect(r2).toBe(r1);
    expect(r1.winner).toBe(s.lastRound!.winner);
    expect(r1.ticks).toBe(s.lastRound!.ticks);
    expect(r1.endReason).toBe(s.lastRound!.endReason);
    // A structurally equal but distinct battle object re-simulates to the same result.
    const clone = JSON.parse(JSON.stringify(s)) as MatchState;
    const r3 = battleResult(clone);
    expect(r3).not.toBe(r1);
    expect(r3.finalHash).toBe(r1.finalHash);
    expect(r3.winner).toBe(r1.winner);
    expect(r3.ticks).toBe(r1.ticks);
    s = must(s, { type: 'startBattle' });
    expect(battleResult(s).finalHash).toBe(r1.finalHash);
  });
});

describe('save and resume', () => {
  const phases = (() => {
    const out: MatchState[] = [];
    let s = fresh(99);
    out.push(s);
    s = must(s, { type: 'beginSetup' });
    out.push(s);
    s = fillDraft(s, ['pip', 'bruno']);
    out.push(s);
    s = must(s, { type: 'ready' });
    out.push(s);
    s = playSetup(s, ['zippy']);
    s = must(s, { type: 'ready' });
    out.push(s);
    s = must(s, { type: 'startBattle' });
    out.push(s);
    s = must(s, { type: 'battleDone' });
    out.push(s);
    s = must(s, { type: 'nextRound' });
    out.push(s);
    return out;
  })();

  it('round trips', () => {
    expect(new Set(phases.map((p) => p.phase)).size).toBeGreaterThanOrEqual(5);
    for (const s of phases) {
      const back = deserializeMatch(serializeMatch(s));
      expect(back).toEqual(s);
    }
  });

  it('rejects garbage, wrong versions and missing fields', () => {
    const good = JSON.parse(serializeMatch(phases[0]!)) as Record<string, unknown>;
    const bad = (patch: Record<string, unknown>) => deserializeMatch(JSON.stringify({ ...good, ...patch }));
    expect(deserializeMatch('not json')).toBeNull();
    expect(deserializeMatch('')).toBeNull();
    expect(deserializeMatch('null')).toBeNull();
    expect(deserializeMatch('42')).toBeNull();
    expect(deserializeMatch('[]')).toBeNull();
    expect(deserializeMatch('{}')).toBeNull();
    expect(bad({ version: SAVE_VERSION + 1 })).toBeNull();
    expect(bad({ seed: 1.5 })).toBeNull();
    expect(bad({ seed: 'x' })).toBeNull();
    expect(bad({ round: 0 })).toBeNull();
    expect(bad({ round: undefined })).toBeNull();
    expect(bad({ phase: 'nope' })).toBeNull();
    expect(bad({ players: undefined })).toBeNull();
    expect(bad({ players: { A: good.players && (good.players as Record<string, unknown>).A } })).toBeNull();
    const pl = good.players as Record<string, Record<string, unknown>>;
    expect(bad({ players: { A: { ...pl.A, supply: 1.5 }, B: pl.B } })).toBeNull();
    expect(bad({ players: { A: { ...pl.A, garage: null }, B: pl.B } })).toBeNull();
    expect(bad({ drafts: null })).toBeNull();
    expect(bad({ nextUnitId: 'x' })).toBeNull();
    expect(bad({})).not.toBeNull();
  });

  it('resumeMatch sends setup back to its handover and leaves other phases alone', () => {
    const setup = phases[2]!;
    expect(setup.phase).toBe('setup');
    const r = resumeMatch(setup);
    expect(r.phase).toBe('handover');
    expect(r.activeSide).toBe(setup.activeSide);
    expect(r.drafts).toEqual(setup.drafts);
    expect(setup.phase).toBe('setup');
    for (const s of phases) {
      if (s.phase !== 'setup') expect(resumeMatch(s)).toBe(s);
    }
  });
});

describe('a whole scripted match', () => {
  it('plays to matchEnd', () => {
    let s = fresh(2024);
    const kinds: UnitKind[] = ['bruno', 'zippy', 'pip'];
    const log: string[] = [];
    let guard = 0;
    while (s.phase !== 'matchEnd' && guard++ < 12) {
      s = playRoundSetups(s, kinds);
      s = must(s, { type: 'startBattle' });
      s = must(s, { type: 'battleDone' });
      log.push(`r${s.round}:${s.lastRound!.winner}/${s.lastRound!.endReason} A${s.players.A.supply} B${s.players.B.supply}`);
      s = must(s, { type: 'nextRound' });
      expect(s.round).toBeLessThanOrEqual(ECONOMY.maxRounds);
    }
    expect(s.phase).toBe('matchEnd');
    expect(s.matchEndReason === 'supply' || s.matchEndReason === 'maxRounds').toBe(true);
    expect(s.matchWinner).not.toBeNull();
    expect(s.round).toBeLessThanOrEqual(ECONOMY.maxRounds);
    expect(s.history.length).toBe(s.round);
    // Terminal phase accepts nothing further.
    expect(reduce(s, { type: 'nextRound' }).ok).toBe(false);
    console.log(`scripted match: ${log.join(' | ')} => ${s.matchWinner} by ${s.matchEndReason} in ${s.round} rounds`);
  }, 60000);
});

describe('upgrade purchase in a match flow', () => {
  it('a unit with an offer buys during setup and the upgrade reaches the battle', () => {
    let s = readySetup(playSetup(fresh(), ['bruno'], 2));
    s = readySetup(playSetup(s, ['bruno'], 2));
    // Give A's first unit an offer by editing the state (offers normally come from level-ups).
    const rec0 = s.players.A.garage[0]!;
    const withOffer = { ...rec0, level: 2, offer: { level: 2, ids: ['lead', 'hp_up'] } };
    s = { ...s, players: { ...s.players, A: { ...s.players.A, garage: s.players.A.garage.map((u) => (u.id === rec0.id ? withOffer : u)) } } };
    s = must(s, { type: 'startBattle' });
    s = must(s, { type: 'battleDone' });
    s = must(s, { type: 'nextRound' });
    // round 2: B first
    s = readySetup(playSetup(s, ['bruno'], 2));
    s = must(s, { type: 'beginSetup' });
    const map = generateTerrain(s.seed);
    const ctx: SetupContext = { map, round: s.round, player: s.players.A };
    let draft: SetupDraft = repeatLastPlacements(ctx, s.drafts.A ?? emptyDraft('A'));
    const bought = buyUpgrade(ctx, draft, rec0.id, 'hp_up');
    expect(bought.ok).toBe(true);
    if (!bought.ok) return;
    draft = bought.draft;
    s = must(s, { type: 'updateDraft', draft });
    s = readySetup(s);
    expect(s.phase).toBe('battleReady');
    const simIdx = s.battle!.recordIds.indexOf(rec0.id);
    expect(simIdx).toBeGreaterThanOrEqual(0);
    expect(s.battle!.units[simIdx]!.effects.some((e) => e.id === 'hp_up')).toBe(true);
    const after = s.players.A.garage.find((u) => u.id === rec0.id)!;
    expect(after.upgrades.some((u) => u.id === 'hp_up')).toBe(true);
    expect(s.lastRound!.sides.A.upgrades).toBeGreaterThan(0);
  });
});
