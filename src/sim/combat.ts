// Combat helpers: weapon choice, aiming, splash, threats and shield cover. Pure functions over
// sim state, called from src/sim/sim.ts. Whole numbers only (src/sim/fixed.ts), deterministic.
//
// POSITIONS. A unit's block origin is (x, y) in tiles. Its CENTRE in millitiles is
//   cx = (x + 1) * SUB + divFloor((toX - x) * SUB * moveProgress, moveCost)   (second term only
//   cy = (y + 1) * SUB + divFloor((toY - y) * SUB * moveProgress, moveCost)    when moveCost > 0)
// i.e. the block centre, interpolated along the step in progress. Shots are aimed at centres and
// blasts are tested against centres, so a unit halfway out of a blast is judged where it is.
//
// DISTANCES between units for range, minimum range, taunt and shield cover use block origins
// in tiles (distSq), like vision.ts. Blast tests use centres in millitiles.
import { BP, SUB, clampInt, distSq, divFloor, isqrt, mulBp } from './fixed';
import { hasLineOfSight, inRange } from './vision';
import type {
  HeightMap,
  Projectile,
  ProjectileSpec,
  ShotPlan,
  SimContext,
  SimRules,
  UnitState,
  WeaponKindDef,
  WeaponMount,
  WeaponSlot,
} from './types';

export interface Point {
  x: number;
  y: number;
}

/** Centre of the unit in millitiles, interpolated along its current step (see POSITIONS). */
export function unitCenter(u: UnitState): Point {
  let cx = (u.x + 1) * SUB;
  let cy = (u.y + 1) * SUB;
  if (u.moveCost > 0) {
    cx += divFloor((u.toX - u.x) * SUB * u.moveProgress, u.moveCost);
    cy += divFloor((u.toY - u.y) * SUB * u.moveProgress, u.moveCost);
  }
  return { x: cx, y: cy };
}

/**
 * The weapon slot `u` would use against a target whose block origin is at squared tile distance
 * d2 from u's block: 'primary' if u has a primary and d2 >= minRange * minRange of the primary's
 * weapon kind; otherwise 'secondary' if u has a secondary; otherwise null.
 * (A unit with no primary uses its secondary at any distance; a unit with neither has no slot.)
 */
export function weaponSlotFor(rules: SimRules, u: UnitState, d2: number): WeaponSlot | null {
  const def = rules.units[u.kind];
  if (def.primary !== null) {
    const min = rules.weapons[def.primary.weapon].minRange;
    if (d2 >= min * min) return 'primary';
  }
  return def.secondary !== null ? 'secondary' : null;
}

/** The mount in `slot`. Throws if that slot is empty. */
export function mountOf(rules: SimRules, u: UnitState, slot: WeaponSlot): WeaponMount {
  const def = rules.units[u.kind];
  const m = slot === 'primary' ? def.primary : def.secondary;
  if (m === null) throw new Error(`unit ${u.id} has no ${slot} weapon`);
  return m;
}

/** Maximum range in tiles before the high-ground bonus: u.stats.range for the primary, the mount's range for the secondary. */
export function slotRange(rules: SimRules, u: UnitState, slot: WeaponSlot): number {
  return slot === 'primary' ? u.stats.range : mountOf(rules, u, slot).range;
}

/**
 * Could `u`, standing with its block origin at (x, y), attack a target at (tx, ty)?
 * slot = weaponSlotFor(rules, u, distSq(x, y, tx, ty)); false if null. Then true iff
 * inRange(map, tuning, slotRange(slot), x, y, tx, ty, primary ? u.stats.highRange : 0) and, if the slot's weapon kind needsLos,
 * hasLineOfSight(map, tuning, x, y, tx, ty).
 * Cooldown, plant and moving are NOT checked here (FIRING checks them).
 */
export function canAttackFrom(map: HeightMap, rules: SimRules, u: UnitState, x: number, y: number, tx: number, ty: number): boolean {
  const slot = weaponSlotFor(rules, u, distSq(x, y, tx, ty));
  if (slot === null) return false;
  if (!inRange(map, rules.tuning, slotRange(rules, u, slot), x, y, tx, ty, slot === 'primary' ? u.stats.highRange : 0)) return false;
  if (rules.weapons[mountOf(rules, u, slot).weapon].needsLos) return hasLineOfSight(map, rules.tuning, x, y, tx, ty);
  return true;
}

/**
 * Flight time in ticks of a shot over `distMilli` millitiles from a weapon with `rangeTiles`
 * maximum range:
 *   d    = min(distMilli, rangeTiles * SUB)
 *   base = flightTicksMin + divFloor((flightTicksMax - flightTicksMin) * d, rangeTiles * SUB)
 *          (base = flightTicksMin if rangeTiles <= 0)
 *   t    = mulBp(base, flightBp)
 * If the weapon kind has splashRadius > 0 (lobbed and missile weapons) t is at least 1.
 * Never negative.
 */
export function flightTicks(def: WeaponKindDef, distMilli: number, rangeTiles: number, flightBp: number): number {
  const full = rangeTiles * SUB;
  const d = distMilli < full ? distMilli : full;
  const base =
    rangeTiles <= 0
      ? def.flightTicksMin
      : def.flightTicksMin + divFloor((def.flightTicksMax - def.flightTicksMin) * d, full);
  let t = mulBp(base, flightBp);
  if (def.splashRadius > 0 && t < 1) t = 1;
  return t < 0 ? 0 : t;
}

/**
 * Lead offset in millitiles for aiming at `t` with a shot that flies `ticks` ticks.
 * Prediction assumes t keeps its current step's direction and its current speed:
 *   if t.moveCost === 0 or t.stats.speed === 0: { x: 0, y: 0 }
 *   full.x = divFloor((t.toX - t.x) * SUB * t.stats.speed * ticks, t.moveCost)   (same for y)
 *   result = { x: mulBp(full.x, leadBp), y: mulBp(full.y, leadBp) }
 * leadBp 0 always gives { x: 0, y: 0 } (the default: shells land where the target was).
 */
export function leadOffset(t: UnitState, ticks: number, leadBp: number): Point {
  if (t.moveCost === 0 || t.stats.speed === 0) return { x: 0, y: 0 };
  const fx = divFloor((t.toX - t.x) * SUB * t.stats.speed * ticks, t.moveCost);
  const fy = divFloor((t.toY - t.y) * SUB * t.stats.speed * ticks, t.moveCost);
  return { x: mulBp(fx, leadBp), y: mulBp(fy, leadBp) };
}

/**
 * Build the shots of one attack by `shooter` on `target` with `slot` (before onFire hooks).
 *   mount = mountOf(slot); wk = rules.weapons[mount.weapon]; primary = slot === 'primary'
 *   from = unitCenter(shooter); aim = unitCenter(target)
 *   dist = isqrt(distSq(from.x, from.y, aim.x, aim.y))
 *   flight = flightTicks(wk, dist, slotRange(slot), primary ? stats.flightBp : BP)
 *   count = primary ? shooter.stats.salvo : mount.salvo
 *   Direct fire (wk.splashRadius === 0, machine guns): every shot is
 *     { to = aim, splashRadius 0, flightTicks = flight, targetId = target.id }, no scatter, no lead.
 *   Otherwise (lobbed and missile weapons):
 *     lead = primary ? leadOffset(target, flight, stats.leadBp) : { 0, 0 }
 *     radius = primary ? stats.splash : wk.splashRadius * SUB
 *     scatter = primary ? stats.scatter : wk.scatter
 *     For each shot in order: if scatter > 0, sx = ctx.rngInt(2 * scatter + 1) - scatter, then
 *     sy = ctx.rngInt(2 * scatter + 1) - scatter (exactly these two draws, x first); else 0, 0.
 *     to = aim + lead + (sx, sy), each axis clamped to [0, map.width * SUB - 1] and
 *     [0, map.height * SUB - 1]. splashRadius = radius, targetId = target.id.
 *   Every shot: ownerId shooter.id, weapon mount.weapon, fromX/fromY = from, damage =
 *   mount.damage, gen 0, source ''.
 * Returns { shooterId, targetId: target.id, slot, shots }.
 */
export function planAttack(ctx: SimContext, shooter: UnitState, target: UnitState, slot: WeaponSlot): ShotPlan {
  const rules = ctx.rules;
  const map = ctx.map;
  const mount = mountOf(rules, shooter, slot);
  const wk = rules.weapons[mount.weapon];
  const primary = slot === 'primary';
  const from = unitCenter(shooter);
  const aim = unitCenter(target);
  const dist = isqrt(distSq(from.x, from.y, aim.x, aim.y));
  const flight = flightTicks(wk, dist, slotRange(rules, shooter, slot), primary ? shooter.stats.flightBp : BP);
  const count = primary ? shooter.stats.salvo : mount.salvo;
  const shots: ProjectileSpec[] = [];
  const base = {
    ownerId: shooter.id,
    weapon: mount.weapon,
    fromX: from.x,
    fromY: from.y,
    damage: mount.damage,
    targetId: target.id,
    gen: 0,
    source: '',
  };
  if (wk.splashRadius === 0) {
    for (let i = 0; i < count; i++) {
      shots.push({ ...base, toX: aim.x, toY: aim.y, flightTicks: flight, splashRadius: 0 });
    }
  } else {
    const lead = primary ? leadOffset(target, flight, shooter.stats.leadBp) : { x: 0, y: 0 };
    const radius = primary ? shooter.stats.splash : wk.splashRadius * SUB;
    const scatter = primary ? shooter.stats.scatter : wk.scatter;
    const maxX = map.width * SUB - 1;
    const maxY = map.height * SUB - 1;
    for (let i = 0; i < count; i++) {
      let sx = 0;
      let sy = 0;
      if (scatter > 0) {
        sx = ctx.rngInt(2 * scatter + 1) - scatter;
        sy = ctx.rngInt(2 * scatter + 1) - scatter;
      }
      shots.push({
        ...base,
        toX: clampInt(aim.x + lead.x + sx, 0, maxX),
        toY: clampInt(aim.y + lead.y + sy, 0, maxY),
        flightTicks: flight,
        splashRadius: radius,
      });
    }
  }
  return { shooterId: shooter.id, targetId: target.id, slot, shots };
}

/** True if a blast of radius `radius` millitiles centred at (px, py) covers point (cx, cy): distSq < radius^2 (the edge is outside). */
export function inBlast(px: number, py: number, radius: number, cx: number, cy: number): boolean {
  return radius > 0 && distSq(px, py, cx, cy) < radius * radius;
}

/**
 * Raw damage of a blast at distance `distMilli` from its centre, with linear falloff to
 * edgeBp at the edge: 0 if distMilli >= radius; else
 *   mulBp(damage, BP - divFloor((BP - edgeBp) * distMilli, radius)).
 */
export function splashAmount(damage: number, distMilli: number, radius: number, edgeBp: number): number {
  if (distMilli >= radius) return 0;
  return mulBp(damage, BP - divFloor((BP - edgeBp) * distMilli, radius));
}

/**
 * Landing markers `u` has reacted to at tick `tick`, in projectile order: projectiles p with
 * p.side !== u.side, p.splashRadius > 0, p.firedTick + u.stats.evadeDelay <= tick and
 * p.landTick > tick.
 */
export function knownThreats(projectiles: readonly Projectile[], u: UnitState, tick: number): Projectile[] {
  const out: Projectile[] = [];
  for (const p of projectiles) {
    if (p.side !== u.side && p.splashRadius > 0 && p.firedTick + u.stats.evadeDelay <= tick && p.landTick > tick) out.push(p);
  }
  return out;
}

/**
 * The shield carrier whose bubble covers `target`, or undefined: the lowest-id unit s in
 * `units` (sorted by id) with s.side === target.side, s.alive, s.hp > 0, s.shield > 0 and
 * distSq(s.x, s.y, target.x, target.y) <= R * R where R = rules.units[s.kind].shieldRadius.
 * A carrier covers itself.
 */
export function shelterOf(rules: SimRules, units: readonly UnitState[], target: UnitState): UnitState | undefined {
  for (const s of units) {
    if (s.side !== target.side || !s.alive || s.hp <= 0 || s.shield <= 0) continue;
    const r = rules.units[s.kind].shieldRadius;
    if (distSq(s.x, s.y, target.x, target.y) <= r * r) return s;
  }
  return undefined;
}
