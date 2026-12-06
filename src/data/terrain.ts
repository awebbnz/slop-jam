// Terrain generation tuning. All numbers are placeholders (docs/02-gameplay.md, Terrain).
// Whole numbers only: fractions are in basis points (10000 = 1.0).

export const TERRAIN = {
  width: 18,
  height: 12,
  /** No pits: 0 is the flat baseline, hills rise to maxHeight. */
  minHeight: 0,
  maxHeight: 3,
  /** Max height difference between any two of the 8 neighbours of a tile (orthogonal and diagonal). */
  maxNeighbourDiff: 1,
  /** A tile counts as high ground at this height or above. */
  highGroundMinHeight: 2,
  /** Each half needs at least this many high-ground tiles. */
  minHighGroundTilesPerHalf: 6,
  /** Max difference between the two halves' average heights, in basis points of one step (7500 = 0.75). */
  maxHalfAverageDiffBp: 7500,
  /** Max share of a half's tiles at the top height (maxHeight), in basis points (4000 = 40%). */
  maxExtremeShareBp: 4000,
  /** Minimum width of a passable corridor crossing the midline. */
  minMidlineCorridorWidth: 2,
  /** Deterministic re-roll attempts before giving up (generator must then throw). */
  maxRerolls: 200,
} as const;
