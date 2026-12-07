// Economy and match tuning (docs/02-gameplay.md "Economy", "Match structure"; docs/04-progression.md "XP").
// All numbers are placeholders. Whole numbers only.

export interface EconomyTuning {
  /** Supply each player starts the match with. */
  readonly startingSupply: number;
  /** Supply gained after a battle. */
  readonly incomeWinner: number;
  readonly incomeLoser: number;
  readonly incomeDraw: number;
  /** Per-round deployment cap: capBase + capPerRound * (round - 1), so round 1 has capBase. */
  readonly capBase: number;
  readonly capPerRound: number;
  /** Deployment cost surcharge per level above 1. */
  readonly levelSurcharge: number;
  /** Deployment cost surcharge per full xpSurchargeStep of banked XP. */
  readonly xpSurcharge: number;
  readonly xpSurchargeStep: number;
  /** Extra deployment cost of a Wrecked unit. */
  readonly repairFee: number;
  /** Maximum units in a garage (recruits included). */
  readonly garageSize: number;
  /** Maximum units deployed in one round. */
  readonly deployLimit: number;
  /**
   * Battle damage: the round loser also loses supply equal to the summed base cost of the
   * winner's surviving units, multiplied by this (basis points, 10000 = 100%). Draws: nobody.
   */
  readonly battleDamageBp: number;
  /** The match ends after this round at the latest (more supply wins, equal supply is a draw). */
  readonly maxRounds: number;
  /** Banked XP needed for each level, index = level - 1 (level 1 needs 0). */
  readonly levelXp: readonly number[];
  /** Setup timer choices in seconds; 0 = off. The first entry is the default. */
  readonly setupTimerChoices: readonly number[];
  /** Upgrade cards in a level-up offer (fewer if the unit's pool has fewer it may buy). */
  readonly offerSize: number;
}

export const ECONOMY: EconomyTuning = {
  startingSupply: 30,
  incomeWinner: 8,
  incomeLoser: 5,
  incomeDraw: 6,
  capBase: 10,
  capPerRound: 2,
  levelSurcharge: 1,
  xpSurcharge: 1,
  xpSurchargeStep: 100,
  repairFee: 1,
  garageSize: 20,
  deployLimit: 12,
  battleDamageBp: 10000,
  maxRounds: 10,
  levelXp: [0, 40, 120],
  setupTimerChoices: [0, 60, 90],
  offerSize: 3,
};
