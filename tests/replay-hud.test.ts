import { describe, expect, it } from 'vitest';
import { formatTicks } from '../src/ui/replay-hud';

describe('formatTicks', () => {
  it('formats m:ss with floored seconds', () => {
    expect(formatTicks(0)).toBe('0:00');
    expect(formatTicks(19)).toBe('0:00');
    expect(formatTicks(20)).toBe('0:01');
    expect(formatTicks(240)).toBe('0:12');
    expect(formatTicks(1200)).toBe('1:00');
    expect(formatTicks(900)).toBe('0:45');
    expect(formatTicks(1219.9)).toBe('1:00');
  });
  it('clamps bad input', () => {
    expect(formatTicks(-5)).toBe('0:00');
    expect(formatTicks(NaN)).toBe('0:00');
  });
});
