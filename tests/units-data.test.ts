import { describe, expect, it } from 'vitest';
import { UNITS, WEAPONS } from '../src/data/units';
import { UNIT_KINDS, type WeaponKind } from '../src/sim/types';

const WEAPON_KINDS: readonly WeaponKind[] = ['mg', 'missile', 'bomb', 'artillery', 'melee'];

/** Collects every numeric leaf of a value, walking objects and arrays recursively. */
function numbersIn(value: unknown, path = 'root'): Array<[string, number]> {
  if (typeof value === 'number') return [[path, value]];
  if (value === null || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([key, child]) => numbersIn(child, `${path}.${key}`));
}

describe('WEAPONS', () => {
  it('has an entry for every WeaponKind, with a matching kind field', () => {
    for (const kind of WEAPON_KINDS) {
      expect(WEAPONS[kind], kind).toBeDefined();
      expect(WEAPONS[kind].kind).toBe(kind);
    }
    expect(Object.keys(WEAPONS).sort()).toEqual([...WEAPON_KINDS].sort());
  });

  it('keeps every number a non-negative integer', () => {
    for (const kind of WEAPON_KINDS) {
      for (const [path, n] of numbersIn(WEAPONS[kind], kind)) {
        expect(Number.isInteger(n) && n >= 0, path).toBe(true);
      }
    }
  });
});

describe('UNITS', () => {
  it('has an entry for every UnitKind, with a matching kind field', () => {
    for (const kind of UNIT_KINDS) {
      expect(UNITS[kind], kind).toBeDefined();
      expect(UNITS[kind].kind).toBe(kind);
    }
    expect(Object.keys(UNITS).sort()).toEqual([...UNIT_KINDS].sort());
  });

  it('keeps every number a non-negative integer', () => {
    for (const kind of UNIT_KINDS) {
      for (const [path, n] of numbersIn(UNITS[kind], kind)) {
        expect(Number.isInteger(n) && n >= 0, path).toBe(true);
      }
    }
  });

  it('has speed > 0 and maxHp > 0', () => {
    for (const kind of UNIT_KINDS) {
      expect(UNITS[kind].speed, kind).toBeGreaterThan(0);
      expect(UNITS[kind].maxHp, kind).toBeGreaterThan(0);
    }
  });

  it('has range equal to the primary weapon range when it has a primary', () => {
    for (const kind of UNIT_KINDS) {
      const primary = UNITS[kind].primary;
      if (primary !== null) {
        expect(UNITS[kind].range, kind).toBe(primary.range);
      }
    }
  });

  it('uses only known weapon kinds in its mounts', () => {
    for (const kind of UNIT_KINDS) {
      for (const mount of [UNITS[kind].primary, UNITS[kind].secondary]) {
        if (mount !== null) {
          expect(WEAPON_KINDS, kind).toContain(mount.weapon);
        }
      }
    }
  });
});

describe('spot checks', () => {
  it('matches known values from docs/02-gameplay.md', () => {
    expect(UNITS.zippy.speed).toBe(320);
    expect(UNITS.stompy.maxHp).toBe(423); // S8: 260 + 25%, S8b: +30%
    expect(UNITS.bruno.primary?.salvo).toBe(3);
    expect(WEAPONS.artillery.minRange).toBe(6);
  });
});
