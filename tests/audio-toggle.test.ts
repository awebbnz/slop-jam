import { describe, expect, it } from 'vitest';
import { audioAriaLabel, audioLabelText, isMuteKey } from '../src/ui/audio-toggle';

describe('audio toggle helpers', () => {
  it('label text', () => {
    expect(audioLabelText(false, false)).toBe('Click to enable sound');
    expect(audioLabelText(false, true)).toBe('Click to enable sound');
    expect(audioLabelText(true, false)).toBe('');
    expect(audioLabelText(true, true)).toBe('Muted (M)');
  });

  it('aria text reflects state', () => {
    expect(audioAriaLabel(false, false)).toMatch(/enable/i);
    expect(audioAriaLabel(true, false)).toMatch(/^Mute/);
    expect(audioAriaLabel(true, true)).toMatch(/^Unmute/);
  });

  it('M key rules', () => {
    expect(isMuteKey({ key: 'm' })).toBe(true);
    expect(isMuteKey({ key: 'M' })).toBe(true);
    expect(isMuteKey({ key: 'x' })).toBe(false);
    expect(isMuteKey({ key: 'm', ctrlKey: true })).toBe(false);
    expect(isMuteKey({ key: 'm', metaKey: true })).toBe(false);
    expect(isMuteKey({ key: 'm', altKey: true })).toBe(false);
    expect(isMuteKey({ key: 'm', target: { tagName: 'INPUT' } })).toBe(false);
    expect(isMuteKey({ key: 'm', target: { tagName: 'textarea' } })).toBe(false);
    expect(isMuteKey({ key: 'm', target: { tagName: 'DIV', isContentEditable: true } })).toBe(false);
    expect(isMuteKey({ key: 'm', target: { tagName: 'BUTTON' } })).toBe(true);
  });
});
