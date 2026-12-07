import { describe, expect, it } from 'vitest';
import {
  formatSupplyLine,
  matchEndHeadline,
  matchEndReason,
  parseSeed,
  roundBanner,
  timerLabel,
  type MatchEndInfo,
} from '../src/ui/screens';
import type { RoundSummary } from '../src/game/types';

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
      topUnit: null,
    };
    expect(matchEndHeadline(base)).toBe('Ann wins the match!');
    expect(matchEndReason(base)).toBe('Bo ran out of supply');
    const maxed: MatchEndInfo = { ...base, reason: 'maxRounds' };
    expect(matchEndReason(maxed)).toBe('Round limit reached: most supply wins');
    expect(matchEndHeadline({ ...base, winner: 'draw' })).toBe("It's a draw!");
  });
});
