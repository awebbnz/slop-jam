import { describe, expect, it } from 'vitest';
import {
  cardsSignature,
  panelSignature,
  romanRank,
  portraitInner,
  type UnitPanelModel,
  type UpgradeCardModel,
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
  title: null,
  offer: 'none',
  upgrades: 0,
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
  supplyLeft: 21,
  unitPanel: null,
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
    expect(cardsSignature(model({ garage: [card('g:1', { title: 'the Brave' })] }))).not.toBe(base);
    expect(cardsSignature(model({ garage: [card('g:1', { offer: 'available' })] }))).not.toBe(base);
    expect(cardsSignature(model({ garage: [card('g:1', { upgrades: 2 })] }))).not.toBe(base);
    expect(cardsSignature(model({ side: 'B' }))).not.toBe(base);
    expect(cardsSignature(model({ garage: [] }))).not.toBe(base);
  });
});

const panel = (over: Partial<UnitPanelModel> = {}): UnitPanelModel => ({
  unitId: 1,
  kind: 'zippy',
  name: 'Pip the Brave',
  level: 2,
  maxLevel: 3,
  xp: 5,
  nextLevelXp: 10,
  levelXp: 3,
  wrecked: false,
  kills: 2,
  owned: [{ name: 'Lead II', text: 'Aim ahead', tier: 'common' }],
  offer: [
    { id: 'a', name: 'Armor', text: 'More HP', tier: 'common', rank: 1, maxRank: 1, price: 3, state: 'buy', reason: '' },
  ],
  offerLevel: 2,
  hint: 'Buy one now',
  ...over,
});

describe('panelSignature', () => {
  it('null differs from a panel, equal models match', () => {
    expect(panelSignature(null)).not.toBe(panelSignature(panel()));
    expect(panelSignature(panel())).toBe(panelSignature(panel()));
  });
  it('changes with anything rendered', () => {
    const base = panelSignature(panel());
    const o = panel().offer[0] as UpgradeCardModel;
    expect(panelSignature(panel({ offer: [{ ...o, state: 'bought' }] }))).not.toBe(base);
    expect(panelSignature(panel({ offer: [{ ...o, price: 4 }] }))).not.toBe(base);
    expect(panelSignature(panel({ offer: [{ ...o, reason: 'Not enough supply' }] }))).not.toBe(base);
    expect(panelSignature(panel({ owned: [] }))).not.toBe(base);
    expect(panelSignature(panel({ xp: 6 }))).not.toBe(base);
    expect(panelSignature(panel({ hint: 'x' }))).not.toBe(base);
    expect(panelSignature(panel({ wrecked: true }))).not.toBe(base);
  });
});

describe('romanRank', () => {
  it('maps 1..3 and falls back', () => {
    expect(romanRank(1)).toBe('I');
    expect(romanRank(2)).toBe('II');
    expect(romanRank(3)).toBe('III');
    expect(romanRank(4)).toBe('4');
  });
});

describe('portraitInner', () => {
  it('falls back to the kind letter without a portrait function or on an empty url', () => {
    expect(portraitInner('zippy', 'A', false)).toBe('Z');
    expect(portraitInner('zippy', 'A', false, () => '')).toBe('Z');
  });
  it('renders an img with the portrait for the kind, side and wrecked state', () => {
    const calls: string[] = [];
    const html = portraitInner('bruno', 'B', true, (k, s, w) => {
      calls.push(`${k}/${s}/${w}`);
      return 'data:image/png;base64,AAA';
    });
    expect(calls).toEqual(['bruno/B/true']);
    expect(html).toContain('<img src="data:image/png;base64,AAA"');
    expect(html).toContain('alt="Bruno"');
  });
});
