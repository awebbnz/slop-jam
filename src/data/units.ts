// Unit and weapon definitions (docs/02-gameplay.md, Weapons and Unit roster). Placeholders.
// Whole numbers only. Speed is in millitiles per tick: tiles per second * 50.
import type { UnitDef, UnitKind, WeaponKind, WeaponKindDef, WeaponMount } from '../sim/types';

/** No special abilities: the defaults most units use. */
const PLAIN = { prefers: [], targeting: 'nearest', tauntRange: 0, shield: 0, shieldRadius: 0, heal: null } as const;

export const WEAPONS: Readonly<Record<WeaponKind, WeaponKindDef>> = {
  mg: {
    kind: 'mg',
    minRange: 0,
    flightTicksMin: 0,
    flightTicksMax: 2,
    splashRadius: 0,
    needsLos: true,
    plantTicks: 0,
    fireWhileMoving: 'yes',
    scatter: 0,
  },
  missile: {
    kind: 'missile',
    minRange: 2,
    flightTicksMin: 10,
    flightTicksMax: 10,
    splashRadius: 1,
    needsLos: true,
    plantTicks: 0,
    fireWhileMoving: 'no',
    scatter: 300,
  },
  bomb: {
    kind: 'bomb',
    minRange: 4,
    flightTicksMin: 20,
    flightTicksMax: 20,
    splashRadius: 2,
    needsLos: false,
    plantTicks: 0,
    fireWhileMoving: 'slow',
    scatter: 400,
  },
  artillery: {
    kind: 'artillery',
    minRange: 6,
    flightTicksMin: 30,
    flightTicksMax: 36,
    splashRadius: 2,
    needsLos: false,
    plantTicks: 10,
    fireWhileMoving: 'no',
    scatter: 500,
  },
  // Patch's wrench (S8b, Aidan): a direct hit like a machine gun (splash 0, lands the tick it is
  // swung), but only while standing still.
  melee: {
    kind: 'melee',
    minRange: 0,
    flightTicksMin: 0,
    flightTicksMax: 0,
    splashRadius: 0,
    needsLos: true,
    plantTicks: 0,
    fireWhileMoving: 'no',
    scatter: 0,
  },
};

/** Patch's melee wrench (S8b, Aidan's choice: light). Range 3 reaches every block touching Patch's. */
export const PATCH_WRENCH: WeaponMount = { weapon: 'melee', damage: 8, salvo: 1, interval: 20, range: 3 };

/** Close-defence machine gun carried by Bruno, Sparky, Boomer and Stompy. */
export const SECONDARY_MG: WeaponMount = { weapon: 'mg', damage: 3, salvo: 1, interval: 6, range: 4 };

export const UNITS: Readonly<Record<UnitKind, UnitDef>> = {
  zippy: {
    ...PLAIN,
    prefers: ['boomer', 'sparky', 'stompy'],
    kind: 'zippy',
    cost: 1,
    maxHp: 40,
    armour: 0,
    speed: 320,
    range: 4,
    primary: { weapon: 'mg', damage: 3, salvo: 1, interval: 4, range: 4 },
    secondary: null,
  },
  pip: {
    ...PLAIN,
    kind: 'pip',
    cost: 1,
    maxHp: 73,
    armour: 0,
    speed: 200,
    range: 6,
    primary: { weapon: 'mg', damage: 4, salvo: 1, interval: 5, range: 6 },
    secondary: null,
  },
  patch: {
    ...PLAIN,
    /** 4 HP/s. */
    heal: { amount: 2, interval: 10, range: 6 },
    kind: 'patch',
    cost: 2,
    maxHp: 98,
    armour: 0,
    speed: 140,
    range: 6,
    primary: null,
    /** Wrench (S8b): 8 damage once a second against an enemy within 3 tiles (any block touching Patch's). */
    secondary: PATCH_WRENCH,
  },
  shelly: {
    ...PLAIN,
    shield: 60,
    shieldRadius: 4,
    kind: 'shelly',
    cost: 3,
    maxHp: 179,
    armour: 2,
    speed: 90,
    range: 6,
    primary: { weapon: 'mg', damage: 3, salvo: 1, interval: 5, range: 6 },
    secondary: null,
  },
  bruno: {
    ...PLAIN,
    tauntRange: 6,
    kind: 'bruno',
    cost: 3,
    maxHp: 244,
    armour: 2,
    speed: 80,
    range: 8,
    primary: { weapon: 'missile', damage: 8, salvo: 3, interval: 30, range: 8 },
    secondary: SECONDARY_MG,
  },
  sparky: {
    ...PLAIN,
    kind: 'sparky',
    cost: 3,
    maxHp: 114,
    armour: 1,
    speed: 120,
    range: 10,
    primary: { weapon: 'bomb', damage: 30, salvo: 1, interval: 40, range: 10 },
    secondary: SECONDARY_MG,
  },
  boomer: {
    ...PLAIN,
    targeting: 'clump',
    kind: 'boomer',
    cost: 3,
    maxHp: 73,
    armour: 1,
    speed: 70,
    range: 16,
    primary: { weapon: 'artillery', damage: 70, salvo: 1, interval: 60, range: 16 },
    secondary: SECONDARY_MG,
  },
  stompy: {
    ...PLAIN,
    targeting: 'clump',
    kind: 'stompy',
    cost: 5,
    maxHp: 423,
    armour: 3,
    speed: 60,
    range: 18,
    primary: { weapon: 'artillery', damage: 100, salvo: 1, interval: 70, range: 18 },
    secondary: SECONDARY_MG,
  },
};
