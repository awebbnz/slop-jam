import { describe, expect, it } from 'vitest';
import {
  damageDealt,
  formatSupplyLine,
  matchEndHeadline,
  matchEndReason,
  parseSeed,
  roundBanner,
  roundChip,
  timerLabel,
  unitsLost,
  type MatchEndInfo,
} from '../src/ui/screens';
import type { RoundSummary, UnitRoundLine } from '../src/game/types';

const names = { A: 'Ann', B: 'Bo' } as const;
const line = { supplyBefore: 30, spent: 12, upgrades: 0, income: 8, damage: 3, supplyAfter: 23, fielded: 4, survivors: 2 };

function summary(winner: RoundSummary['winner'], endReason: RoundSummary['endReason']): RoundSummary {
  return { round: 1, winner, endReason, ticks: 100, sides: { A: line, B: line }, units: [], mvp: null };
}

describe('roundBanner', () => {
  it('names the winner', () => {
    expect(roundBanner(summary('A', 'eliminated'), names)).toBe('Ann wins the round!');
    expect(roundBanner(summary('B', 'eliminated'), names)).toBe('Bo wins the round!');
  });
  it('handles draws and timeouts', () => {
    expect(roundBanner(summary('draw', 'eliminated'), names)).toBe('Draw!');
    expect(roundBanner(summary('A', 'timeout'), names)).toBe('Ann wins the round! (time up)');
    expect(roundBanner(summary('draw', 'timeout'), names)).toBe('Draw! (time up)');
  });
});

describe('parseSeed', () => {
  it('parses numbers and clamps to uint32', () => {
    expect(parseSeed('42')).toBe(42);
    expect(parseSeed(' 7 ')).toBe(7);
    expect(parseSeed('-5')).toBe(5);
    expect(parseSeed('3.9')).toBe(3);
    expect(parseSeed('4294967296')).toBe(0);
    expect(parseSeed('4294967295')).toBe(4294967295);
  });
  it('rejects non-numeric input', () => {
    expect(parseSeed('')).toBeNull();
    expect(parseSeed('abc')).toBeNull();
    expect(parseSeed('Infinity')).toBeNull();
  });
});

describe('formatters', () => {
  it('formats the supply line', () => {
    expect(formatSupplyLine(line)).toBe('30 - 12 spent + 8 income - 3 damage = 23');
  });
  it('includes the upgrade spend when there is one', () => {
    expect(formatSupplyLine({ ...line, spent: 9, upgrades: 4, supplyAfter: 22 })).toBe('30 - 9 spent - 4 upgrades + 8 income - 3 damage = 22');
    const old = { ...line } as Partial<typeof line>;
    delete old.upgrades;
    expect(formatSupplyLine(old as typeof line)).toBe('30 - 12 spent + 8 income - 3 damage = 23');
  });
  it('labels timer choices', () => {
    expect(timerLabel(0)).toBe('Off');
    expect(timerLabel(60)).toBe('60 s');
  });
  it('describes match end', () => {
    const base: MatchEndInfo = {
      winner: 'A',
      reason: 'supply',
      names,
      rounds: 5,
      roundsWon: { A: 3, B: 2 },
      supply: { A: 10, B: 0 },
      kills: { A: 8, B: 6 },
      topUnits: [],
      history: [],
    };
    expect(matchEndHeadline(base)).toBe('Ann wins the match!');
    expect(matchEndReason(base)).toBe('Bo ran out of supply');
    const maxed: MatchEndInfo = { ...base, reason: 'maxRounds' };
    expect(matchEndReason(maxed)).toBe('Round limit reached: most supply wins');
    expect(matchEndHeadline({ ...base, winner: 'draw' })).toBe("It's a draw!");
  });
});

describe('history helpers', () => {
  const unit = (side: 'A' | 'B', damage: number): UnitRoundLine => ({
    unitId: 1, side, kind: 'zippy', name: 'Z', survived: true, kills: 0, damage, xpGained: 0,
    levelBefore: 1, levelAfter: 1, wrecked: false, title: null, newTitle: false,
  });
  const round = (n: number, ticks: number, a: [number, number], b: [number, number], units: UnitRoundLine[]): RoundSummary => ({
    round: n, winner: 'A', endReason: 'eliminated', ticks,
    sides: { A: { ...line, fielded: a[0], survivors: a[1] }, B: { ...line, fielded: b[0], survivors: b[1] } },
    units, mvp: null,
  });
  const history = [
    round(1, 410, [4, 3], [5, 0], [unit('A', 10), unit('B', 3)]),
    round(2, 1000, [3, 3], [2, 1], [unit('A', 5), unit('B', 0), unit('A', 1)]),
  ];
  it('rounds the battle length to seconds', () => {
    expect(roundChip(history[0] as RoundSummary)).toEqual({ round: 1, winner: 'A', seconds: 21 });
    expect(roundChip(history[1] as RoundSummary).seconds).toBe(50);
  });
  it('sums units lost and damage dealt per side', () => {
    expect(unitsLost(history, 'A')).toBe(1);
    expect(unitsLost(history, 'B')).toBe(6);
    expect(damageDealt(history, 'A')).toBe(16);
    expect(damageDealt(history, 'B')).toBe(3);
    expect(unitsLost([], 'A')).toBe(0);
  });
});
