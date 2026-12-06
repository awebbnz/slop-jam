import { describe, expect, it } from 'vitest';
import { UNIT_KINDS, tileIndex } from '../src/sim/types';

describe('smoke', () => {
  it('exposes the MVP roster and tile indexing', () => {
    expect(UNIT_KINDS).toHaveLength(8);
    expect(tileIndex({ width: 12, height: 16, heights: new Int8Array(192) }, 3, 2)).toBe(27);
  });
});
