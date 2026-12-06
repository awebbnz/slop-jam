// Unit and weapon definitions (docs/02-gameplay.md, Weapons and Unit roster). Placeholders.
// Whole numbers only. Speed is in millitiles per tick: tiles per second * 50.
import type { UnitDef, UnitKind, WeaponKind, WeaponKindDef, WeaponMount } from '../sim/types';

export const WEAPONS: Readonly<Record<WeaponKind, WeaponKindDef>> = {} as Record<WeaponKind, WeaponKindDef>;

/** Close-defence machine gun carried by Bruno, Sparky, Boomer and Stompy. */
export const SECONDARY_MG: WeaponMount = { weapon: 'mg', damage: 3, salvo: 1, interval: 6, range: 4 };

export const UNITS: Readonly<Record<UnitKind, UnitDef>> = {} as Record<UnitKind, UnitDef>;
