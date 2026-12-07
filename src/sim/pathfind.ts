// A* for 2x2 units on the height grid. Pure and deterministic: same inputs, same path, in every
// JS engine. Nodes are block origins (x, y) with 0 <= x <= width - 2 and 0 <= y <= height - 2.
//
// MOVES: eight directions, one tile at a time.
// COST of a step from block a to block b (stepCost):
//   base = STEP_ORTHO (1000) for an orthogonal step, STEP_DIAG (1414) for a diagonal one
//   up   = max(0, blockHeight(b) - blockHeight(a))        (downhill is free)
//   cost = floor(base * (BP + slopeCostBp * up) / BP)
// BLOCKING: a block origin is free for the mover if all four of its tiles t satisfy
//   occ[t] === 0 || occ[t] === selfId.   (occ index is y * width + x, like HeightMap.heights)
//   A diagonal step from (x, y) to (x + dx, y + dy) also needs both (x + dx, y) and (x, y + dy)
//   to be free block origins (no squeezing between units). The start is never checked.
// GOAL: any node for which isGoal(x, y) is true (the start counts: then steps is empty). Apart
//   from the start, isGoal is only asked for nodes with |x - targetX| <= goalRadius and
//   |y - targetY| <= goalRadius (h = 0): callers must not accept goals outside that box.
// HEURISTIC (admissible, consistent): octile distance on the radius-reduced deltas:
//   dx' = max(0, |x - targetX| - goalRadius), dy' = max(0, |y - targetY| - goalRadius),
//   h = STEP_ORTHO * max(dx', dy') + (STEP_DIAG - STEP_ORTHO) * min(dx', dy').
// ORDER: the open set is a binary heap ordered by (f, then h, then node index y * width + x),
//   all ascending. Neighbours are expanded in the order N, NE, E, SE, S, SW, W, NW where N is
//   (0, -1), E is (+1, 0). A node is closed when popped; a neighbour is updated only when the new
//   g is strictly lower.
// NO PATH: if no goal node can be reached, found is false and steps leads to the closed node with
//   the lowest (h, then g, then node index); steps is empty if that is the start.
// No floats, no Math.sqrt, no Math.random, no Map/Set iteration, no reliance on sort().
import { BP, STEP_DIAG, STEP_ORTHO } from './fixed';
import { blockHeight, blockInBounds } from './types';
import type { HeightMap } from './types';

export interface PathRequest {
  readonly map: HeightMap;
  /** Unit id per tile (0 = empty), length width * height. */
  readonly occ: Int16Array;
  /** Id of the moving unit: its own tiles do not block it. */
  readonly selfId: number;
  readonly fromX: number;
  readonly fromY: number;
  /** Point the heuristic measures to (the target unit's block origin). */
  readonly targetX: number;
  readonly targetY: number;
  /** Upper bound, in tiles (Chebyshev), on how far from the target a goal node can be (isGoal is not asked outside it). */
  readonly goalRadius: number;
  /** Extra cost per step climbed, in basis points (CombatTuning.slopeCostBp). */
  readonly slopeCostBp: number;
  isGoal(x: number, y: number): boolean;
}

export interface PathStep {
  readonly x: number;
  readonly y: number;
  /** Cost of the step that enters this node, in millitiles. */
  readonly cost: number;
}

export interface PathResult {
  /** True if steps ends on a goal node (or the start is a goal). */
  readonly found: boolean;
  /** Nodes after the start, in order. */
  readonly steps: PathStep[];
}

/** Cost in millitiles of one step between adjacent block origins (see COST above). */
export function stepCost(map: HeightMap, fromX: number, fromY: number, toX: number, toY: number, slopeCostBp: number): number {
  const base = fromX !== toX && fromY !== toY ? STEP_DIAG : STEP_ORTHO;
  const diff = blockHeight(map, toX, toY) - blockHeight(map, fromX, fromY);
  const up = diff > 0 ? diff : 0;
  return Math.floor((base * (BP + slopeCostBp * up)) / BP);
}

/** True if a unit with id selfId may stand with its block origin at (x, y). */
export function blockFree(map: HeightMap, occ: Int16Array, selfId: number, x: number, y: number): boolean {
  if (!blockInBounds(map, x, y)) return false;
  const i = y * map.width + x;
  const w = map.width;
  const a = occ[i]!;
  const b = occ[i + 1]!;
  const c = occ[i + w]!;
  const d = occ[i + w + 1]!;
  return (
    (a === 0 || a === selfId) && (b === 0 || b === selfId) && (c === 0 || c === selfId) && (d === 0 || d === selfId)
  );
}

/**
 * True if the single step from (fromX, fromY) to the adjacent (toX, toY) is allowed: the
 * destination is in bounds and free, and for a diagonal both orthogonal neighbours are free.
 */
export function canStep(map: HeightMap, occ: Int16Array, selfId: number, fromX: number, fromY: number, toX: number, toY: number): boolean {
  const dx = toX - fromX;
  const dy = toY - fromY;
  if (dx < -1 || dx > 1 || dy < -1 || dy > 1 || (dx === 0 && dy === 0)) return false;
  if (!blockFree(map, occ, selfId, toX, toY)) return false;
  if (dx !== 0 && dy !== 0) {
    if (!blockFree(map, occ, selfId, toX, fromY)) return false;
    if (!blockFree(map, occ, selfId, fromX, toY)) return false;
  }
  return true;
}

// N, NE, E, SE, S, SW, W, NW
const DIR_X = [0, 1, 1, 1, 0, -1, -1, -1];
const DIR_Y = [-1, -1, 0, 1, 1, 1, 0, -1];

// ---- Scratch buffers (reused across calls; not part of any hashed state) ------------------------
// g / parent / closed are valid for a node only if its stamp equals the current generation, so
// nothing needs clearing between calls. Buffers grow to the largest map seen. Not re-entrant: an
// isGoal / isSafe callback must not call findPath / findEscape.
let scratchN = 0;
let gArr = new Int32Array(0);
let parentArr = new Int32Array(0);
let gStamp = new Int32Array(0); // g / parent valid when === gen
let closedStamp = new Int32Array(0); // closed when === gen
let heapPos = new Int32Array(0); // heap slot of an open node
let gen = 0;

function beginSearch(n: number): number {
  if (n > scratchN) {
    scratchN = n;
    gArr = new Int32Array(n);
    parentArr = new Int32Array(n);
    gStamp = new Int32Array(n);
    closedStamp = new Int32Array(n);
    heapPos = new Int32Array(n);
    gen = 0;
  }
  if (gen >= 0x7ffffff0) {
    gStamp.fill(0);
    closedStamp.fill(0);
    gen = 0;
  }
  return ++gen;
}

// Binary min-heap ordered by (f, h, node) ascending, with decrease-key: each node is in the heap at
// most once and heapPos[node] is its slot (valid while the node is open, i.e. its g stamp is the
// current generation and it is not closed). A node's key only ever decreases (g strictly lower,
// same h), so the pop order is the same as with one entry per update. f and h are packed into one
// exact integer key = f * H_SPAN + h (h < H_SPAN = 2^21 millitiles and f < 2^32 keep the key
// below 2^53, so the double holds it exactly); ties on the key fall back to the node index.
const H_SPAN = 0x200000;
let heapCap = 1024;
let heapK = new Float64Array(heapCap);
let heapN = new Int32Array(heapCap);
let heapSize = 0;

/** Insert node, or lower its key if it is already open (inHeap). */
function heapPush(f: number, h: number, node: number, inHeap: boolean): void {
  let i: number;
  if (inHeap) {
    i = heapPos[node]!;
  } else {
    if (heapSize === heapCap) {
      heapCap *= 2;
      const nk = new Float64Array(heapCap);
      const nn = new Int32Array(heapCap);
      nk.set(heapK);
      nn.set(heapN);
      heapK = nk;
      heapN = nn;
    }
    i = heapSize++;
  }
  const k = f * H_SPAN + h;
  while (i > 0) {
    const p = (i - 1) >> 1;
    const pk = heapK[p]!;
    const pn = heapN[p]!;
    if (k > pk || (k === pk && node > pn)) break;
    heapK[i] = pk;
    heapN[i] = pn;
    heapPos[pn] = i;
    i = p;
  }
  heapK[i] = k;
  heapN[i] = node;
  heapPos[node] = i;
}

function heapPop(): number {
  const top = heapN[0]!;
  const size = --heapSize;
  if (size > 0) {
    const k = heapK[size]!;
    const node = heapN[size]!;
    let i = 0;
    for (;;) {
      let c = 2 * i + 1;
      if (c >= size) break;
      let ck = heapK[c]!;
      let cn = heapN[c]!;
      if (c + 1 < size) {
        const rk = heapK[c + 1]!;
        const rn = heapN[c + 1]!;
        if (rk < ck || (rk === ck && rn < cn)) {
          c++;
          ck = rk;
          cn = rn;
        }
      }
      if (ck > k || (ck === k && cn > node)) break;
      heapK[i] = ck;
      heapN[i] = cn;
      heapPos[cn] = i;
      i = c;
    }
    heapK[i] = k;
    heapN[i] = node;
    heapPos[node] = i;
  }
  return top;
}

/** True if all four tiles of the block with origin index i are empty or owned by selfId. */
function freeAt(occ: Int16Array, w: number, selfId: number, i: number): boolean {
  const a = occ[i]!;
  if (a !== 0 && a !== selfId) return false;
  const b = occ[i + 1]!;
  if (b !== 0 && b !== selfId) return false;
  const c = occ[i + w]!;
  if (c !== 0 && c !== selfId) return false;
  const d = occ[i + w + 1]!;
  return d === 0 || d === selfId;
}

/**
 * Block heights (max of the four tiles) per block origin index, computed once per HeightMap and
 * cached (maps are never mutated after generation). Entries for x = width - 1 or y = height - 1
 * are never read.
 */
const blockHeightCache = new WeakMap<HeightMap, Int8Array>();
function blockHeights(map: HeightMap): Int8Array {
  let bh = blockHeightCache.get(map);
  if (bh !== undefined) return bh;
  const w = map.width;
  const hts = map.heights;
  bh = new Int8Array(w * map.height);
  for (let y = 0; y + 1 < map.height; y++) {
    for (let x = 0; x + 1 < w; x++) {
      const i = y * w + x;
      let m = hts[i]!;
      const b = hts[i + 1]!;
      if (b > m) m = b;
      const c = hts[i + w]!;
      if (c > m) m = c;
      const d = hts[i + w + 1]!;
      bh[i] = d > m ? d : m;
    }
  }
  blockHeightCache.set(map, bh);
  return bh;
}

function buildStepsFrom(map: HeightMap, startIdx: number, endIdx: number, slopeCostBp: number): PathStep[] {
  const w = map.width;
  const rev: number[] = [];
  for (let c = endIdx; c !== startIdx; c = parentArr[c]!) rev.push(c);
  const steps: PathStep[] = [];
  let px = startIdx % w;
  let py = (startIdx - px) / w;
  for (let k = rev.length - 1; k >= 0; k--) {
    const idx = rev[k]!;
    const x = idx % w;
    const y = (idx - x) / w;
    steps.push({ x, y, cost: stepCost(map, px, py, x, y, slopeCostBp) });
    px = x;
    py = y;
  }
  return steps;
}

export function findPath(req: PathRequest): PathResult {
  const { map, occ, selfId, fromX, fromY, targetX, targetY, goalRadius, slopeCostBp } = req;
  const w = map.width;
  const maxX = w - 2;
  const maxY = map.height - 2;
  const n = w * map.height;
  const bh = blockHeights(map);
  const dd = STEP_DIAG - STEP_ORTHO;

  const hXY = (x: number, y: number): number => {
    let dx = (x > targetX ? x - targetX : targetX - x) - goalRadius;
    let dy = (y > targetY ? y - targetY : targetY - y) - goalRadius;
    if (dx < 0) dx = 0;
    if (dy < 0) dy = 0;
    return dx > dy ? STEP_ORTHO * dx + dd * dy : STEP_ORTHO * dy + dd * dx;
  };
  const hOf = (idx: number): number => {
    const x = idx % w;
    return hXY(x, (idx - x) / w);
  };

  const startIdx = fromY * w + fromX;
  if (req.isGoal(fromX, fromY)) return { found: true, steps: [] };

  const G = beginSearch(n);
  heapSize = 0;
  const g = gArr;
  const parent = parentArr;
  const gs = gStamp;
  const cs = closedStamp;

  g[startIdx] = 0;
  gs[startIdx] = G;
  const h0 = hOf(startIdx);
  heapPush(h0, h0, startIdx, false);

  while (heapSize > 0) {
    const cur = heapPop();
    cs[cur] = G;
    const cx = cur % w;
    const cy = (cur - cx) / w;
    if (hXY(cx, cy) === 0 && req.isGoal(cx, cy)) return { found: true, steps: buildStepsFrom(map, startIdx, cur, slopeCostBp) };
    const gc = g[cur]!;
    const hc = bh[cur]!;
    for (let d = 0; d < 8; d++) {
      const dx = DIR_X[d]!;
      const dy = DIR_Y[d]!;
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || ny < 0 || nx > maxX || ny > maxY) continue;
      const ni = cur + dy * w + dx;
      if (cs[ni] === G) continue;
      if (!freeAt(occ, w, selfId, ni)) continue;
      let base = STEP_ORTHO;
      if (dx !== 0 && dy !== 0) {
        if (!freeAt(occ, w, selfId, cur + dx)) continue;
        if (!freeAt(occ, w, selfId, cur + dy * w)) continue;
        base = STEP_DIAG;
      }
      const diff = bh[ni]! - hc;
      const ng = gc + (diff > 0 ? Math.floor((base * (BP + slopeCostBp * diff)) / BP) : base);
      const open = gs[ni] === G;
      if (!open || ng < g[ni]!) {
        g[ni] = ng;
        gs[ni] = G;
        parent[ni] = cur;
        const h = hXY(nx, ny);
        heapPush(ng + h, h, ni, open);
      }
    }
  }

  // No goal reachable: walk to the closed node with the lowest (h, g, index).
  let best = startIdx;
  let bestH = hOf(startIdx);
  let bestG = 0;
  for (let i = 0; i < n; i++) {
    if (cs[i] !== G) continue;
    const h = hOf(i);
    const gi = g[i]!;
    if (h < bestH || (h === bestH && gi < bestG)) {
      best = i;
      bestH = h;
      bestG = gi;
    }
  }
  return { found: false, steps: best === startIdx ? [] : buildStepsFrom(map, startIdx, best, slopeCostBp) };
}

// ---- Escape search (evade rule) ----------------------------------------------------------------

export interface EscapeRequest {
  readonly map: HeightMap;
  readonly occ: Int16Array;
  readonly selfId: number;
  readonly fromX: number;
  readonly fromY: number;
  /** Only nodes with chebyshev(node, from) <= maxRadius are explored. */
  readonly maxRadius: number;
  /** Only nodes whose path cost g <= maxCost (millitiles) are explored or returned. */
  readonly maxCost: number;
  readonly slopeCostBp: number;
  /** A node the unit would be safe at. The start node is never a goal. */
  isSafe(x: number, y: number): boolean;
}

/**
 * Cheapest way out of a blast (Dijkstra). Moves, step costs and blocking exactly as findPath
 * (canStep, stepCost). ORDER: the open set is a binary heap ordered by (g, then node index
 * y * width + x), ascending; neighbours expanded in the order N, NE, E, SE, S, SW, W, NW; a node
 * is closed when popped; a neighbour is updated only when the new g is strictly lower; a
 * neighbour with chebyshev distance to the start > maxRadius, or with new g > maxCost, is
 * skipped. The first popped node (other than the start) for which isSafe is true is the
 * answer: returns its steps (as PathStep[], like findPath), or null if no such node is found.
 */
export function findEscape(req: EscapeRequest): PathStep[] | null {
  const { map, occ, selfId, fromX, fromY, maxRadius, maxCost, slopeCostBp } = req;
  const w = map.width;
  const maxX = w - 2;
  const maxY = map.height - 2;
  const n = w * map.height;
  const bh = blockHeights(map);
  const startIdx = fromY * w + fromX;

  const G = beginSearch(n);
  heapSize = 0;
  const g = gArr;
  const parent = parentArr;
  const gs = gStamp;
  const cs = closedStamp;

  g[startIdx] = 0;
  gs[startIdx] = G;
  heapPush(0, 0, startIdx, false);

  while (heapSize > 0) {
    const cur = heapPop();
    cs[cur] = G;
    const cx = cur % w;
    const cy = (cur - cx) / w;
    if (cur !== startIdx && req.isSafe(cx, cy)) return buildStepsFrom(map, startIdx, cur, slopeCostBp);
    const gc = g[cur]!;
    const hc = bh[cur]!;
    for (let d = 0; d < 8; d++) {
      const dx = DIR_X[d]!;
      const dy = DIR_Y[d]!;
      const nx = cx + dx;
      const ny = cy + dy;
      const adx = nx > fromX ? nx - fromX : fromX - nx;
      const ady = ny > fromY ? ny - fromY : fromY - ny;
      if ((adx > ady ? adx : ady) > maxRadius) continue;
      if (nx < 0 || ny < 0 || nx > maxX || ny > maxY) continue;
      const ni = cur + dy * w + dx;
      if (cs[ni] === G) continue;
      if (!freeAt(occ, w, selfId, ni)) continue;
      let base = STEP_ORTHO;
      if (dx !== 0 && dy !== 0) {
        if (!freeAt(occ, w, selfId, cur + dx)) continue;
        if (!freeAt(occ, w, selfId, cur + dy * w)) continue;
        base = STEP_DIAG;
      }
      const diff = bh[ni]! - hc;
      const ng = gc + (diff > 0 ? Math.floor((base * (BP + slopeCostBp * diff)) / BP) : base);
      if (ng > maxCost) continue;
      const open = gs[ni] === G;
      if (!open || ng < g[ni]!) {
        g[ni] = ng;
        gs[ni] = G;
        parent[ni] = cur;
        heapPush(ng, 0, ni, open);
      }
    }
  }
  return null;
}
