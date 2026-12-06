import { describe, expect, it } from 'vitest';
import { END_TAIL_SECONDS, createReplayClock } from '../src/render/replay/clock';

const TAIL = END_TAIL_SECONDS * 20;

describe('replay clock', () => {
  it('advances 20 ticks per second at 1x and 40 at 2x', () => {
    const c = createReplayClock(600);
    c.advance(0.05);
    expect(c.t).toBeCloseTo(1);
    c.toggleSpeed();
    c.advance(0.05);
    expect(c.t).toBeCloseTo(3);
  });
  it('clamps big frame steps and stops after the tail', () => {
    const c = createReplayClock(10);
    c.advance(5);
    expect(c.t).toBeCloseTo(2);
    for (let i = 0; i < 100; i++) c.advance(0.1);
    expect(c.t).toBe(10 + TAIL);
    expect(c.playing).toBe(false);
    expect(c.ended).toBe(true);
  });
  it('pause, seek, restart, skip', () => {
    const c = createReplayClock(100);
    c.togglePlay();
    c.advance(0.1);
    expect(c.t).toBe(0);
    c.seek(50);
    expect(c.t).toBe(50);
    expect(c.ended).toBe(false);
    c.seek(-5);
    expect(c.t).toBe(0);
    c.skip();
    expect(c.ended).toBe(true);
    expect(c.playing).toBe(false);
    c.togglePlay();
    expect(c.t).toBe(0);
    expect(c.playing).toBe(true);
    c.seek(70);
    c.restart();
    expect(c.t).toBe(0);
    expect(c.playing).toBe(true);
  });
});
