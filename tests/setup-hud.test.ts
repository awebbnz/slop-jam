import { describe, expect, it } from 'vitest';
import {
  cardsSignature,
  formatCapLeft,
  formatSeconds,
  fraction,
  kindLabel,
  type SetupCard,
  type SetupHudModel,
} from '../src/ui/setup-hud';

const card = (key: string, over: Partial<SetupCard> = {}): SetupCard => ({
  key,
  kind: 'zippy',
  name: 'Zippy',
  level: 1,
  xp: 0,
  cost: 3,
  wrecked: false,
  deployed: false,
  affordable: true,
  discardable: false,
  stats: { hp: 0.5, damage: 0.5, range: 0.5, speed: 0.5 },
  ...over,
});

const model = (over: Partial<SetupHudModel> = {}): SetupHudModel => ({
  round: 1,
  side: 'A',
  playerName: 'Orange',
  opponentName: 'Teal',
  supply: 30,
  opponentSupply: 30,
  spent: 3,
  cap: 10,
  left: 7,
  deployed: 1,
  deployLimit: 12,
  garageCount: 1,
  garageSize: 20,
  garage: [card('g:1')],
  tray: [card('t:zippy')],
  selectedKey: null,
  selectedUnit: null,
  nextStance: 'balanced',
  canReady: true,
  canUndo: false,
  canRepeatLast: false,
  timeLeft: null,
  timeTotal: null,
  message: '',
  ...over,
});

describe('setup-hud helpers', () => {
  it('kindLabel capitalises', () => {
    expect(kindLabel('zippy')).toBe('Zippy');
    expect(kindLabel('stompy')).toBe('Stompy');
  });
  it('formatCapLeft', () => {
    expect(formatCapLeft(7, 10)).toBe('7 / 10');
    expect(formatCapLeft(-2, 10)).toBe('0 / 10');
  });
  it('fraction clamps and survives bad input', () => {
    expect(fraction(5, 10)).toBe(0.5);
    expect(fraction(20, 10)).toBe(1);
    expect(fraction(-1, 10)).toBe(0);
    expect(fraction(1, 0)).toBe(0);
    expect(fraction(NaN, 10)).toBe(0);
  });
  it('formatSeconds rounds up and clamps', () => {
    expect(formatSeconds(29.2)).toBe('30');
    expect(formatSeconds(0)).toBe('0');
    expect(formatSeconds(-3)).toBe('0');
    expect(formatSeconds(NaN)).toBe('0');
  });
});

describe('cardsSignature', () => {
  it('is stable for equal models and ignores top-bar fields', () => {
    expect(cardsSignature(model())).toBe(cardsSignature(model({ supply: 5, timeLeft: 9, message: 'hi' })));
  });
  it('changes with selection, cards and side', () => {
    const base = cardsSignature(model());
    expect(cardsSignature(model({ selectedKey: 'g:1' }))).not.toBe(base);
    expect(cardsSignature(model({ garage: [card('g:1', { level: 2 })] }))).not.toBe(base);
    expect(cardsSignature(model({ garage: [card('g:1', { affordable: false })] }))).not.toBe(base);
    expect(cardsSignature(model({ side: 'B' }))).not.toBe(base);
    expect(cardsSignature(model({ garage: [] }))).not.toBe(base);
  });
});
