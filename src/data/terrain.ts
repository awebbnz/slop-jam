// Terrain generation tuning. All numbers are placeholders (docs/02-gameplay.md, Terrain).
// Whole numbers only: fractions are in basis points (10000 = 1.0).

export const TERRAIN = {
  width: 36,
  height: 24,
  /** No pits: 0 is the flat baseline, hills rise to maxHeight. */
  minHeight: 0,
  maxHeight: 5,
  /** Max height difference between any two of the 8 neighbours of a tile (orthogonal and diagonal). */
  maxNeighbourDiff: 1,
  /** A tile counts as high ground at this height or above. */
  highGroundMinHeight: 3,
  /** Each half needs at least this many high-ground tiles. */
  minHighGroundTilesPerHalf: 24,
  /** Max difference between the two halves' average heights, in basis points of one step (15000 = 1.5). */
  maxHalfAverageDiffBp: 15000,
  /** Max share of a half's tiles at the top height (maxHeight), in basis points (4000 = 40%). */
  maxExtremeShareBp: 4000,
  /** Minimum width of a passable corridor crossing the midline. */
  minMidlineCorridorWidth: 4,
  /** Deterministic re-roll attempts before giving up (generator must then throw). */
  maxRerolls: 200,
} as const;
