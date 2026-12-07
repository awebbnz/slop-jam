import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAudioEngine, parseMuted } from '../src/audio/engine';

function fakeStorage(init: Record<string, string> = {}): Storage {
  const m = new Map(Object.entries(init));
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    clear: () => m.clear(),
    key: () => null,
    get length() { return m.size; },
  } as Storage;
}

afterEach(() => vi.unstubAllGlobals());

describe('parseMuted', () => {
  it('tolerates all sorts of values', () => {
    expect(parseMuted('1')).toBe(true);
    expect(parseMuted('0')).toBe(false);
    expect(parseMuted('true')).toBe(true);
    expect(parseMuted('{"muted":true}')).toBe(true);
    expect(parseMuted('{"muted":false}')).toBe(false);
    expect(parseMuted('garbage{')).toBe(false);
    expect(parseMuted(null)).toBe(false);
    expect(parseMuted(undefined)).toBe(false);
  });
});

describe('audio engine without AudioContext', () => {
  it('is a silent no-op', () => {
    const target = new EventTarget();
    const e = createAudioEngine({ storageKey: 'k', gestureTarget: target });
    expect(e.unlocked).toBe(false);
    expect(() => {
      e.play('click');
      e.playCues([{ id: 'hit', volume: 1, pan: 0 }]);
      e.setMusic('battle');
      target.dispatchEvent(new Event('pointerdown'));
      e.play('win');
      e.toggleMuted();
      e.dispose();
      e.play('click');
    }).not.toThrow();
  });

  it('persists mute through localStorage and notifies', () => {
    const store = fakeStorage();
    vi.stubGlobal('localStorage', store);
    const e = createAudioEngine({ storageKey: 'k', gestureTarget: new EventTarget() });
    const cb = vi.fn();
    const off = e.onChange(cb);
    expect(e.muted).toBe(false);
    e.toggleMuted();
    expect(e.muted).toBe(true);
    expect(store.getItem('k')).toBe('1');
    expect(cb).toHaveBeenCalledTimes(1);
    e.setMuted(true);
    expect(cb).toHaveBeenCalledTimes(1);
    off();
    e.setMuted(false);
    expect(cb).toHaveBeenCalledTimes(1);
    expect(store.getItem('k')).toBe('0');
    e.dispose();
    vi.stubGlobal('localStorage', fakeStorage({ k: '1' }));
    expect(createAudioEngine({ storageKey: 'k', gestureTarget: new EventTarget() }).muted).toBe(true);
  });

  it('survives missing or throwing localStorage', () => {
    vi.stubGlobal('localStorage', undefined);
    const e = createAudioEngine({ storageKey: 'k', gestureTarget: new EventTarget() });
    expect(() => e.toggleMuted()).not.toThrow();
    expect(e.muted).toBe(true);
    vi.stubGlobal('localStorage', {
      getItem: () => { throw new Error('no'); },
      setItem: () => { throw new Error('no'); },
    });
    const f = createAudioEngine({ storageKey: 'k', gestureTarget: new EventTarget() });
    expect(f.muted).toBe(false);
    expect(() => f.setMuted(true)).not.toThrow();
  });
});
