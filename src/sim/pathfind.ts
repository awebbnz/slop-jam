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
  void map; void fromX; void fromY; void toX; void toY; void slopeCostBp;
  throw new Error('not implemented');
}

/** True if a unit with id selfId may stand with its block origin at (x, y). */
export function blockFree(map: HeightMap, occ: Int16Array, selfId: number, x: number, y: number): boolean {
  void map; void occ; void selfId; void x; void y;
  throw new Error('not implemented');
}

/**
 * True if the single step from (fromX, fromY) to the adjacent (toX, toY) is allowed: the
 * destination is in bounds and free, and for a diagonal both orthogonal neighbours are free.
 */
export function canStep(map: HeightMap, occ: Int16Array, selfId: number, fromX: number, fromY: number, toX: number, toY: number): boolean {
  void map; void occ; void selfId; void fromX; void fromY; void toX; void toY;
  throw new Error('not implemented');
}

export function findPath(req: PathRequest): PathResult {
  void req;
  throw new Error('not implemented');
}
