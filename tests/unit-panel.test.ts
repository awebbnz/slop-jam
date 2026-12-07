import { describe, expect, it } from 'vitest';
import { buildUnitPanel } from '../src/app/unit-panel';
import { buyUpgrade, emptyDraft, placeUnit } from '../src/game/rules';
import { generateTerrain } from '../src/sim/terrain';
import type { PlayerState, UnitRecord } from '../src/game/types';

function unit(over: Partial<UnitRecord> & { id: number; kind: UnitRecord['kind'] }): UnitRecord {
  return { name: 'Biscuit', level: 1, xp: 0, wrecked: false, stance: 'balanced', kills: 0, battles: 0, upgrades: [], offer: null, ...over };
}
function player(garage: UnitRecord[], supply = 30): PlayerState {
  return { side: 'A', name: 'Ann', supply, garage, roundsWon: 0, lastPlacements: [] };
}
const map = generateTerrain(1);
const OFFER = { level: 2, ids: ['hp_up', 'lead', 'faster_shells'] };

describe('buildUnitPanel', () => {
  it('returns null for an unknown unit', () => {
    expect(buildUnitPanel(player([unit({ id: 1, kind: 'boomer' })]), emptyDraft('A'), 99)).toBeNull();
  });

  it('shows a recruit with no offer and a level hint', () => {
    const draft = { ...emptyDraft('A'), recruits: [unit({ id: 5, kind: 'pip', name: 'Pip' })] };
    const p = buildUnitPanel(player([]), draft, 5)!;
    expect(p.offer).toEqual([]);
    expect(p.offerLevel).toBeNull();
    expect(p.hint).toBe('Level 2 at 40 XP unlocks an upgrade offer.');
    expect(p.maxLevel).toBe(3);
    expect(p.nextLevelXp).toBe(40);
    expect(p.levelXp).toBe(0);
  });

  it('lists the offer with prices, ranks and states', () => {
    const b = unit({ id: 1, kind: 'boomer', level: 2, xp: 50, kills: 2, offer: OFFER, upgrades: [{ id: 'lead', stacks: 1 }] });
    const p = buildUnitPanel(player([b]), emptyDraft('A'), 1)!;
    expect(p.hint).toBe('Buy one now or save it for a later round.');
    expect(p.offerLevel).toBe(2);
    expect(p.owned.map((o) => o.name)).toEqual(['Lead I']);
    expect(p.offer.map((o) => [o.id, o.state, o.price, o.rank, o.maxRank])).toEqual([
      ['hp_up', 'buy', 2, 1, 1],
      ['lead', 'buy', 4, 2, 3],
      ['faster_shells', 'buy', 3, 1, 1],
    ]);
    expect(p.levelXp).toBe(40);
    expect(p.nextLevelXp).toBe(120);
    expect(p.kills).toBe(2);
  });

  it('marks cards poor when supply is short', () => {
    const b = unit({ id: 1, kind: 'boomer', level: 2, offer: OFFER });
    const p = buildUnitPanel(player([b], 2), emptyDraft('A'), 1)!;
    expect(p.offer.map((o) => o.state)).toEqual(['buy', 'buy', 'poor']);
    const fs = p.offer.find((o) => o.id === 'faster_shells')!;
    expect(fs.state).toBe('poor');
    expect(fs.reason).toBe('Need 3 supply');
  });

  it('marks excluded cards blocked with a reason', () => {
    const b = unit({ id: 1, kind: 'bruno', level: 2, upgrades: [{ id: 'homing', stacks: 1 }], offer: { level: 2, ids: ['lead', 'hp_up'] } });
    const p = buildUnitPanel(player([b]), emptyDraft('A'), 1)!;
    expect(p.offer[0]).toMatchObject({ id: 'lead', state: 'blocked', reason: 'Can’t combine with Homing' });
    expect(p.offer[1]!.state).toBe('buy');
  });

  it('after a purchase: bought and locked, owned includes it, hint changes', () => {
    const b = unit({ id: 1, kind: 'boomer', level: 2, offer: OFFER });
    const pl = player([b]);
    const r = buyUpgrade({ map, round: 1, player: pl }, emptyDraft('A'), 1, 'hp_up');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const p = buildUnitPanel(pl, r.draft, 1)!;
    expect(p.offer.map((o) => o.state)).toEqual(['bought', 'locked', 'locked']);
    expect(p.owned.map((o) => o.name)).toEqual(['Reinforced Hull']);
    expect(p.hint).toBe('Paid when the battle starts. Undo to choose another.');
    expect(p.offerLevel).toBe(2);
  });

  it('puts the title in the name and shows max level', () => {
    const b = unit({ id: 1, kind: 'pip', name: 'Pip', level: 3, xp: 200, kills: 12 });
    const p = buildUnitPanel(player([b]), emptyDraft('A'), 1)!;
    expect(p.name).toBe('Pip the Legend');
    expect(p.nextLevelXp).toBeNull();
    expect(p.hint).toBe('Max level');
  });

  it('works for a placed unit', () => {
    const b = unit({ id: 1, kind: 'boomer' });
    const pl = player([b]);
    const r = placeUnit({ map, round: 1, player: pl }, emptyDraft('A'), 1, 10, 2, 'balanced');
    expect(r.ok).toBe(true);
    if (r.ok) expect(buildUnitPanel(pl, r.draft, 1)).not.toBeNull();
  });
});
