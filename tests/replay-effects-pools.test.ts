// Headless check that the effects layer's pools stay bounded under a long, dense event stream at 4x.
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { createEffectsLayer } from '../src/render/replay/effects';
import { createReplayClock } from '../src/render/replay/clock';
import { buildTimeline } from '../src/render/replay/timeline';
import type { HeightMap, SimEvent } from '../src/sim/types';

// Minimal canvas stub: textures only need a 2D context that accepts drawing calls.
const ctxStub = new Proxy({}, { get: (_t, k) => (k === 'createRadialGradient' ? () => ({ addColorStop() {} }) : () => undefined), set: () => true });
(globalThis as { document?: unknown }).document = {
  createElement: () => ({ width: 0, height: 0, getContext: () => ctxStub }),
};

const MAP: HeightMap = { width: 20, height: 20, heights: new Int8Array(400) };
const ENDTICK = 6000;

function denseEvents(): SimEvent[] {
  const ev: SimEvent[] = [];
  for (let id = 1; id <= 8; id++) {
    ev.push({ type: 'spawn', tick: 0, id, side: id % 2 ? 'A' : 'B', kind: 'zippy', stance: 'balanced', x: id * 2, y: id % 2 ? 1 : 17, facing: 0, hp: 100, maxHp: 100, shield: 0 });
  }
  let pid = 1;
  for (let tick = 1; tick < ENDTICK; tick++) {
    for (let k = 0; k < 4; k++) {
      const owner = 1 + ((tick + k) % 8);
      const p = pid++;
      ev.push({ type: 'fire', tick, projectileId: p, ownerId: owner, weapon: k % 2 ? 'artillery' : 'missile', fromMilliX: 2000, fromMilliY: 2000, toMilliX: 5000 + k * 700, toMilliY: 9000, landTick: tick + 6, splashRadiusMilli: 1500, targetId: 2, gen: 0 });
      ev.push({ type: 'land', tick: tick + 6, projectileId: p, ownerId: owner, weapon: 'missile', milliX: 5000 + k * 700, milliY: 9000 });
      ev.push({ type: 'damage', tick: tick + 6, targetId: 1 + ((tick + k + 1) % 8), sourceId: owner, amount: 7 + (tick % 90), hp: 50, weapon: 'missile', splash: true });
    }
    ev.push({ type: 'proc', tick, id: 1 + (tick % 8), effectId: 'earthquake', radiusMilli: 2000 });
    ev.push({ type: 'xp', tick, id: 1 + (tick % 8), amount: 5, change: 'pending' });
  }
  ev.sort((a, b) => a.tick - b.tick);
  ev.push({ type: 'end', tick: ENDTICK, winner: 'draw', reason: 'timeout' });
  return ev;
}

describe('effects pools at 4x on a long dense battle', () => {
  it('never throws, and sprite/mesh counts stay constant', () => {
    const tl = buildTimeline(denseEvents());
    const clock = createReplayClock(tl.endTick);
    clock.toggleSpeed();
    clock.toggleSpeed();
    expect(clock.speed).toBe(4);
    const layer = createEffectsLayer(MAP);
    const count = (): number => {
      let n = 0;
      layer.object.traverse(() => n++);
      return n;
    };
    const baseline = count();
    let peakVisible = 0;
    let frames = 0;
    while (clock.playing && frames < 20000) {
      clock.advance(1 / 60);
      const t = clock.t;
      layer.update({ t, timeline: tl, units: tl.unitsAt(t) }, 0);
      if (frames % 50 === 0) {
        let vis = 0;
        layer.object.traverse((o) => {
          if (o instanceof THREE.Object3D && o.visible && (o as THREE.Sprite).isSprite) vis++;
        });
        peakVisible = Math.max(peakVisible, vis);
        expect(count()).toBe(baseline);
      }
      frames++;
    }
    expect(clock.t).toBeGreaterThanOrEqual(ENDTICK);
    expect(count()).toBe(baseline);
    expect(peakVisible).toBeGreaterThan(0);
    layer.dispose();
  });

  it('melee swing draws a short burst and is gone after its life', () => {
    const ev: SimEvent[] = [
      { type: 'spawn', tick: 0, id: 1, side: 'A', kind: 'patch', stance: 'balanced', x: 4, y: 4, facing: 0, hp: 100, maxHp: 100, shield: 0 },
      { type: 'spawn', tick: 0, id: 2, side: 'B', kind: 'zippy', stance: 'balanced', x: 5, y: 4, facing: 0, hp: 100, maxHp: 100, shield: 0 },
      { type: 'fire', tick: 10, projectileId: 1, ownerId: 1, weapon: 'melee', fromMilliX: 4500, fromMilliY: 4500, toMilliX: 5500, toMilliY: 4500, landTick: 10, splashRadiusMilli: 0, targetId: 2, gen: 0 },
      { type: 'land', tick: 10, projectileId: 1, ownerId: 1, weapon: 'melee', milliX: 5500, milliY: 4500 },
      { type: 'damage', tick: 10, targetId: 2, sourceId: 1, amount: 8, hp: 92, weapon: 'melee', splash: false },
      { type: 'end', tick: 200, winner: 'draw', reason: 'timeout' },
    ];
    const tl = buildTimeline(ev);
    const layer = createEffectsLayer(MAP);
    const visibleSprites = (t: number): number => {
      layer.update({ t, timeline: tl, units: tl.unitsAt(t) }, 0);
      let vis = 0;
      layer.object.traverse((o) => {
        if (o.visible && (o as THREE.Sprite).isSprite) vis++;
      });
      return vis;
    };
    const before = visibleSprites(5);
    const during = visibleSprites(12);
    expect(during).toBeGreaterThan(before);
    // After the swing (6 ticks) and the damage number (24 ticks) are over, nothing remains.
    expect(visibleSprites(60)).toBe(before);
    layer.dispose();
  });
});
