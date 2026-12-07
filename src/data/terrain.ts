// Terrain generation tuning. All numbers are placeholders (docs/02-gameplay.md, Terrain).
// Whole numbers only: fractions are in basis points (10000 = 1.0).

export const TERRAIN = {
  /**
   * Board size in tiles (S8b: 72 x 48, was 36 x 24). The only place the board size is set: every
   * other module reads map.width / map.height (or these two fields when it has no map yet).
   * Side A owns rows 0 .. height/2 - 1, side B the rest. Both must stay even.
   */
  width: 72,
  height: 48,
  /** No pits: 0 is the flat baseline, hills rise to maxHeight. */
  minHeight: 0,
  maxHeight: 5,
  /** Max height difference between any two of the 8 neighbours of a tile (orthogonal and diagonal). */
  maxNeighbourDiff: 1,
  /** A tile counts as high ground at this height or above. */
  highGroundMinHeight: 3,
  /** Each half needs at least this many high-ground tiles (24 on the 36 x 12 half, scaled by area). */
  minHighGroundTilesPerHalf: 96,
  /** Max difference between the two halves' average heights, in basis points of one step (15000 = 1.5). */
  maxHalfAverageDiffBp: 15000,
  /** Max share of a half's tiles at the top height (maxHeight), in basis points (4000 = 40%). */
  maxExtremeShareBp: 4000,
  /** Minimum width of a passable corridor crossing the midline. */
  minMidlineCorridorWidth: 4,
  /** Number of hills in the raw field: rng.range(featuresMin, featuresMax), inclusive. */
  featuresMin: 10,
  featuresMax: 16,
  /** A hill's radius is (amp + rng.range(radiusExtraMin, radiusExtraMax)) * radiusScale tiles. */
  radiusExtraMin: 1,
  radiusExtraMax: 3,
  /** Scales hill radius so hills stay broad on the bigger board (1 on 36 x 24). */
  radiusScale: 2,
  /** Deterministic re-roll attempts before giving up (generator must then throw). */
  maxRerolls: 200,
} as const;
