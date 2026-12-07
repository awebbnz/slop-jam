// Target choice for attackers and healers. Pure functions over sim state, called from the
// TARGETING and MOVEMENT phases of src/sim/sim.ts. Whole numbers only, deterministic.
//
// All distances here are squared tile distances between block origins (distSq). "Nearest"
// always means smallest distSq, ties to the lower id. `units` is state.units (ascending id) and
// visible[i] (team vision, vision.ts computeVisibility) belongs to units[i]. "Active" means
// alive && hp > 0.
import { SUB, distSq, divFloor } from './fixed';
import { canAttackFrom } from './combat';
import type { HeightMap, SimRules, UnitState } from './types';

/**
 * The enemy `u` should target this tick, or 0. Rules, in order:
 *  0. If u's unit def has neither a primary nor a secondary weapon: 0.
 *  1. TAUNT: taunters are active enemies e with visible[e] === 1, e.stats.tauntRange > 0 and
 *     distSq(u, e) <= e.stats.tauntRange^2. If any exist, return the nearest taunter.
 *  2. Candidates are the active enemies with visible === 1. None: return 0.
 *  3. PREFERS: if rules.units[u.kind].prefers is non-empty and some candidates have a kind in
 *     it, return the nearest of those.
 *  4. CLUMP: if rules.units[u.kind].targeting === 'clump': among candidates c with
 *     canAttackFrom(map, rules, u, u.x, u.y, c.x, c.y) === true, score(c) = sum of
 *     rules.units[e.kind].cost over active enemies e with visible === 1 (c itself included) and
 *     distSq(e, c) <= r * r, where r = divFloor(u.stats.splash, SUB) tiles. Return the
 *     candidate with the highest score, ties to the nearest, then the lower id. If no
 *     candidate is attackable from where u stands, fall through to 5.
 *  5. Return the nearest candidate.
 */
export function chooseTarget(map: HeightMap, rules: SimRules, units: readonly UnitState[], visible: Uint8Array, u: UnitState): number {
  const def = rules.units[u.kind];
  if (def.primary === null && def.secondary === null) return 0;

  // 1. Taunt.
  let best = 0;
  let bestD = 0;
  for (let i = 0; i < units.length; i++) {
    const e = units[i]!;
    if (e.side === u.side || !e.alive || e.hp <= 0 || visible[i] !== 1) continue;
    const t = e.stats.tauntRange;
    if (t <= 0) continue;
    const d = distSq(u.x, u.y, e.x, e.y);
    if (d > t * t) continue;
    if (best === 0 || d < bestD) {
      best = e.id;
      bestD = d;
    }
  }
  if (best !== 0) return best;

  // 2-3. Candidates, nearest overall and nearest preferred.
  const prefers = def.prefers;
  let nearest = 0;
  let nearestD = 0;
  let pref = 0;
  let prefD = 0;
  for (let i = 0; i < units.length; i++) {
    const e = units[i]!;
    if (e.side === u.side || !e.alive || e.hp <= 0 || visible[i] !== 1) continue;
    const d = distSq(u.x, u.y, e.x, e.y);
    if (nearest === 0 || d < nearestD) {
      nearest = e.id;
      nearestD = d;
    }
    if (prefers.length > 0 && prefers.includes(e.kind) && (pref === 0 || d < prefD)) {
      pref = e.id;
      prefD = d;
    }
  }
  if (nearest === 0) return 0;
  if (pref !== 0) return pref;

  // 4. Clump.
  if (def.targeting === 'clump') {
    const r = divFloor(u.stats.splash, SUB);
    const r2 = r * r;
    let cBest = 0;
    let cScore = 0;
    let cD = 0;
    for (let i = 0; i < units.length; i++) {
      const c = units[i]!;
      if (c.side === u.side || !c.alive || c.hp <= 0 || visible[i] !== 1) continue;
      if (!canAttackFrom(map, rules, u, u.x, u.y, c.x, c.y)) continue;
      let score = 0;
      for (let k = 0; k < units.length; k++) {
        const e = units[k]!;
        if (e.side === u.side || !e.alive || e.hp <= 0 || visible[k] !== 1) continue;
        if (distSq(e.x, e.y, c.x, c.y) <= r2) score += rules.units[e.kind].cost;
      }
      const d = distSq(u.x, u.y, c.x, c.y);
      if (cBest === 0 || score > cScore || (score === cScore && d < cD)) {
        cBest = c.id;
        cScore = score;
        cD = d;
      }
    }
    if (cBest !== 0) return cBest;
  }

  // 5. Nearest.
  return nearest;
}

/**
 * The ally a healer `u` should heal, or 0: among active units a with a.side === u.side,
 * a.id !== u.id and a.hp < a.stats.maxHp (and, if rangeTiles > 0, distSq(u, a) <= rangeTiles^2),
 * the one with the lowest hp / maxHp. Compare without division: a beats b if
 * a.hp * b.stats.maxHp < b.hp * a.stats.maxHp. Ties: the nearer, then the lower id.
 * rangeTiles 0 means no range limit (used to choose where to walk). Ids in `exclude` are
 * skipped (Group Hug: the second ally healed in one pulse).
 */
export function chooseHealTarget(units: readonly UnitState[], u: UnitState, rangeTiles: number, exclude: readonly number[] = []): number {
  let best: UnitState | null = null;
  let bestD = 0;
  for (let i = 0; i < units.length; i++) {
    const a = units[i]!;
    if (a.side !== u.side || a.id === u.id || !a.alive || a.hp <= 0 || a.hp >= a.stats.maxHp) continue;
    if (exclude.length > 0 && exclude.includes(a.id)) continue;
    const d = distSq(u.x, u.y, a.x, a.y);
    if (rangeTiles > 0 && d > rangeTiles * rangeTiles) continue;
    if (best === null) {
      best = a;
      bestD = d;
      continue;
    }
    const lhs = a.hp * best.stats.maxHp;
    const rhs = best.hp * a.stats.maxHp;
    if (lhs < rhs || (lhs === rhs && d < bestD)) {
      best = a;
      bestD = d;
    }
  }
  return best === null ? 0 : best.id;
}

/** Nearest active ally of `u` (not u itself), or 0. */
export function nearestAlly(units: readonly UnitState[], u: UnitState): number {
  let best = 0;
  let bestD = 0;
  for (let i = 0; i < units.length; i++) {
    const a = units[i]!;
    if (a.side !== u.side || a.id === u.id || !a.alive || a.hp <= 0) continue;
    const d = distSq(u.x, u.y, a.x, a.y);
    if (best === 0 || d < bestD) {
      best = a.id;
      bestD = d;
    }
  }
  return best;
}
