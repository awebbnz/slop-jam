// Progression (S7, docs/04-progression.md): level-up offers, titles and XP progress. Pure functions,
// no DOM, no Three.js, whole numbers only. Purchases inside a setup draft are in rules.ts
// (buyUpgrade, cancelPurchase, upgradeSpent) because they share the draft budget.
import { ECONOMY } from '../data/economy';
import type { EconomyTuning } from '../data/economy';
import { UNIT_TITLES } from '../data/names';
import type { EffectRef, UnitKind } from '../sim/types';
import { createPrng } from '../sim/prng';
import { buyBlock, upgradePool } from './upgrades';
import type { UpgradeOffer } from './types';

/**
 * Seed for an offer draw: (seed ^ Math.imul(unitId, 0x9e3779b1) ^ Math.imul(level, 0x85ebca6b)) >>> 0.
 * `seed` is the round seed of the battle in which the unit levelled up (BattleInput.roundSeed).
 */
export function offerSeed(seed: number, unitId: number, level: number): number {
  return (seed ^ Math.imul(unitId, 0x9e3779b1) ^ Math.imul(level, 0x85ebca6b)) >>> 0;
}

/**
 * Draw a level-up offer for a unit of `kind` that has just reached `level` and owns `owned`.
 * Candidates: upgradePool(kind, level) (table order) minus every upgrade for which
 * buyBlock(kind, level, owned, id) is not null. k = min(econ.offerSize, candidates.length).
 * With prng = createPrng(offerSeed(seed, unitId, level)), a partial Fisher-Yates shuffle:
 * for i = 0 .. k-1: j = i + prng.int(n - i); swap candidates[i] and candidates[j].
 * Returns { level, ids: the first k ids } or null when there are no candidates.
 */
export function drawOffer(
  seed: number,
  unitId: number,
  kind: UnitKind,
  level: number,
  owned: readonly EffectRef[],
  econ: EconomyTuning = ECONOMY,
): UpgradeOffer | null {
  const ids = upgradePool(kind, level)
    .map((u) => u.id)
    .filter((id) => buyBlock(kind, level, owned, id) === null);
  const n = ids.length;
  if (n === 0) return null;
  const k = Math.min(econ.offerSize, n);
  const prng = createPrng(offerSeed(seed, unitId, level));
  for (let i = 0; i < k; i++) {
    const j = i + prng.int(n - i);
    const tmp = ids[i]!;
    ids[i] = ids[j]!;
    ids[j] = tmp;
  }
  return { level, ids: ids.slice(0, k) };
}

/** Highest UNIT_TITLES entry whose kills <= `kills`, its title; null below the first. */
export function unitTitle(kills: number): string | null {
  let title: string | null = null;
  for (const t of UNIT_TITLES) {
    if (kills >= t.kills) title = t.title;
  }
  return title;
}

/** "Name" or "Name the Brave" (name + ' ' + unitTitle(kills)). */
export function displayName(unit: { readonly name: string; readonly kills: number }): string {
  const t = unitTitle(unit.kills);
  return t === null ? unit.name : `${unit.name} ${t}`;
}

/** Banked XP needed for the level after `level` (econ.levelXp[level]), or null at the top level. */
export function nextLevelXp(level: number, econ: EconomyTuning = ECONOMY): number | null {
  const v = econ.levelXp[level];
  return v === undefined ? null : v;
}
