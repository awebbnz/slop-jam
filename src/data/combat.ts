// Combat tuning shared by the sim. All numbers are placeholders (docs/02-gameplay.md).
// Whole numbers only: tiles, ticks, basis points.
import type { CombatTuning } from '../sim/types';

export const COMBAT: CombatTuning = {
  /**
   * Safety cap (S8b): 300 s at 20 ticks per second. Reaching it is a draw ('timeout'); there is no
   * HP tiebreak. Battles should end by elimination long before this.
   */
  maxTicks: 6000,
  /**
   * Defensive release (S8b anti-stalemate): once no unit on either side has fired for this many
   * ticks, every Defensive unit acts as Balanced for the rest of the battle (20 s).
   */
  defensiveReleaseTicks: 400,
  /** Every unit occupies a footprint x footprint block of tiles. */
  footprint: 2,
  /** Extra movement cost per step climbed, in basis points of the step (5000 = +50%). Downhill is free. */
  slopeCostBp: 5000,
  /** Sight is the unit's range plus this many tiles. */
  sightBonus: 2,
  /** Extra sight per step of height the viewer stands on, in tiles. */
  sightPerStep: 2,
  /** Extra range per step the shooter stands above its target, in tiles. */
  highGroundRangePerStep: 2,
  /** Cap on the high-ground range bonus, in tiles. */
  highGroundRangeMax: 4,
  /** A tile this many steps above the higher of two units blocks line of sight between them. */
  losBlockSteps: 2,
  /** Ticks a unit waits before planning again after it found no step to take. */
  repathWaitTicks: 5,
  /** Hooks may trigger damage that triggers hooks; beyond this nesting depth hooks are skipped. */
  maxHookDepth: 4,
  /** Reaction delay before a unit evades a landing marker, in ticks. */
  evadeDelayTicks: 8,
  /** How far (tiles, Chebyshev) an evading unit searches for a safe block. */
  evadeSearchRadius: 4,
  /** Aggressive units evade only below 50% HP or when the shell alone is lethal. */
  aggressiveEvadeHpBp: 5000,
  /** Splash damage falls off to 50% at the edge of the radius. */
  splashEdgeBp: 5000,
  /** Bombs fired while walking reload at half speed (interval x2). */
  slowFireBp: 20000,
  /** Shells, bombs and missiles hitting a unit inside a live shield bubble are halved. */
  shieldShellBp: 5000,
  /** Defensive stance leash, in tiles from the starting block. */
  leashTiles: 4,
  /** Kill XP per point of the victim's cost (docs/04-progression.md: cost x 10). */
  xpPerCost: 10,
  /** Pending kill XP banks after 10 s alive. */
  xpBankTicks: 200,
};
