// The default rule set: the data files bundled into one SimRules value.
import { COMBAT } from '../data/combat';
import { EFFECTS } from '../data/effects';
import { UPGRADE_EFFECTS } from '../data/upgrades';
import { UNITS, WEAPONS } from '../data/units';
import type { SimRules } from './types';

export const DEFAULT_RULES: SimRules = {
  units: UNITS,
  weapons: WEAPONS,
  effects: { ...EFFECTS, ...UPGRADE_EFFECTS },
  tuning: COMBAT,
};
