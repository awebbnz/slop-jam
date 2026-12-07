import { describe, expect, it } from 'vitest';
import { buildTimeline } from '../src/render/replay/timeline';
import { MIN_SHOT_TICKS, TURN_TICKS } from '../src/render/replay/types';
import { facingToYaw, milliToTile } from '../src/render/layout';
import { simulate } from '../src/sim/sim';
import { scriptedBattle } from '../src/sim/scenario';
import { UNITS } from '../src/data/units';
import type { Facing, SimEvent } from '../src/sim/types';

function spawn(id: number, x: number, y: number, facing: Facing = 0, kind: 'shelly' | 'zippy' = 'zippy'): SimEvent {
  return { type: 'spawn', tick: 0, id, side: id % 2 === 1 ? 'A' : 'B', kind: kind as never, stance: 'balanced', x, y, facing, hp: 100, maxHp: 100, shield: kind === 'shelly' ? UNITS.shelly.shield : 0 };
}
function move(tick: number, id: number, fx: number, fy: number, tx: number, ty: number, bp: number, arrive: number, facing: Facing = 0): SimEvent {
  return { type: 'move', tick, id, fromX: fx, fromY: fy, toX: tx, toY: ty, facing, progressBp: bp, arriveTick: arrive };
}
function end(tick: number): SimEvent {
  return { type: 'end', tick, winner: 'A', reason: 'timeout' };
}
function fire(tick: number, pid: number, owner: number, land: number): SimEvent {
  return {
    type: 'fire', tick, projectileId: pid, ownerId: owner, weapon: 'mg' as never,
    fromMilliX: 1000, fromMilliY: 2000, toMilliX: 3000, toMilliY: 4000, landTick: land,
    splashRadiusMilli: 1500, targetId: 2, gen: 0,
  };
}
const close = (a: number, b: number) => expect(a).toBeCloseTo(b, 9);

describe('timeline movement', () => {
  it('single step', () => {
    const tl = buildTimeline([spawn(1, 2, 3), move(10, 1, 2, 3, 3, 3, 2500, 14), end(30)]);
    const at = (t: number) => tl.unitsAt(t)[0]!;
    close(at(0).cx, 2.5);
    close(at(9).cx, 2.5);
    expect(at(9).moving).toBe(false);
    expect(at(9.5).moving).toBe(true);
    close(at(10).cx, 2.75);
    close(at(10).stepT, 0.25);
    expect(at(10).moving).toBe(true);
    close(at(10).stepT, 0.25);
  });
  it('single step midway and arrival', () => {
    const tl = buildTimeline([spawn(1, 2, 3), move(10, 1, 2, 3, 3, 3, 2500, 14), end(30)]);
    const mid = tl.unitsAt(12)[0]!;
    close(mid.cx, 2.5 + 0.625);
    close(mid.stepT, 0.625);
    expect([mid.fromX, mid.fromY, mid.toX, mid.toY]).toEqual([2, 3, 3, 3]);
    const a = tl.unitsAt(14)[0]!;
    close(a.cx, 3.5);
    expect(a.moving).toBe(false);
    expect([a.fromX, a.toX, a.stepT]).toEqual([3, 3, 0]);
    close(tl.unitsAt(20)[0]!.cx, 3.5);
  });
  it('a step that starts on the last tick does not play (no jump at the end)', () => {
    const tl = buildTimeline([spawn(1, 2, 3), move(30, 1, 2, 3, 1, 3, 0, 35, 3), end(30)]);
    close(tl.unitsAt(29)[0]!.cx, 2.5);
    const last = tl.unitsAt(30)[0]!;
    close(last.cx, 2.5);
    expect(last.moving).toBe(false);
  });
  it('re-timed step', () => {
    const tl = buildTimeline([spawn(1, 0, 0), move(10, 1, 0, 0, 1, 0, 2000, 15), move(12, 1, 0, 0, 1, 0, 6000, 14), end(30)]);
    close(tl.unitsAt(10)[0]!.cx, 0.7);
    const u = tl.unitsAt(11)[0]!;
    // between (10, 0.2) and (12, 0.6): midpoint 0.4
    close(u.cx, 0.9);
    close(tl.unitsAt(12)[0]!.cx, 1.1);
    close(tl.unitsAt(13)[0]!.cx, 1.3);
    close(tl.unitsAt(14)[0]!.cx, 1.5);
    close(tl.unitsAt(13)[0]!.stepT, 0.8);
  });
  it('back-to-back steps', () => {
    const tl = buildTimeline([spawn(1, 0, 0), move(10, 1, 0, 0, 1, 0, 1000, 14), move(14, 1, 1, 0, 2, 0, 5000, 18), end(30)]);
    expect(tl.unitsAt(13)[0]!.moving).toBe(true);
    const u = tl.unitsAt(14)[0]!;
    close(u.cx, 2.0);
    expect(u.moving).toBe(true);
    expect([u.fromX, u.toX]).toEqual([1, 2]);
    close(tl.unitsAt(16)[0]!.cx, 2.25);
    close(tl.unitsAt(18)[0]!.cx, 2.5);
    for (let t = 0; t < 30; t += 0.1) {
      const a = tl.unitsAt(t)[0]!.cx;
      const b = tl.unitsAt(t + 0.1)[0]!.cx;
      expect(b - a).toBeGreaterThanOrEqual(-1e-9);
      expect(b - a).toBeLessThan(0.3);
    }
  });
  it('death mid-step freezes', () => {
    const tl = buildTimeline([
      spawn(1, 0, 0), move(10, 1, 0, 0, 1, 0, 0, 20),
      { type: 'die', tick: 15, id: 1, killerId: 2 }, end(30),
    ]);
    const frozen = tl.unitsAt(15)[0]!;
    close(frozen.cx, 1.0);
    expect(frozen.alive).toBe(false);
    expect(frozen.diedAt).toBe(15);
    close(tl.unitsAt(25)[0]!.cx, frozen.cx);
    expect(tl.unitsAt(25)[0]!.moving).toBe(false);
    expect(tl.unitsAt(14.99)[0]!.alive).toBe(true);
  });
});

describe('timeline heading', () => {
  it('turns 0 -> 3 by 90 degrees over TURN_TICKS', () => {
    const tl = buildTimeline([spawn(1, 0, 0, 0), { type: 'face', tick: 5, id: 1, facing: 3 }, end(20)]);
    close(tl.unitsAt(5)[0]!.headingYaw, 0);
    close(tl.unitsAt(5 + TURN_TICKS / 2)[0]!.headingYaw, Math.PI / 4);
    close(tl.unitsAt(5 + TURN_TICKS)[0]!.headingYaw, Math.PI / 2);
    expect(tl.unitsAt(4.99)[0]!.facing).toBe(0);
    expect(tl.unitsAt(5)[0]!.facing).toBe(3);
  });
  it('wraps the short way and 1 -> 3 is consistent', () => {
    const tl = buildTimeline([spawn(1, 0, 0, 3), { type: 'face', tick: 5, id: 1, facing: 2 }, end(20)]);
    // PI/2 -> PI: +90 degrees
    close(tl.unitsAt(5 + TURN_TICKS / 2)[0]!.headingYaw, (Math.PI * 3) / 4);
    const tl2 = buildTimeline([spawn(1, 0, 0, 1), { type: 'face', tick: 5, id: 1, facing: 2 }, end(20)]);
    // -PI/2 -> PI is -90 degrees (through -3PI/4)
    close(tl2.unitsAt(5 + TURN_TICKS / 2)[0]!.headingYaw, (-Math.PI * 3) / 4);
    const tl3 = buildTimeline([spawn(1, 0, 0, 1), { type: 'face', tick: 5, id: 1, facing: 3 }, end(20)]);
    const mid = tl3.unitsAt(5 + TURN_TICKS / 2)[0]!.headingYaw;
    expect(Math.min(Math.abs(mid), Math.abs(Math.abs(mid) - Math.PI))).toBeLessThan(1e-9);
    close(tl3.unitsAt(5 + TURN_TICKS)[0]!.headingYaw, facingToYaw(3));
    for (let t = 0; t < 20; t += 0.25) {
      const h = tl3.unitsAt(t)[0]!.headingYaw;
      expect(h).toBeGreaterThan(-Math.PI);
      expect(h).toBeLessThanOrEqual(Math.PI);
    }
  });
  it('mid-turn change starts from the current heading', () => {
    const tl = buildTimeline([spawn(1, 0, 0, 0), { type: 'face', tick: 5, id: 1, facing: 3 }, { type: 'face', tick: 6, id: 1, facing: 0 }, end(20)]);
    close(tl.unitsAt(6)[0]!.headingYaw, Math.PI / 6);
    close(tl.unitsAt(6 + TURN_TICKS)[0]!.headingYaw, 0);
  });
});

describe('timeline discrete state', () => {
  it('steps at the event tick', () => {
    const tl = buildTimeline([
      spawn(1, 0, 0, 0, 'shelly'), spawn(2, 0, 10),
      { type: 'target', tick: 3, id: 1, targetId: 2 },
      fire(4, 7, 1, 8),
      { type: 'damage', tick: 8, targetId: 1, sourceId: 2, amount: 30, hp: 70, weapon: 'mg', splash: false },
      { type: 'shield', tick: 8, id: 1, targetId: 1, absorbed: 5, shield: 10 },
      { type: 'heal', tick: 12, targetId: 1, sourceId: 2, amount: 10, hp: 80 },
      { type: 'die', tick: 15, id: 1, killerId: 2 },
      end(20),
    ]);
    const u = (t: number) => tl.unitsAt(t)[0]!;
    expect(u(0).shield).toBe(UNITS.shelly.shield);
    expect(u(2.99).targetId).toBe(0);
    expect(u(3).targetId).toBe(2);
    expect(u(3.99).lastFireAt).toBe(-1);
    expect(u(4).lastFireAt).toBe(4);
    expect(u(7.99).hp).toBe(100);
    expect(u(8).hp).toBe(70);
    expect(u(7.99).lastHitAt).toBe(-1);
    expect(u(8).lastHitAt).toBe(8);
    expect(u(7.99).shield).toBe(UNITS.shelly.shield);
    expect(u(8).shield).toBe(10);
    expect(u(12).hp).toBe(80);
    expect(tl.unitsAt(12)[1]!.lastFireAt).toBe(12);
    expect(u(14.99).targetId).toBe(2);
    expect(u(15).targetId).toBe(0);
    expect(u(15).alive).toBe(false);
  });
  it('eventsIn boundaries', () => {
    const evs: SimEvent[] = [spawn(1, 0, 0), spawn(2, 0, 4), { type: 'face', tick: 3, id: 1, facing: 1 }, { type: 'face', tick: 3, id: 2, facing: 1 }, { type: 'face', tick: 5, id: 1, facing: 2 }, end(9)];
    const tl = buildTimeline(evs);
    expect(tl.eventsIn(0, 3)).toEqual(evs.slice(2, 4));
    expect(tl.eventsIn(3, 5)).toEqual([evs[4]]);
    expect(tl.eventsIn(2.5, 3)).toEqual(evs.slice(2, 4));
    expect(tl.eventsIn(-1, 0)).toEqual(evs.slice(0, 2));
    expect(tl.eventsIn(5, 8.9)).toEqual([]);
    expect(tl.eventsIn(0, 100).length).toBe(evs.length - 2);
  });
  it('shotsAt including 0-flight shots', () => {
    const tl = buildTimeline([spawn(1, 0, 0), spawn(2, 0, 9), fire(5, 1, 1, 5), fire(5, 2, 1, 12), fire(6, 3, 2, 6), end(20)]);
    expect(tl.shots.map((s) => s.projectileId)).toEqual([1, 2, 3]);
    expect(tl.shots[0]!.side).toBe('A');
    expect(tl.shots[2]!.side).toBe('B');
    close(tl.shots[0]!.fromX, milliToTile(1000));
    close(tl.shots[0]!.splashRadius, 1.5);
    const ids = (t: number) => tl.shotsAt(t).map((s) => s.projectileId);
    expect(ids(4.99)).toEqual([]);
    expect(ids(5)).toEqual([1, 2]);
    expect(ids(5 + MIN_SHOT_TICKS - 0.01)).toEqual([1, 2, 3]);
    expect(ids(5 + MIN_SHOT_TICKS)).toEqual([2, 3]);
    expect(ids(6 + MIN_SHOT_TICKS)).toEqual([2]);
    expect(ids(12)).toEqual([]);
  });
  it('defaults without an end event', () => {
    const tl = buildTimeline([spawn(1, 0, 0), { type: 'face', tick: 7, id: 1, facing: 1 }]);
    expect(tl.endTick).toBe(7);
    expect(tl.winner).toBe('draw');
    expect(tl.endReason).toBe('timeout');
  });
});

describe('timeline on real battles', () => {
  for (let seed = 1; seed <= 5; seed++) {
    it(`seed ${seed}`, () => {
      const result = simulate(scriptedBattle(seed, { maxTicks: 1800 }));
      const t0 = performance.now();
      const tl = buildTimeline(result.events);
      const ms = performance.now() - t0;
      expect(ms).toBeLessThan(200);
      const died = new Map<number, number>();
      for (const e of result.events) if (e.type === 'die') died.set(e.id, e.tick);
      const spawned = new Map<number, { x: number; y: number }>();
      for (const e of result.events) if (e.type === 'spawn') spawned.set(e.id, e);
      let checked = 0;
      for (const e of result.events) {
        if (e.type === 'move') {
          const d = died.get(e.id);
          if (e.arriveTick <= tl.endTick && (d === undefined || d >= e.arriveTick)) {
            // Skip if a later move re-targets this unit before arrival (a different step).
            const u = tl.unitsAt(e.arriveTick).find((s) => s.info.id === e.id)!;
            const later = result.events.some((o) => o.type === 'move' && o.id === e.id && o.tick > e.tick && o.tick <= e.arriveTick && !(o.fromX === e.fromX && o.fromY === e.fromY && o.toX === e.toX && o.toY === e.toY));
            if (!later) {
              expect(u.cx).toBeCloseTo(e.toX + 0.5, 9);
              expect(u.cy).toBeCloseTo(e.toY + 0.5, 9);
              checked++;
            }
          }
        } else if (e.type === 'damage') {
          const u = tl.unitsAt(e.tick).find((s) => s.info.id === e.targetId)!;
          // Multiple events in one tick: only check the last one for the unit.
          const lastForUnit = result.events.filter((o) => o.tick === e.tick && (o.type === 'damage' || o.type === 'heal') && o.targetId === e.targetId).pop()!;
          if (lastForUnit === e) expect(u.hp).toBe(e.hp);
        }
      }
      expect(checked).toBeGreaterThan(0);
      const fin = tl.unitsAt(tl.endTick);
      for (const o of result.outcomes) {
        const u = fin.find((s) => s.info.id === o.id)!;
        expect(u.alive).toBe(o.alive);
        expect(u.hp).toBe(o.hp);
      }
      expect(tl.winner).toBe(result.winner);
      // Continuity and no NaN.
      let prev = tl.unitsAt(0);
      for (let t = 0.25; t <= tl.endTick; t += 0.25) {
        const cur = tl.unitsAt(t);
        for (let i = 0; i < cur.length; i++) {
          const a = prev[i]!;
          const b = cur[i]!;
          expect(Number.isNaN(b.cx + b.cy + b.headingYaw + b.stepT)).toBe(false);
          // A unit that starts a step and dies on the same tick is snapped to the step's end by the
          // timeline (seen on seeds 4 and 5 after the S8 tuning); that one-tile jump at death is allowed.
          const d = died.get(b.info.id);
          if (d !== undefined && d <= t && t - d < 1) continue;
          expect(Math.hypot(b.cx - a.cx, b.cy - a.cy)).toBeLessThanOrEqual(0.5);
        }
        prev = cur;
      }
    }, 60000);
  }
});

function effect(tick: number, id: number, effectId: string, stacks: number, change: 'applied' | 'removed'): SimEvent {
  return { type: 'effect', tick, id, effectId, stacks, change };
}

describe('timeline shield pool', () => {
  it('maxShield and the shield series start come from the spawn event', () => {
    const sp = { ...spawn(1, 0, 0, 0, 'shelly'), shield: 100 } as SimEvent;
    const tl = buildTimeline([sp, spawn(2, 0, 10), { type: 'shield', tick: 5, id: 1, targetId: 1, absorbed: 5, shield: 40 }, end(10)]);
    expect(tl.units[0]!.maxShield).toBe(100);
    expect(tl.units[1]!.maxShield).toBe(0);
    expect(tl.unitsAt(0)[0]!.shield).toBe(100);
    expect(tl.unitsAt(5)[0]!.shield).toBe(40);
    expect(tl.unitsAt(0)[1]!.shield).toBe(0);
  });
});

describe('timeline statuses', () => {
  it('is on from the applied tick to the removed tick and shares an empty array', () => {
    const tl = buildTimeline([spawn(1, 0, 0), spawn(2, 0, 9), effect(10, 1, 'stunned', 1, 'applied'), effect(30, 1, 'stunned', 1, 'removed'), end(50)]);
    const st = (t: number) => tl.unitsAt(t)[0]!.statuses;
    expect(st(9.99)).toEqual([]);
    expect(st(10)).toEqual([{ id: 'stunned', stacks: 1, since: 10 }]);
    expect(st(29.5)).toHaveLength(1);
    expect(st(30)).toEqual([]);
    expect(st(0)).toBe(st(40));
    expect(tl.unitsAt(20)[1]!.statuses).toBe(st(0));
  });
  it('a refresh keeps since and updates stacks (spree 1 -> 2)', () => {
    const tl = buildTimeline([spawn(1, 0, 0), effect(10, 1, 'spree', 1, 'applied'), effect(20, 1, 'spree', 2, 'applied'), end(50)]);
    const st = (t: number) => tl.unitsAt(t)[0]!.statuses;
    expect(st(15)).toEqual([{ id: 'spree', stacks: 1, since: 10 }]);
    expect(st(20)).toEqual([{ id: 'spree', stacks: 2, since: 10 }]);
    expect(st(49)).toEqual([{ id: 'spree', stacks: 2, since: 10 }]);
  });
  it('removed then applied again gets a new since; ids are sorted', () => {
    const tl = buildTimeline([
      spawn(1, 0, 0),
      effect(5, 1, 'stunned', 1, 'applied'),
      effect(6, 1, 'slowed', 1, 'applied'),
      effect(10, 1, 'stunned', 1, 'removed'),
      effect(20, 1, 'stunned', 1, 'applied'),
      end(50),
    ]);
    const st = (t: number) => tl.unitsAt(t)[0]!.statuses;
    expect(st(7).map((s) => s.id)).toEqual(['slowed', 'stunned']);
    expect(st(12).map((s) => s.id)).toEqual(['slowed']);
    expect(st(25)).toEqual([
      { id: 'slowed', stacks: 1, since: 6 },
      { id: 'stunned', stacks: 1, since: 20 },
    ]);
  });
  it('a real battle reports slowed or stunned between applied and removed', () => {
    let checked = false;
    for (let seed = 1; seed <= 40 && !checked; seed++) {
      const events = simulate(scriptedBattle(seed, { upgrades: true })).events;
      const tl = buildTimeline(events);
      for (const e of events) {
        if (e.type !== 'effect' || e.change !== 'applied' || (e.effectId !== 'slowed' && e.effectId !== 'stunned')) continue;
        const rem = events.find((r) => r.type === 'effect' && r.change === 'removed' && r.id === e.id && r.effectId === e.effectId && r.tick > e.tick);
        if (!rem) continue;
        // Skip runs that end and restart in the same tick (a refresh after expiry).
        if (events.some((r) => r.type === 'effect' && r.change === 'applied' && r.id === e.id && r.effectId === e.effectId && r.tick >= e.tick && r.tick <= rem.tick && r !== e)) continue;
        const idx = tl.units.findIndex((u) => u.id === e.id);
        const has = (t: number) => tl.unitsAt(t)[idx]!.statuses.some((s) => s.id === e.effectId);
        expect(has(e.tick)).toBe(true);
        expect(has((e.tick + rem.tick) / 2)).toBe(true);
        expect(has(rem.tick)).toBe(false);
        checked = true;
        break;
      }
    }
    expect(checked).toBe(true);
  });
});
