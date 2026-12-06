import { describe, expect, it } from 'vitest';
import { findEscape } from '../src/sim/pathfind';
import type { EscapeRequest } from '../src/sim/pathfind';
import type { HeightMap } from '../src/sim/types';

function flat(width: number, height: number): HeightMap {
  return { width, height, heights: new Int8Array(width * height) };
}

function occupy(map: HeightMap, occ: Int16Array, id: number, x: number, y: number, w = 2, h = 2): void {
  for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) occ[(y + dy) * map.width + x + dx] = id;
}

function esc(map: HeightMap, occ: Int16Array, fx: number, fy: number, over: Partial<EscapeRequest> = {}): EscapeRequest {
  return {
    map,
    occ,
    selfId: 1,
    fromX: fx,
    fromY: fy,
    maxRadius: 10,
    maxCost: 100000,
    slopeCostBp: 5000,
    isSafe: (x, y) => Math.max(Math.abs(x - fx), Math.abs(y - fy)) >= 2,
    ...over,
  };
}

const total = (steps: { cost: number }[]): number => steps.reduce((a, s) => a + s.cost, 0);

describe('findEscape', () => {
  it('flat map: two orthogonal steps, north first', () => {
    const m = flat(36, 24);
    const occ = new Int16Array(36 * 24);
    const r = findEscape(esc(m, occ, 10, 10))!;
    expect(r).toEqual([
      { x: 10, y: 9, cost: 1000 },
      { x: 10, y: 8, cost: 1000 },
    ]);
    expect(total(r)).toBe(2000);
  });

  it('never returns the start even if it is safe', () => {
    const m = flat(36, 24);
    const occ = new Int16Array(36 * 24);
    const r = findEscape(esc(m, occ, 10, 10, { isSafe: () => true }))!;
    expect(r.length).toBe(1);
    expect(r[0]).toEqual({ x: 10, y: 9, cost: 1000 });
  });

  it('null when maxCost is too small', () => {
    const m = flat(36, 24);
    const occ = new Int16Array(36 * 24);
    expect(findEscape(esc(m, occ, 10, 10, { maxCost: 1999 }))).toBeNull();
    expect(findEscape(esc(m, occ, 10, 10, { maxCost: 2000 }))).not.toBeNull();
  });

  it('null when maxRadius is too small', () => {
    const m = flat(36, 24);
    const occ = new Int16Array(36 * 24);
    expect(findEscape(esc(m, occ, 10, 10, { maxRadius: 1 }))).toBeNull();
    expect(findEscape(esc(m, occ, 10, 10, { maxRadius: 2 }))).not.toBeNull();
  });

  it('other units block; no squeezing diagonally between two units', () => {
    const m = flat(8, 8);
    const occ = new Int16Array(64);
    occupy(m, occ, 1, 0, 0);
    occupy(m, occ, 2, 2, 0); // east of start
    occupy(m, occ, 3, 0, 2); // south of start
    // start (0,0) in the corner: E and S blocked, diagonal SE (1,1) needs (1,0) and (0,1) free
    // (they are free) but (1,1) overlaps nothing; (2,2) needs (2,1) and (1,2): both overlap units.
    const r = findEscape(esc(m, occ, 0, 0, { isSafe: (x, y) => x >= 2 || y >= 2 }));
    expect(r).toBeNull();
  });

  it('routes around a blocking unit', () => {
    const m = flat(12, 12);
    const occ = new Int16Array(144);
    occupy(m, occ, 1, 5, 5);
    occupy(m, occ, 2, 5, 3); // blocks north (5,4) and (5,3)
    const r = findEscape(esc(m, occ, 5, 5, { isSafe: (x, y) => Math.max(Math.abs(x - 5), Math.abs(y - 5)) >= 2 }))!;
    expect(r).not.toBeNull();
    for (const s of r) expect(occ[s.y * 12 + s.x] === 2).toBe(false);
    // first pop with cost 2000 and smallest index is not through the blocked north
    expect(r[r.length - 1]!.y).not.toBe(3);
  });

  it('slope makes climbing costlier, so a flat escape is chosen', () => {
    const m = flat(36, 24);
    const occ = new Int16Array(36 * 24);
    // raise everything north of the start
    for (let y = 0; y < 10; y++) for (let x = 0; x < 36; x++) m.heights[y * 36 + x] = 2;
    const r = findEscape(esc(m, occ, 10, 10))!;
    expect(total(r)).toBe(2000);
    expect(r[r.length - 1]!.y).toBeGreaterThanOrEqual(10);
    expect(r[0]).toEqual({ x: 9, y: 10, cost: 1000 }); // (8,10) has the lowest index among flat cost-2000 nodes
  });

  it("the unit's own tiles do not block", () => {
    const m = flat(12, 12);
    const occ = new Int16Array(144);
    occupy(m, occ, 1, 5, 5);
    const r = findEscape(esc(m, occ, 5, 5))!;
    expect(r).toEqual([
      { x: 5, y: 4, cost: 1000 },
      { x: 5, y: 3, cost: 1000 },
    ]);
  });

  it('is deterministic', () => {
    const m = flat(36, 24);
    const occ = new Int16Array(36 * 24);
    occupy(m, occ, 2, 12, 8);
    const a = findEscape(esc(m, occ, 10, 10));
    const b = findEscape(esc(m, occ, 10, 10));
    expect(a).toEqual(b);
  });
});
