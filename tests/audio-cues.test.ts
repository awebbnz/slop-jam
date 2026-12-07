import { describe, expect, it } from 'vitest';
import { replayCues } from '../src/audio/cues';
import type { SimEvent, WeaponKind } from '../src/sim/types';

const fire = (tick: number, weapon: WeaponKind, gen = 0, id = 1): SimEvent => ({
  type: 'fire', tick, projectileId: id, ownerId: id, weapon, fromMilliX: 0, fromMilliY: 0,
  toMilliX: 0, toMilliY: 0, landTick: tick + 5, splashRadiusMilli: 0, targetId: 2, gen,
});
const land = (tick: number, weapon: WeaponKind): SimEvent => ({
  type: 'land', tick, projectileId: 1, ownerId: 1, weapon, milliX: 0, milliY: 0,
});
const dmg = (tick: number, weapon: WeaponKind | 'effect' = 'mg', splash = false): SimEvent => ({
  type: 'damage', tick, targetId: 2, sourceId: 1, amount: 5, hp: 10, weapon, splash,
});
const move = (tick: number): SimEvent => ({
  type: 'move', tick, id: 1, fromX: 0, fromY: 0, toX: 1, toY: 0, facing: 0 as never, progressBp: 0, arriveTick: tick + 5,
});

describe('replayCues', () => {
  it('returns nothing for empty input or empty range', () => {
    expect(replayCues([], 0, 100)).toEqual([]);
    expect(replayCues([fire(5, 'mg')], 5, 5)).toEqual([]);
  });

  it('maps fire weapons', () => {
    for (const w of ['mg', 'melee', 'missile', 'bomb', 'artillery'] as const) {
      expect(replayCues([fire(3, w)], 0, 10).map((c) => c.id)).toEqual([w]);
    }
  });

  it('range is exclusive at fromTick and inclusive at toTick', () => {
    const ev = [fire(5, 'mg')];
    expect(replayCues(ev, 5, 10)).toEqual([]);
    expect(replayCues(ev, 4, 5)).toHaveLength(1);
    expect(replayCues(ev, 0, 4)).toEqual([]);
  });

  it('follow-up shots are quieter', () => {
    const a = replayCues([fire(1, 'missile', 0)], 0, 5)[0]!;
    const b = replayCues([fire(1, 'missile', 1)], 0, 5)[0]!;
    expect(b.volume).toBeLessThan(a.volume);
  });

  it('land skips mg and is louder for artillery/bomb', () => {
    expect(replayCues([land(1, 'mg')], 0, 5)).toEqual([]);
    expect(replayCues([land(1, 'melee')], 0, 5)).toEqual([]);
    const art = replayCues([land(1, 'artillery')], 0, 5)[0]!;
    const mis = replayCues([land(1, 'missile')], 0, 5)[0]!;
    expect(art.id).toBe('land');
    expect(art.volume).toBeGreaterThan(mis.volume);
  });

  it('damage maps to hit, quieter for splash and effect', () => {
    const v = (e: SimEvent): number => replayCues([e], 0, 5)[0]!.volume;
    expect(replayCues([dmg(1)], 0, 5)[0]!.id).toBe('hit');
    expect(v(dmg(1, 'bomb', true))).toBeLessThan(v(dmg(1)));
    expect(v(dmg(1, 'effect'))).toBeLessThan(v(dmg(1, 'bomb', true)));
  });

  it('maps shield, heal, die, proc', () => {
    const ev: SimEvent[] = [
      { type: 'shield', tick: 1, id: 1, targetId: 2, absorbed: 1, shield: 1 },
      { type: 'heal', tick: 1, targetId: 2, sourceId: 1, amount: 1, hp: 5 },
      { type: 'die', tick: 1, id: 2, killerId: 1 },
      { type: 'proc', tick: 1, id: 1, effectId: 'x', radiusMilli: 0 },
    ];
    expect(replayCues(ev, 0, 5).map((c) => c.id).sort()).toEqual(['die', 'heal', 'proc', 'shield']);
  });

  it('step is at most one, quiet', () => {
    const cues = replayCues([move(1), move(2), move(3)], 0, 5);
    expect(cues).toHaveLength(1);
    expect(cues[0]!.id).toBe('step');
    expect(cues[0]!.volume).toBeLessThan(0.3);
  });

  it('thins busy calls: 2 per id, 3 for hit, loudest kept, merged boost capped at 1', () => {
    const many: SimEvent[] = [];
    for (let i = 0; i < 24; i++) many.push(fire(1, 'mg', 0, i), dmg(1));
    const cues = replayCues(many, 0, 5);
    expect(cues.filter((c) => c.id === 'mg')).toHaveLength(2);
    expect(cues.filter((c) => c.id === 'hit')).toHaveLength(3);
    for (const c of cues) {
      expect(c.volume).toBeLessThanOrEqual(1);
      expect(c.pan).toBe(0);
    }
    const single = replayCues([fire(1, 'mg')], 0, 5)[0]!;
    expect(cues.find((c) => c.id === 'mg')!.volume).toBeGreaterThan(single.volume);
    const loud = replayCues(Array.from({ length: 50 }, () => fire(1, 'artillery')), 0, 5);
    expect(Math.max(...loud.map((c) => c.volume))).toBe(1);
  });

  it('keeps the loudest and is deterministic', () => {
    const ev = [dmg(1, 'effect'), dmg(1), dmg(1, 'bomb', true), dmg(1, 'effect'), dmg(1)];
    const a = replayCues(ev, 0, 5);
    const b = replayCues(ev, 0, 5);
    expect(a).toEqual(b);
    expect(a[0]!.volume).toBeGreaterThanOrEqual(a[1]!.volume);
    expect(a).toHaveLength(3);
    expect(a.every((c) => c.volume > 0.4)).toBe(true); // both 'effect' cues were dropped
  });
});
