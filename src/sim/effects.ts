// Stat computation and validation for the effect (hook) layer. Types: src/sim/types.ts.
// The hooks themselves are called from src/sim/sim.ts.
import { BP, SUB } from './fixed';
import {
  STAT_KEYS,
  type CombatTuning,
  type EffectDef,
  type EffectInstance,
  type EffectRef,
  type SimRules,
  type UnitDef,
  type UnitKind,
  type UnitStats,
} from './types';

/** Stats of a unit type with no effects. New StatKeys get their base value here. */
export function baseStats(def: UnitDef, tuning: CombatTuning, weapons: SimRules['weapons']): UnitStats {
  const primary = def.primary;
  const wk = primary !== null ? weapons[primary.weapon] : null;
  const fwm = wk !== null ? wk.fireWhileMoving : 'no';
  return {
    maxHp: def.maxHp,
    armour: def.armour,
    speed: def.speed,
    range: def.range,
    sight: def.range + tuning.sightBonus,
    damageBp: BP,
    damageTakenBp: BP,
    splashTakenBp: BP,
    salvo: primary !== null ? primary.salvo : 0,
    flightBp: BP,
    splash: wk !== null ? wk.splashRadius * SUB : 0,
    scatter: wk !== null ? wk.scatter : 0,
    plantTicks: wk !== null ? wk.plantTicks : 0,
    leadBp: 0,
    moveFireBp: fwm === 'yes' ? BP : fwm === 'slow' ? tuning.slowFireBp : 0,
    evadeDelay: tuning.evadeDelayTicks,
    tauntRange: def.tauntRange,
    shield: def.shield,
    heal: def.heal !== null ? def.heal.amount : 0,
    healTargets: def.heal !== null ? 1 : 0,
    highRange: 0,
    retreatHpBp: 0,
    stun: 0,
  };
}

function zeroStats(): UnitStats {
  const z = {} as UnitStats;
  for (const key of STAT_KEYS) z[key] = 0;
  return z;
}

export function effectDef(rules: SimRules, id: string): EffectDef {
  const def = rules.effects[id];
  if (def === undefined) throw new Error(`unknown effect '${id}'`);
  return def;
}

/**
 * Base stats with every effect's modifiers applied:
 *   final = floor(base * (BP + sum addBp * stacks) / BP) + sum add * stacks, clamped to >= 0
 *   (maxHp to >= 1). Percentages add up; they are never multiplied together.
 */
export function computeStats(def: UnitDef, effects: readonly EffectInstance[], rules: SimRules): UnitStats {
  const stats = baseStats(def, rules.tuning, rules.weapons);
  const bp = zeroStats();
  const flat = zeroStats();
  for (const fx of effects) {
    const mods = effectDef(rules, fx.id).mods;
    if (mods === undefined) continue;
    for (const m of mods) {
      if (m.addBp !== undefined) bp[m.stat] += m.addBp * fx.stacks;
      if (m.add !== undefined) flat[m.stat] += m.add * fx.stacks;
    }
  }
  for (const key of STAT_KEYS) {
    let v = Math.floor((stats[key] * (BP + bp[key])) / BP) + flat[key];
    if (v < 0) v = 0;
    stats[key] = v;
  }
  if (stats.maxHp < 1) stats.maxHp = 1;
  return stats;
}

/**
 * Throws if a unit's effect list names an unknown effect, a bad stack count, a duplicate, an
 * excluded pair (in either direction) or, when `kind` is given, an effect its kind may not carry.
 */
export function validateEffectRefs(refs: readonly EffectRef[], rules: SimRules, who: string, kind?: UnitKind): void {
  for (let i = 0; i < refs.length; i++) {
    const ref = refs[i]!;
    const def = effectDef(rules, ref.id);
    if (kind !== undefined && def.kinds !== undefined && !def.kinds.includes(kind)) {
      throw new Error(`${who}: effect '${ref.id}' cannot be carried by a ${kind}`);
    }
    if (!Number.isInteger(ref.stacks) || ref.stacks < 1 || ref.stacks > (def.maxStacks ?? 1)) {
      throw new Error(`${who}: effect '${ref.id}' has invalid stacks ${ref.stacks}`);
    }
    for (let j = 0; j < refs.length; j++) {
      if (j === i) continue;
      const other = refs[j]!;
      if (other.id === ref.id) throw new Error(`${who}: effect '${ref.id}' listed twice`);
      if (def.excludes !== undefined && def.excludes.includes(other.id)) {
        throw new Error(`${who}: effects '${ref.id}' and '${other.id}' cannot be combined`);
      }
    }
  }
}

export function makeEffectInstance(def: EffectDef, stacks: number, tick: number, durationTicks: number): EffectInstance {
  const max = def.maxStacks ?? 1;
  const duration = durationTicks > 0 ? durationTicks : (def.durationTicks ?? 0);
  return {
    id: def.id,
    stacks: stacks > max ? max : stacks,
    appliedTick: tick,
    expiresAt: duration > 0 ? tick + duration : 0,
    nextAt: def.periodTicks !== undefined && def.periodTicks > 0 ? tick + def.periodTicks : 0,
    counter: 0,
  };
}
