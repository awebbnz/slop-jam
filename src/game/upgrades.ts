// Upgrade offers and purchases for the match loop: pure functions over the table in
// src/data/upgrades.ts. No DOM, no sim state. `owned` lists upgrade refs only ({ id, stacks }),
// never statuses such as 'wrecked'.
import { UPGRADES } from '../data/upgrades';
import type { EffectRef, UnitKind, UpgradeDef } from '../sim/types';

/** The upgrade with this id, or undefined. */
export function upgradeById(id: string): UpgradeDef | undefined {
  return UPGRADES.find((u) => u.id === id);
}

/** Upgrades a unit of this kind and level can be offered: UPGRADES in table order with effect.kinds including kind and minLevel <= level. */
export function upgradePool(kind: UnitKind, level: number): UpgradeDef[] {
  return UPGRADES.filter((u) => (u.effect.kinds === undefined || u.effect.kinds.includes(kind)) && u.minLevel <= level);
}

/** Rank of upgrade `id` in `owned` (its stacks), 0 if not owned. */
export function rankOf(owned: readonly EffectRef[], id: string): number {
  const ref = owned.find((r) => r.id === id);
  return ref === undefined ? 0 : ref.stacks;
}

/** Supply price of the next rank of `def` given `owned`: def.prices[rankOf(owned, def.id)], or null at the highest rank. */
export function nextPrice(def: UpgradeDef, owned: readonly EffectRef[]): number | null {
  const price = def.prices[rankOf(owned, def.id)];
  return price === undefined ? null : price;
}

export type BuyBlock = 'unknown' | 'kind' | 'level' | 'max_rank' | 'excluded';

/**
 * Why a unit of `kind` and `level` owning `owned` may not buy (the next rank of) upgrade `id`, or null if it may.
 * Checked in this order: 'unknown' (no such upgrade), 'kind', 'level', 'max_rank', 'excluded'
 * (the upgrade and one that is owned exclude each other, in either direction of effect.excludes).
 */
export function buyBlock(kind: UnitKind, level: number, owned: readonly EffectRef[], id: string): BuyBlock | null {
  const def = upgradeById(id);
  if (def === undefined) return 'unknown';
  if (def.effect.kinds !== undefined && !def.effect.kinds.includes(kind)) return 'kind';
  if (level < def.minLevel) return 'level';
  if (nextPrice(def, owned) === null) return 'max_rank';
  const mine = def.effect.excludes ?? [];
  for (const o of owned) {
    if (o.id === id) continue;
    if (mine.includes(o.id)) return 'excluded';
    const other = upgradeById(o.id);
    if (other !== undefined && (other.effect.excludes ?? []).includes(id)) return 'excluded';
  }
  return null;
}

/** `owned` sorted in the canonical order (the order of the UPGRADES table). Ids that are not upgrades are dropped. Returns new objects. */
export function canonicalUpgrades(owned: readonly EffectRef[]): EffectRef[] {
  const out: EffectRef[] = [];
  for (const u of UPGRADES) {
    const ref = owned.find((r) => r.id === u.id);
    if (ref !== undefined) out.push({ id: ref.id, stacks: ref.stacks });
  }
  return out;
}

/** `owned` with upgrade `id` one rank higher (rank 1 if new), in canonical order. Does not check buyBlock. Does not mutate `owned`. */
export function addUpgrade(owned: readonly EffectRef[], id: string): EffectRef[] {
  const rank = rankOf(owned, id) + 1;
  const rest = owned.filter((r) => r.id !== id).map((r) => ({ id: r.id, stacks: r.stacks }));
  return canonicalUpgrades([...rest, { id, stacks: rank }]);
}
