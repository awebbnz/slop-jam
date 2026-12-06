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
// GOAL: any node for which isGoal(x, y) is true (the start counts: then steps is empty).
// HEURISTIC (admissible): STEP_ORTHO * max(0, chebyshev(node, target) - goalRadius).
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
  /** Upper bound, in tiles (Chebyshev), on how far from the target a goal node can be. */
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

export function findPath(req: PathRequest): PathResult {
  const { map, occ, selfId, fromX, fromY, targetX, targetY, goalRadius, slopeCostBp } = req;
  const w = map.width;
  const n = w * map.height;
  const INF = 0x7fffffff;

  const hOf = (idx: number): number => {
    const x = idx % w;
    const y = (idx - x) / w;
    const dx = x > targetX ? x - targetX : targetX - x;
    const dy = y > targetY ? y - targetY : targetY - y;
    const d = (dx > dy ? dx : dy) - goalRadius;
    return d > 0 ? STEP_ORTHO * d : 0;
  };

  const startIdx = fromY * w + fromX;
  if (req.isGoal(fromX, fromY)) return { found: true, steps: [] };

  const g = new Int32Array(n).fill(INF);
  const parent = new Int32Array(n).fill(-1);
  const closed = new Uint8Array(n);

  // Binary min-heap of (f, node); h is recomputed from the node for tie-breaking.
  let cap = 64;
  let heapF = new Int32Array(cap);
  let heapN = new Int32Array(cap);
  let size = 0;
  const less = (f1: number, n1: number, f2: number, n2: number): boolean => {
    if (f1 !== f2) return f1 < f2;
    const h1 = hOf(n1);
    const h2 = hOf(n2);
    if (h1 !== h2) return h1 < h2;
    return n1 < n2;
  };
  const push = (f: number, node: number): void => {
    if (size === cap) {
      cap *= 2;
      const nf = new Int32Array(cap);
      const nn = new Int32Array(cap);
      nf.set(heapF);
      nn.set(heapN);
      heapF = nf;
      heapN = nn;
    }
    let i = size++;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!less(f, node, heapF[p]!, heapN[p]!)) break;
      heapF[i] = heapF[p]!;
      heapN[i] = heapN[p]!;
      i = p;
    }
    heapF[i] = f;
    heapN[i] = node;
  };
  const popNode = (): number => {
    const top = heapN[0]!;
    size--;
    if (size > 0) {
      const f = heapF[size]!;
      const node = heapN[size]!;
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= size) break;
        if (c + 1 < size && less(heapF[c + 1]!, heapN[c + 1]!, heapF[c]!, heapN[c]!)) c++;
        if (!less(heapF[c]!, heapN[c]!, f, node)) break;
        heapF[i] = heapF[c]!;
        heapN[i] = heapN[c]!;
        i = c;
      }
      heapF[i] = f;
      heapN[i] = node;
    }
    return top;
  };

  const buildSteps = (endIdx: number): PathStep[] => {
    const rev: number[] = [];
    for (let c = endIdx; c !== startIdx; c = parent[c]!) rev.push(c);
    const steps: PathStep[] = [];
    let px = fromX;
    let py = fromY;
    for (let k = rev.length - 1; k >= 0; k--) {
      const idx = rev[k]!;
      const x = idx % w;
      const y = (idx - x) / w;
      steps.push({ x, y, cost: stepCost(map, px, py, x, y, slopeCostBp) });
      px = x;
      py = y;
    }
    return steps;
  };

  g[startIdx] = 0;
  push(hOf(startIdx), startIdx);

  while (size > 0) {
    const cur = popNode();
    if (closed[cur]) continue;
    closed[cur] = 1;
    const cx = cur % w;
    const cy = (cur - cx) / w;
    if (req.isGoal(cx, cy)) return { found: true, steps: buildSteps(cur) };
    const gc = g[cur]!;
    for (let d = 0; d < 8; d++) {
      const nx = cx + DIR_X[d]!;
      const ny = cy + DIR_Y[d]!;
      if (!canStep(map, occ, selfId, cx, cy, nx, ny)) continue;
      const ni = ny * w + nx;
      if (closed[ni]) continue;
      const ng = gc + stepCost(map, cx, cy, nx, ny, slopeCostBp);
      if (ng < g[ni]!) {
        g[ni] = ng;
        parent[ni] = cur;
        push(ng + hOf(ni), ni);
      }
    }
  }

  // No goal reachable: walk to the closed node with the lowest (h, g, index).
  let best = startIdx;
  let bestH = hOf(startIdx);
  let bestG = 0;
  for (let i = 0; i < n; i++) {
    if (!closed[i]) continue;
    const h = hOf(i);
    const gi = g[i]!;
    if (h < bestH || (h === bestH && gi < bestG)) {
      best = i;
      bestH = h;
      bestG = gi;
    }
  }
  return { found: false, steps: best === startIdx ? [] : buildSteps(best) };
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
  const n = w * map.height;
  const INF = 0x7fffffff;
  const startIdx = fromY * w + fromX;

  const g = new Int32Array(n).fill(INF);
  const parent = new Int32Array(n).fill(-1);
  const closed = new Uint8Array(n);

  // Binary min-heap of (g, node).
  let cap = 64;
  let heapG = new Int32Array(cap);
  let heapN = new Int32Array(cap);
  let size = 0;
  const less = (g1: number, n1: number, g2: number, n2: number): boolean => (g1 !== g2 ? g1 < g2 : n1 < n2);
  const push = (gv: number, node: number): void => {
    if (size === cap) {
      cap *= 2;
      const ng = new Int32Array(cap);
      const nn = new Int32Array(cap);
      ng.set(heapG);
      nn.set(heapN);
      heapG = ng;
      heapN = nn;
    }
    let i = size++;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!less(gv, node, heapG[p]!, heapN[p]!)) break;
      heapG[i] = heapG[p]!;
      heapN[i] = heapN[p]!;
      i = p;
    }
    heapG[i] = gv;
    heapN[i] = node;
  };
  const popNode = (): number => {
    const top = heapN[0]!;
    size--;
    if (size > 0) {
      const gv = heapG[size]!;
      const node = heapN[size]!;
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= size) break;
        if (c + 1 < size && less(heapG[c + 1]!, heapN[c + 1]!, heapG[c]!, heapN[c]!)) c++;
        if (!less(heapG[c]!, heapN[c]!, gv, node)) break;
        heapG[i] = heapG[c]!;
        heapN[i] = heapN[c]!;
        i = c;
      }
      heapG[i] = gv;
      heapN[i] = node;
    }
    return top;
  };

  const buildSteps = (endIdx: number): PathStep[] => {
    const rev: number[] = [];
    for (let c = endIdx; c !== startIdx; c = parent[c]!) rev.push(c);
    const steps: PathStep[] = [];
    let px = fromX;
    let py = fromY;
    for (let k = rev.length - 1; k >= 0; k--) {
      const idx = rev[k]!;
      const x = idx % w;
      const y = (idx - x) / w;
      steps.push({ x, y, cost: stepCost(map, px, py, x, y, slopeCostBp) });
      px = x;
      py = y;
    }
    return steps;
  };

  g[startIdx] = 0;
  push(0, startIdx);

  while (size > 0) {
    const cur = popNode();
    if (closed[cur]) continue;
    closed[cur] = 1;
    const cx = cur % w;
    const cy = (cur - cx) / w;
    if (cur !== startIdx && req.isSafe(cx, cy)) return buildSteps(cur);
    const gc = g[cur]!;
    for (let d = 0; d < 8; d++) {
      const nx = cx + DIR_X[d]!;
      const ny = cy + DIR_Y[d]!;
      const adx = nx > fromX ? nx - fromX : fromX - nx;
      const ady = ny > fromY ? ny - fromY : fromY - ny;
      if ((adx > ady ? adx : ady) > maxRadius) continue;
      if (!canStep(map, occ, selfId, cx, cy, nx, ny)) continue;
      const ni = ny * w + nx;
      if (closed[ni]) continue;
      const ng = gc + stepCost(map, cx, cy, nx, ny, slopeCostBp);
      if (ng > maxCost) continue;
      if (ng < g[ni]!) {
        g[ni] = ng;
        parent[ni] = cur;
        push(ng, ni);
      }
    }
  }
  return null;
}
