// Effect definitions that exist before upgrades (S6 adds src/data/upgrades.ts).
// Placeholders, docs/02-gameplay.md "Fallen units return as Wrecked". Basis points.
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
};
