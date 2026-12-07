import { describe, expect, it } from 'vitest';
import { DEFAULT_RULES } from '../src/sim/rules';
import { computeStats } from '../src/sim/effects';
import { chooseHealTarget, chooseTarget, nearestAlly } from '../src/sim/targeting';
import type { HeightMap, Side, UnitKind, UnitState } from '../src/sim/types';

const map: HeightMap = { width: 36, height: 24, heights: new Int8Array(36 * 24) };
const rules = DEFAULT_RULES;

function mk(id: number, side: Side, kind: UnitKind, x: number, y: number): UnitState {
  const stats = computeStats(rules.units[kind], [], rules);
  return {
    id, side, kind, stance: 'balanced', x, y, homeX: x, homeY: y, facing: 0, toX: x, toY: y,
    moveCost: 0, moveProgress: 0, hp: stats.maxHp, alive: true, killerId: 0, targetId: 0,
    repathAt: 0, plant: 0, primaryReadyAt: 0, secondaryReadyAt: 0, shield: stats.shield,
    healTargetId: 0, kills: 0, xp: 0, pendingXp: [], stats, effects: [],
  };
}

/** units sorted by id; visible all 1 unless `hidden` ids given. */
function vis(units: UnitState[], hidden: number[] = []): Uint8Array {
  return Uint8Array.from(units.map((u) => (hidden.includes(u.id) ? 0 : 1)));
}

describe('chooseTarget', () => {
  it('picks the nearest enemy, ties to lower id', () => {
    const me = mk(1, 'A', 'shelly', 10, 10);
    const units = [me, mk(2, 'B', 'pip', 10, 16), mk(3, 'B', 'pip', 10, 14), mk(4, 'B', 'pip', 14, 10)];
    expect(chooseTarget(map, rules, units, vis(units), me)).toBe(3);
    units[2]!.y = 14;
    units[1]!.y = 14;
    units[1]!.x = 14;
    units[1]!.y = 10;
    expect(chooseTarget(map, rules, units, vis(units), me)).toBe(2);
  });

  it('ignores invisible and dead enemies', () => {
    const me = mk(1, 'A', 'shelly', 10, 10);
    const units = [me, mk(2, 'B', 'pip', 10, 12), mk(3, 'B', 'pip', 10, 13), mk(4, 'B', 'pip', 10, 14), mk(5, 'B', 'pip', 10, 15)];
    expect(chooseTarget(map, rules, units, vis(units, [2]), me)).toBe(3);
    units[2]!.alive = false;
    expect(chooseTarget(map, rules, units, vis(units, [2]), me)).toBe(4);
    units[3]!.hp = 0;
    expect(chooseTarget(map, rules, units, vis(units, [2]), me)).toBe(5);
    expect(chooseTarget(map, rules, units, vis(units, [2, 5]), me)).toBe(0);
  });

  it('ignores allies and returns 0 with no enemies', () => {
    const me = mk(1, 'A', 'shelly', 10, 10);
    const units = [me, mk(2, 'A', 'pip', 10, 11)];
    expect(chooseTarget(map, rules, units, vis(units), me)).toBe(0);
  });

  it('gives a unit with no weapons 0', () => {
    // Patch has carried a melee wrench since S8b; take it away to test a weaponless unit.
    const unarmed = { ...rules, units: { ...rules.units, patch: { ...rules.units.patch, secondary: null } } };
    const me = mk(1, 'A', 'patch', 10, 10);
    const units = [me, mk(2, 'B', 'pip', 10, 12)];
    expect(chooseTarget(map, unarmed, units, vis(units), me)).toBe(0);
    expect(chooseTarget(map, rules, units, vis(units), me)).toBe(2);
  });

  it('Zippy prefers a farther Boomer over a nearer Pip, else nearest', () => {
    const me = mk(1, 'A', 'zippy', 10, 10);
    const units = [me, mk(2, 'B', 'pip', 10, 13), mk(3, 'B', 'boomer', 10, 20)];
    expect(chooseTarget(map, rules, units, vis(units), me)).toBe(3);
    expect(chooseTarget(map, rules, units, vis(units, [3]), me)).toBe(2);
    units.push(mk(4, 'B', 'sparky', 10, 15));
    expect(chooseTarget(map, rules, units, vis(units), me)).toBe(4);
  });

  it('taunt: nearest in-range Bruno forces the target', () => {
    const me = mk(1, 'A', 'zippy', 10, 10);
    const units = [me, mk(2, 'B', 'boomer', 10, 13), mk(3, 'B', 'bruno', 10, 15), mk(4, 'B', 'bruno', 10, 16), mk(5, 'B', 'pip', 10, 12)];
    expect(chooseTarget(map, rules, units, vis(units), me)).toBe(3);
    // exactly at tauntRange (6 tiles) counts
    units[2]!.y = 16;
    units[3]!.y = 17;
    expect(chooseTarget(map, rules, units, vis(units), me)).toBe(3);
  });

  it('taunt: Bruno out of range or invisible does not force', () => {
    const me = mk(1, 'A', 'zippy', 10, 10);
    const units = [me, mk(2, 'B', 'boomer', 10, 14), mk(3, 'B', 'bruno', 10, 17)];
    expect(chooseTarget(map, rules, units, vis(units), me)).toBe(2);
    units[2]!.y = 14;
    expect(chooseTarget(map, rules, units, vis(units, [3]), me)).toBe(2);
  });
});

describe('chooseTarget clump', () => {
  it('Boomer picks the clumped enemy over a nearer lone one', () => {
    const me = mk(1, 'A', 'boomer', 10, 2);
    const units = [me, mk(2, 'B', 'pip', 4, 10), mk(3, 'B', 'pip', 14, 14), mk(4, 'B', 'pip', 14, 15), mk(5, 'B', 'pip', 15, 14)];
    expect(chooseTarget(map, rules, units, vis(units), me)).toBe(3);
  });

  it('ignores candidates inside min range or out of range', () => {
    const me = mk(1, 'A', 'boomer', 10, 2);
    const units = [me, mk(2, 'B', 'pip', 10, 7), mk(3, 'B', 'pip', 11, 7), mk(4, 'B', 'pip', 30, 20), mk(5, 'B', 'pip', 30, 21), mk(6, 'B', 'pip', 10, 12)];
    expect(chooseTarget(map, rules, units, vis(units), me)).toBe(6);
  });

  it('falls back to nearest when none attackable', () => {
    const me = mk(1, 'A', 'boomer', 10, 2);
    const units = [me, mk(2, 'B', 'pip', 10, 7), mk(3, 'B', 'pip', 30, 20)];
    expect(chooseTarget(map, rules, units, vis(units), me)).toBe(2);
  });
});

describe('chooseHealTarget', () => {
  it('picks the lowest hp ratio', () => {
    const me = mk(1, 'A', 'patch', 10, 10);
    const a = mk(2, 'A', 'pip', 10, 12);
    const b = mk(3, 'A', 'shelly', 10, 13);
    a.hp = Math.floor(a.stats.maxHp / 2);
    b.hp = 1;
    const units = [me, a, b];
    expect(chooseHealTarget(units, me, 6)).toBe(3);
  });

  it('breaks equal ratios by distance then id (cross-multiplied)', () => {
    const me = mk(1, 'A', 'patch', 10, 10);
    const a = mk(2, 'A', 'pip', 10, 14);
    const b = mk(3, 'A', 'pip', 10, 12);
    const c = mk(4, 'A', 'pip', 10, 12);
    for (const x of [a, b, c]) x.hp = x.stats.maxHp - 1;
    expect(chooseHealTarget([me, a, b, c], me, 6)).toBe(3);
    // different maxHp, same ratio: 1/2 vs 2/4 style
    const d = mk(5, 'A', 'pip', 10, 11);
    const e = mk(6, 'A', 'pip', 10, 12);
    d.stats.maxHp = 10; d.hp = 5;
    e.stats.maxHp = 20; e.hp = 10;
    expect(chooseHealTarget([me, d, e], me, 6)).toBe(5);
    e.y = 11; e.x = 10; d.y = 12;
    expect(chooseHealTarget([me, d, e], me, 6)).toBe(6);
  });

  it('excludes full hp, self, dead, enemies', () => {
    const me = mk(1, 'A', 'patch', 10, 10);
    me.hp = 1;
    const full = mk(2, 'A', 'pip', 10, 11);
    const dead = mk(3, 'A', 'pip', 10, 11);
    dead.hp = 1; dead.alive = false;
    const foe = mk(4, 'B', 'pip', 10, 11);
    foe.hp = 1;
    expect(chooseHealTarget([me, full, dead, foe], me, 6)).toBe(0);
  });

  it('respects range; 0 means unlimited', () => {
    const me = mk(1, 'A', 'patch', 10, 10);
    const far = mk(2, 'A', 'pip', 10, 17);
    far.hp = 1;
    const edge = mk(3, 'A', 'pip', 10, 16);
    edge.hp = 2;
    expect(chooseHealTarget([me, far], me, 6)).toBe(0);
    expect(chooseHealTarget([me, far], me, 0)).toBe(2);
    expect(chooseHealTarget([me, far, edge], me, 6)).toBe(3);
  });
});

describe('nearestAlly', () => {
  it('finds the nearest active ally, not self, ties to lower id', () => {
    const me = mk(1, 'A', 'pip', 10, 10);
    const dead = mk(2, 'A', 'pip', 10, 11);
    dead.alive = false;
    const foe = mk(3, 'B', 'pip', 10, 11);
    const a = mk(4, 'A', 'pip', 10, 14);
    const b = mk(5, 'A', 'pip', 14, 10);
    const units = [me, dead, foe, a, b];
    expect(nearestAlly(units, me)).toBe(4);
    expect(nearestAlly([me, foe], me)).toBe(0);
  });
});
