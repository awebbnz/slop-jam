import { describe, expect, it } from 'vitest';
import { STEP_DIAG, STEP_ORTHO } from '../src/sim/fixed';
import { blockFree, canStep, findEscape, findPath, stepCost } from '../src/sim/pathfind';
import type { PathRequest } from '../src/sim/pathfind';
import { createPrng } from '../src/sim/prng';
import type { HeightMap } from '../src/sim/types';

function flat(width: number, height: number): HeightMap {
  return { width, height, heights: new Int8Array(width * height) };
}

function occupy(map: HeightMap, occ: Int16Array, id: number, x: number, y: number, w = 2, h = 2): void {
  for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) occ[(y + dy) * map.width + x + dx] = id;
}

function req(map: HeightMap, occ: Int16Array, fx: number, fy: number, tx: number, ty: number, r = 0, slope = 5000): PathRequest {
  return {
    map,
    occ,
    selfId: 1,
    fromX: fx,
    fromY: fy,
    targetX: tx,
    targetY: ty,
    goalRadius: r,
    slopeCostBp: slope,
    isGoal: (x, y) => Math.max(Math.abs(x - tx), Math.abs(y - ty)) <= r,
  };
}

const total = (steps: { cost: number }[]): number => steps.reduce((a, s) => a + s.cost, 0);

describe('stepCost', () => {
  it('flat costs', () => {
    const m = flat(6, 6);
    expect(stepCost(m, 1, 1, 2, 1, 5000)).toBe(STEP_ORTHO);
    expect(stepCost(m, 1, 1, 2, 2, 5000)).toBe(STEP_DIAG);
  });
  it('uphill costs more, downhill is free', () => {
    const m = flat(6, 6);
    m.heights[1 * 6 + 3] = 1; // raises block (2,1) and (3,1) etc.
    // block (2,1) covers tiles x2..3, y1..2 -> height 1; block (1,1) covers x1..2 -> 0
    expect(stepCost(m, 1, 1, 2, 1, 5000)).toBe(1500);
    expect(stepCost(m, 1, 0, 2, 1, 5000)).toBe(2121);
    expect(stepCost(m, 2, 1, 1, 1, 5000)).toBe(1000);
  });
  it('block height is the max of the four tiles', () => {
    const m = flat(6, 6);
    m.heights[2 * 6 + 3] = 1; // only the bottom-right tile of block (2,1)
    expect(stepCost(m, 0, 1, 1, 1, 5000)).toBe(1000);
    expect(stepCost(m, 1, 1, 2, 1, 5000)).toBe(1500);
  });
});

describe('blockFree / canStep', () => {
  it('bounds', () => {
    const m = flat(6, 5);
    const occ = new Int16Array(30);
    expect(blockFree(m, occ, 1, 4, 3)).toBe(true);
    expect(blockFree(m, occ, 1, 5, 0)).toBe(false);
    expect(blockFree(m, occ, 1, 0, 4)).toBe(false);
    expect(blockFree(m, occ, 1, -1, 0)).toBe(false);
  });
  it('own tiles do not block, others do', () => {
    const m = flat(6, 6);
    const occ = new Int16Array(36);
    occupy(m, occ, 1, 2, 2);
    expect(blockFree(m, occ, 1, 2, 2)).toBe(true);
    expect(blockFree(m, occ, 1, 3, 3)).toBe(true);
    expect(blockFree(m, occ, 2, 3, 3)).toBe(false);
    expect(blockFree(m, occ, 2, 4, 4)).toBe(true);
  });
  it('requires adjacency', () => {
    const m = flat(6, 6);
    const occ = new Int16Array(36);
    expect(canStep(m, occ, 1, 0, 0, 2, 0)).toBe(false);
    expect(canStep(m, occ, 1, 0, 0, 0, 0)).toBe(false);
    expect(canStep(m, occ, 1, 0, 0, 1, 1)).toBe(true);
  });
  it('diagonal blocked by either orthogonal neighbour', () => {
    const m = flat(8, 8);
    // step (3,2) -> (4,3): neighbours are origins (4,2) and (3,3)
    expect(canStep(m, new Int16Array(64), 1, 3, 2, 4, 3)).toBe(true);
    const d = new Int16Array(64);
    d[2 * 8 + 5] = 2; // tile (5,2) blocks origin (4,2) but not (3,2) or (4,3)
    expect(blockFree(m, d, 1, 4, 3)).toBe(true);
    expect(canStep(m, d, 1, 3, 2, 4, 3)).toBe(false);
    const e = new Int16Array(64);
    e[4 * 8 + 3] = 2; // tile (3,4) blocks origin (3,3) but not (4,3)
    expect(blockFree(m, e, 1, 4, 3)).toBe(true);
    expect(canStep(m, e, 1, 3, 2, 4, 3)).toBe(false);
  });
});

describe('findPath basics', () => {
  it('straight line on flat map', () => {
    const m = flat(12, 6);
    const occ = new Int16Array(72);
    const r = findPath(req(m, occ, 0, 2, 8, 2));
    expect(r.found).toBe(true);
    expect(r.steps.length).toBe(8);
    expect(total(r.steps)).toBe(8000);
    expect(r.steps[7]).toMatchObject({ x: 8, y: 2 });
  });
  it('goal radius stops short', () => {
    const m = flat(12, 6);
    const occ = new Int16Array(72);
    const r = findPath(req(m, occ, 0, 2, 8, 2, 3));
    expect(r.found).toBe(true);
    expect(r.steps.length).toBe(5);
    expect(r.steps[4]).toMatchObject({ x: 5, y: 2 });
  });
  it('start on goal gives empty steps', () => {
    const m = flat(6, 6);
    const r = findPath(req(m, new Int16Array(36), 2, 2, 3, 3, 1));
    expect(r).toEqual({ found: true, steps: [] });
  });
  it('goes around a wall', () => {
    const m = flat(10, 8);
    const occ = new Int16Array(80);
    for (let y = 0; y < 6; y++) occupy(m, occ, 9, 4, y, 2, 1); // wall x4..5, y0..5
    const r = findPath(req(m, occ, 1, 1, 8, 1));
    expect(r.found).toBe(true);
    for (const s of r.steps) expect(blockFree(m, occ, 1, s.x, s.y)).toBe(true);
    expect(r.steps.some((s) => s.y >= 5)).toBe(true);
  });
  it('prefers the cheaper route around a hill', () => {
    const m = flat(12, 9);
    for (let y = 2; y < 7; y++) for (let x = 5; x < 8; x++) m.heights[y * 12 + x] = 1;
    const occ = new Int16Array(108);
    const r = findPath(req(m, occ, 0, 4, 10, 4, 0, 50000));
    expect(r.found).toBe(true);
    // must avoid the hill: no step enters a block overlapping a raised tile
    for (const s of r.steps) {
      const hi = Math.max(m.heights[s.y * 12 + s.x]!, m.heights[s.y * 12 + s.x + 1]!, m.heights[(s.y + 1) * 12 + s.x]!, m.heights[(s.y + 1) * 12 + s.x + 1]!);
      expect(hi).toBe(0);
    }
    // with free climbing it goes straight over
    const r2 = findPath(req(m, occ, 0, 4, 10, 4, 0, 0));
    expect(total(r2.steps)).toBe(10000);
  });
  it('no path: ends at the closest reachable node', () => {
    const m = flat(12, 8);
    const occ = new Int16Array(96);
    for (let y = 0; y < 7; y++) occupy(m, occ, 9, 5, y, 2, 1);
    const r = findPath(req(m, occ, 0, 3, 10, 3));
    expect(r.found).toBe(false);
    const last = r.steps[r.steps.length - 1]!;
    // blocks overlapping x5..6 are blocked, so x=3 is the furthest reachable origin column
    expect(last.x).toBe(3);
    expect(Math.abs(last.y - 3)).toBe(0);
  });
  it('no path and already closest: empty steps', () => {
    const m = flat(8, 8);
    const occ = new Int16Array(64);
    occupy(m, occ, 9, 2, 2, 2, 2); // would be target's neighbourhood
    // ring of blockers around the start at (0,0) making it immobile
    occupy(m, occ, 7, 2, 0, 2, 4);
    occupy(m, occ, 7, 0, 2, 4, 2);
    const r = findPath(req(m, occ, 0, 0, 6, 6));
    expect(r).toEqual({ found: false, steps: [] });
  });
  it('is deterministic across calls', () => {
    const m = flat(12, 8);
    const occ = new Int16Array(96);
    occupy(m, occ, 9, 5, 2, 2, 4);
    const a = findPath(req(m, occ, 0, 3, 10, 3));
    findPath(req(flat(5, 5), new Int16Array(25), 0, 0, 3, 3));
    const b = findPath(req(m, occ, 0, 3, 10, 3));
    const c = findPath(req(m, occ, 0, 3, 10, 3));
    expect(b).toEqual(a);
    expect(c).toEqual(a);
  });
});

function dijkstra(r: PathRequest): number | null {
  const { map } = r;
  const w = map.width;
  const n = w * map.height;
  const dist = new Array<number>(n).fill(Infinity);
  const done = new Array<boolean>(n).fill(false);
  dist[r.fromY * w + r.fromX] = 0;
  for (;;) {
    let u = -1;
    for (let i = 0; i < n; i++) if (!done[i] && dist[i]! < Infinity && (u < 0 || dist[i]! < dist[u]!)) u = i;
    if (u < 0) return null;
    done[u] = true;
    const ux = u % w;
    const uy = Math.floor(u / w);
    if (r.isGoal(ux, uy)) return dist[u]!;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const vx = ux + dx;
        const vy = uy + dy;
        if (!canStep(map, r.occ, r.selfId, ux, uy, vx, vy)) continue;
        const v = vy * w + vx;
        const nd = dist[u]! + stepCost(map, ux, uy, vx, vy, r.slopeCostBp);
        if (nd < dist[v]!) dist[v] = nd;
      }
  }
}

describe('findPath optimality', () => {
  it('matches brute-force Dijkstra on random maps', () => {
    const rng = createPrng(12345);
    let foundCount = 0;
    let notFound = 0;
    for (let iter = 0; iter < 60; iter++) {
      const width = rng.range(6, 12);
      const height = rng.range(6, 10);
      const heights = new Int8Array(width * height);
      for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++) {
          const left = x > 0 ? heights[y * width + x - 1]! : 0;
          const up = y > 0 ? heights[(y - 1) * width + x]! : 0;
          let lo = Math.max(left, up) - 1;
          let hi = Math.min(left, up) + 1;
          if (lo > hi) { lo = Math.max(left, up) - 1; hi = lo; }
          heights[y * width + x] = lo + rng.int(Math.max(0, hi - lo) + 1);
        }
      const map: HeightMap = { width, height, heights };
      const occ = new Int16Array(width * height);
      const blocks = rng.int(width + height);
      for (let b = 0; b < blocks; b++) occupy(map, occ, 2 + rng.int(3), rng.int(width - 1), rng.int(height - 1));
      const fx = rng.int(width - 1);
      const fy = rng.int(height - 1);
      const tx = rng.int(width - 1);
      const ty = rng.int(height - 1);
      // clear the start so it is a sensible position
      occupy(map, occ, 1, fx, fy);
      const radius = rng.int(3);
      const request = req(map, occ, fx, fy, tx, ty, radius, rng.int(3) * 5000);
      const expected = dijkstra(request);
      const res = findPath(request);
      expect(res.found).toBe(expected !== null);
      if (expected !== null) {
        foundCount++;
        expect(total(res.steps)).toBe(expected);
        let px = fx;
        let py = fy;
        for (const s of res.steps) {
          expect(Math.max(Math.abs(s.x - px), Math.abs(s.y - py))).toBe(1);
          expect(canStep(map, occ, 1, px, py, s.x, s.y)).toBe(true);
          expect(s.cost).toBe(stepCost(map, px, py, s.x, s.y, request.slopeCostBp));
          px = s.x;
          py = s.y;
        }
        expect(request.isGoal(px, py)).toBe(true);
      } else {
        notFound++;
      }
    }
    expect(foundCount).toBeGreaterThan(10);
    expect(notFound).toBeGreaterThan(0);
  });
});

describe('findPath performance', () => {
  it('2000 calls on a 36 x 24 map', () => {
    const m = flat(36, 24);
    const occ = new Int16Array(36 * 24);
    occupy(m, occ, 9, 10, 4, 2, 14);
    occupy(m, occ, 9, 22, 6, 2, 16);
    const t0 = performance.now();
    let found = 0;
    for (let i = 0; i < 2000; i++) {
      const r = findPath(req(m, occ, 1 + (i % 5), 1 + (i % 7), 32, 20 - (i % 9)));
      if (r.found) found++;
    }
    const ms = performance.now() - t0;
    console.log(`pathfind perf: 2000 calls in ${ms.toFixed(1)} ms`);
    expect(found).toBe(2000);
    expect(ms).toBeLessThan(2000);
  });
});

describe('findPath scratch buffers', () => {
  // findPath and findEscape reuse module-level buffers (generation stamps, a shared heap) sized to
  // the largest map seen. A result must not depend on which searches ran before it.
  function hilly(width: number, height: number, seed: number): HeightMap {
    const rng = createPrng(seed);
    const heights = new Int8Array(width * height);
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const left = x > 0 ? heights[y * width + x - 1]! : 0;
        const up = y > 0 ? heights[(y - 1) * width + x]! : 0;
        const lo = Math.max(0, Math.max(left, up) - 1);
        const hi = Math.min(5, Math.min(left, up) + 1);
        heights[y * width + x] = hi < lo ? lo : lo + rng.int(hi - lo + 1);
      }
    return { width, height, heights };
  }
  const big = hilly(72, 48, 7);
  const bigOcc = new Int16Array(72 * 48);
  occupy(big, bigOcc, 5, 30, 10, 2, 26);
  const small = hilly(9, 7, 3);
  const smallOcc = new Int16Array(9 * 7);
  occupy(small, smallOcc, 4, 4, 0, 2, 7); // wall: no path from the left to the right side
  const run = () => ({
    big: findPath(req(big, bigOcc, 2, 20, 66, 24, 3)),
    smallNoPath: findPath(req(small, smallOcc, 0, 2, 7, 3)),
    smallEscape: findEscape({
      map: small,
      occ: smallOcc,
      selfId: 1,
      fromX: 1,
      fromY: 1,
      maxRadius: 4,
      maxCost: 6000,
      slopeCostBp: 5000,
      isSafe: (x, y) => x + y >= 5,
    }),
  });

  it('gives the same results whatever ran before, across map sizes', () => {
    const fresh = run();
    expect(fresh.big.found).toBe(true);
    expect(fresh.smallNoPath.found).toBe(false);
    expect(fresh.smallEscape).not.toBeNull();
    // Interleave searches on other sizes, then repeat in a different order.
    findPath(req(flat(120, 80), new Int16Array(120 * 80), 0, 0, 110, 70));
    findPath(req(flat(5, 5), new Int16Array(25), 0, 0, 3, 3));
    const smallNoPath = findPath(req(small, smallOcc, 0, 2, 7, 3));
    const bigAgain = findPath(req(big, bigOcc, 2, 20, 66, 24, 3));
    expect(smallNoPath).toEqual(fresh.smallNoPath);
    expect(bigAgain).toEqual(fresh.big);
    expect(run()).toEqual(fresh);
  });
});
