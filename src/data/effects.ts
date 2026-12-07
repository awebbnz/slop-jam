// Effect definitions that are not upgrades: Wrecked and the statuses applied during a battle.
// Upgrades are in src/data/upgrades.ts. Placeholders. Basis points, ticks.
import type { EffectDef } from '../sim/types';

export const EFFECTS: Readonly<Record<string, EffectDef>> = {
  /** A unit that died last round: +10% damage, -20% max HP, +15% damage taken. */
  wrecked: {
    id: 'wrecked',
    mods: [
      { stat: 'damageBp', addBp: 1000 },
      { stat: 'maxHp', addBp: -2000 },
      { stat: 'damageTakenBp', addBp: 1500 },
    ],
  },
  /** Sticky Bomb: -40% move speed for 2 s. Hitting again refreshes the time, it does not stack. */
  slowed: {
    id: 'slowed',
    mods: [{ stat: 'speed', addBp: -4000 }],
    durationTicks: 40,
  },
  /** Killing Spree: +20% damage per kill this battle, up to 3 kills. */
  spree: {
    id: 'spree',
    mods: [{ stat: 'damageBp', addBp: 2000 }],
    maxStacks: 3,
  },
  /**
   * Earthquake: cannot move, fire or heal for 1 s. The speed modifier freezes the unit (the core
   * only reads `stun` for firing, see StatKey in src/sim/types.ts).
   */
  stunned: {
    id: 'stunned',
    mods: [
      { stat: 'speed', addBp: -10000 },
      { stat: 'stun', add: 1 },
    ],
    durationTicks: 20,
  },
};
