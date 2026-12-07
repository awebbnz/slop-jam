// Deterministic terrain generator and validator. Pure integer maths.
import { TERRAIN } from '../data/terrain';
import { createPrng, type Prng } from './prng';
import { sideOfRow, type HeightMap } from './types';

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** FNV-1a 32-bit over width, height and every height value, returned as uint32. */
export function hashHeightMap(map: HeightMap): number {
  let h = 0x811c9dc5;
  const feed = (v: number): void => {
    h = Math.imul(h ^ (v & 0xff), 0x01000193) >>> 0;
  };
  feed(map.width);
  feed(map.width >> 8);
  feed(map.height);
  feed(map.height >> 8);
  for (let i = 0; i < map.heights.length; i++) feed(map.heights[i]!);
  return h >>> 0;
}

/** Returns a list of human-readable rule violations; empty array means the map is valid. */
export function validateTerrain(map: HeightMap): string[] {
  const errors: string[] = [];
  const { width: W, height: H, heights } = map;
  const T = TERRAIN;

  // Rule 1: dimensions and range.
  if (W !== T.width || H !== T.height) {
    errors.push(`size ${W}x${H} != ${T.width}x${T.height}`);
    return errors;
  }
  if (heights.length !== W * H) {
    errors.push(`heights length ${heights.length} != ${W * H}`);
    return errors;
  }
  for (let i = 0; i < heights.length; i++) {
    const v = heights[i]!;
    if (v < T.minHeight || v > T.maxHeight) {
      errors.push(`height ${v} out of range at index ${i}`);
      return errors;
    }
  }

  const at = (x: number, y: number): number => heights[y * W + x]!;
  const passable = (x1: number, y1: number, x2: number, y2: number): boolean => {
    const d = at(x1, y1) - at(x2, y2);
    return (d < 0 ? -d : d) <= T.maxNeighbourDiff;
  };

  // Rule 2: no sheer cliffs (8 neighbours).
  let cliffs = 0;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          if (!passable(x, y, nx, ny)) cliffs++;
        }
      }
    }
  }
  if (cliffs > 0) errors.push(`${cliffs} neighbour pairs differ by more than ${T.maxNeighbourDiff}`);

  // Rule 3: connectivity (BFS over 4-neighbour passable moves).
  const seen = new Uint8Array(W * H);
  const queue: number[] = [0];
  seen[0] = 1;
  let reached = 1;
  for (let q = 0; q < queue.length; q++) {
    const i = queue[q]!;
    const x = i % W;
    const y = (i - x) / W;
    const tryMove = (nx: number, ny: number): void => {
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) return;
      const ni = ny * W + nx;
      if (seen[ni] || !passable(x, y, nx, ny)) return;
      seen[ni] = 1;
      reached++;
      queue.push(ni);
    };
    tryMove(x + 1, y);
    tryMove(x - 1, y);
    tryMove(x, y + 1);
    tryMove(x, y - 1);
  }
  if (reached !== W * H) errors.push(`only ${reached} of ${W * H} tiles reachable`);

  // Rule 4: midline corridor.
  const lo = H / 2 - 1;
  const hi = H / 2;
  let best = 0;
  let run = 0;
  for (let x = 0; x < W; x++) {
    const stepOk = passable(x, lo, x, hi);
    const sideOk = x === 0 || (passable(x - 1, lo, x, lo) && passable(x - 1, hi, x, hi));
    if (stepOk) {
      run = run > 0 && sideOk ? run + 1 : 1;
      if (run > best) best = run;
    } else {
      run = 0;
    }
  }
  if (best < T.minMidlineCorridorWidth) {
    errors.push(`midline corridor width ${best} < ${T.minMidlineCorridorWidth}`);
  }

  // Rule 5: fairness.
  let sumA = 0;
  let sumB = 0;
  let highA = 0;
  let highB = 0;
  let extA = 0;
  let extB = 0;
  let n = 0;
  for (let y = 0; y < H; y++) {
    const isA = sideOfRow(map, y) === 'A';
    for (let x = 0; x < W; x++) {
      const v = at(x, y);
      const high = v >= T.highGroundMinHeight ? 1 : 0;
      const ext = v === T.maxHeight ? 1 : 0;
      if (isA) {
        sumA += v;
        highA += high;
        extA += ext;
        n++;
      } else {
        sumB += v;
        highB += high;
        extB += ext;
      }
    }
  }
  const diff = sumA > sumB ? sumA - sumB : sumB - sumA;
  if (diff * 10000 > T.maxHalfAverageDiffBp * n) {
    errors.push(`half averages differ too much (sum diff ${diff} over ${n} tiles)`);
  }
  if (highA < T.minHighGroundTilesPerHalf) errors.push(`side A high ground ${highA} < ${T.minHighGroundTilesPerHalf}`);
  if (highB < T.minHighGroundTilesPerHalf) errors.push(`side B high ground ${highB} < ${T.minHighGroundTilesPerHalf}`);
  if (extA * 10000 > T.maxExtremeShareBp * n) errors.push(`side A has too many extreme tiles (${extA}/${n})`);
  if (extB * 10000 > T.maxExtremeShareBp * n) errors.push(`side B has too many extreme tiles (${extB}/${n})`);

  const orphans = countOrphans(heights);
  if (orphans > 0) errors.push(`${orphans} orphan tiles (no orthogonal neighbour at the same height)`);

  return errors;
}

/** Raw field: a few hills (no pits) with integer linear falloff (octagonal distance). */
function rawField(rng: Prng): Int8Array {
  const { width: W, height: H, minHeight, maxHeight } = TERRAIN;
  const field = new Int32Array(W * H);
  const features = rng.range(TERRAIN.featuresMin, TERRAIN.featuresMax);
  for (let f = 0; f < features; f++) {
    const cx = rng.int(W);
    const cy = rng.int(H);
    const amp = rng.range(3, maxHeight);
    const radius = (amp + rng.range(TERRAIN.radiusExtraMin, TERRAIN.radiusExtraMax)) * TERRAIN.radiusScale;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const dx = x > cx ? x - cx : cx - x;
        const dy = y > cy ? y - cy : cy - y;
        // Octagonal distance (integer approximation of a circle) for rounder hills.
        const d = dx > dy ? dx + (dy >> 1) : dy + (dx >> 1);
        if (d >= radius) continue;
        const c = amp - Math.floor((d * amp) / radius);
        field[y * W + x]! += c;
      }
    }
  }
  const out = new Int8Array(W * H);
  for (let i = 0; i < out.length; i++) out[i] = clamp(field[i]!, minHeight, maxHeight);
  return out;
}

/** Lower tiles until every 8-neighbour pair differs by at most maxNeighbourDiff. */
function enforceSlopes(heights: Int8Array): void {
  const { width: W, height: H, maxNeighbourDiff } = TERRAIN;
  let changed = true;
  while (changed) {
    changed = false;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx;
            const ny = y + dy;
            if ((dx === 0 && dy === 0) || nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
            const cap = heights[ny * W + nx]! + maxNeighbourDiff;
            if (heights[i]! > cap) {
              heights[i] = cap;
              changed = true;
            }
          }
        }
      }
    }
  }
}

const ORTHO: readonly (readonly [number, number])[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

/** Orphan: a 1x1 island of its height, i.e. no orthogonal neighbour has the same height (single-tile peak, hole or step). */
function isOrphan(heights: Int8Array, x: number, y: number): boolean {
  const { width: W, height: H } = TERRAIN;
  const h = heights[y * W + x]!;
  for (const [dx, dy] of ORTHO) {
    const nx = x + dx;
    const ny = y + dy;
    if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
    if (heights[ny * W + nx] === h) return false;
  }
  return true;
}

function countOrphans(heights: Int8Array): number {
  const { width: W, height: H } = TERRAIN;
  let n = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (isOrphan(heights, x, y)) n++;
  return n;
}

/**
 * Merge every orphan into a neighbouring height: the most common orthogonal neighbour height
 * (ties to the lower one). Repeats with slope enforcement until stable or the pass limit is hit.
 */
function removeOrphans(heights: Int8Array): void {
  const { width: W, height: H } = TERRAIN;
  for (let pass = 0; pass < 20; pass++) {
    let changed = false;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        if (!isOrphan(heights, x, y)) continue;
        const counts = [0, 0, 0, 0, 0, 0, 0, 0];
        for (const [dx, dy] of ORTHO) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          counts[heights[ny * W + nx]! - TERRAIN.minHeight]!++;
        }
        let best = 0;
        for (let i = 1; i < counts.length; i++) if (counts[i]! > counts[best]!) best = i;
        heights[y * W + x] = best + TERRAIN.minHeight;
        changed = true;
      }
    }
    if (!changed) return;
    enforceSlopes(heights);
  }
}

/** Number of re-rolls used by the most recent successful generateTerrain call (diagnostics only). */
let lastRerolls = 0;
export function lastGenerationRerolls(): number {
  return lastRerolls;
}

/** Deterministic: same seed -> identical map. Throws if no valid map is found within TERRAIN.maxRerolls attempts. */
export function generateTerrain(seed: number): HeightMap {
  for (let k = 0; k < TERRAIN.maxRerolls; k++) {
    const rng = createPrng((seed + Math.imul(k, 0x9e3779b9)) >>> 0);
    const heights = rawField(rng);
    enforceSlopes(heights);
    removeOrphans(heights);
    const map: HeightMap = { width: TERRAIN.width, height: TERRAIN.height, heights };
    if (validateTerrain(map).length === 0) {
      lastRerolls = k;
      return map;
    }
  }
  throw new Error(`generateTerrain: no valid map for seed ${seed} in ${TERRAIN.maxRerolls} attempts`);
}
