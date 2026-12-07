// Upgrade hooks that reshape an attack: Cluster Shot, Barrage, Delayed Fuse, Homing.
// Each function returns the hooks of one effect; the numbers come from src/data/upgrades.ts.
// Pure and deterministic: whole numbers only, randomness only through ctx.rngInt.
//
// Shared rules (TICK ORDER, UPGRADES, in src/sim/sim.ts):
//  - A hook acts only on shots / projectiles with weapon === params.weapon and gen 0
//    (ProjectileSpec.gen may be undefined: treat it as 0).
//  - Everything a hook creates has gen 1 and source = params.id.
//  - Landing points are clamped per axis to [0, ctx.map.width * SUB - 1] and
//    [0, ctx.map.height * SUB - 1] (clampInt).
import type { EffectHooks, WeaponKind } from '../types';

export interface ClusterShotParams {
  /** Effect id, written to the children's `source`. */
  readonly id: string;
  readonly weapon: WeaponKind;
  /** Landing offset of each child from the original landing point, in millitiles, before rotation. */
  readonly offsets: readonly { readonly x: number; readonly y: number }[];
  /** Child damage as a share of the original shot's damage. */
  readonly damageBp: number;
  /** Child splash radius as a share of the original shot's radius. */
  readonly radiusBp: number;
}

/**
 * Cluster Shot: the shell splits into offsets.length small ones.
 * onFire(ctx, self, fx, plan): if plan.slot !== 'primary' do nothing. Otherwise rebuild
 * plan.shots in order. A shot s that does not qualify (see shared rules) is kept as it is.
 * A qualifying shot is replaced, in place, by its children:
 *   q = ctx.rngInt(4)                      exactly one draw per split shot, before its children
 *   for each offset o in order: rotate it q quarter turns, one turn being (x, y) -> (-y, x);
 *   child = { ...s, toX: clamp(s.toX + o.x), toY: clamp(s.toY + o.y),
 *             damage: mulBp(s.damage, damageBp), splashRadius: mulBp(s.splashRadius, radiusBp),
 *             gen: 1, source: id }
 * Flight time, origin, owner and targetId are the original's. No other hooks.
 */
export function clusterShot(params: ClusterShotParams): EffectHooks {
  void params;
  return {};
}

export interface BarrageParams {
  readonly id: string;
  readonly weapon: WeaponKind;
  /** Follow-up shells per original shot. */
  readonly extraShells: number;
  /** Ticks between landings. */
  readonly gapTicks: number;
  /** Follow-up damage as a share of the original shot's damage. */
  readonly damageBp: number;
}

/**
 * Barrage: every shell is followed by more shells on the same spot.
 * onFire(ctx, self, fx, plan): if plan.slot !== 'primary' do nothing. Otherwise, for each
 * qualifying shot s of the plan as it was when the hook started, in order, and for
 * k = 1 .. extraShells, append to the end of plan.shots:
 *   { ...s, flightTicks: s.flightTicks + k * gapTicks, damage: mulBp(s.damage, damageBp),
 *     gen: 1, source: id }
 * Same landing point (no new scatter, no PRNG draw). The originals are unchanged. No other hooks.
 */
export function barrage(params: BarrageParams): EffectHooks {
  void params;
  return {};
}

export interface DelayedFuseParams {
  readonly id: string;
  readonly weapon: WeaponKind;
  /** Ticks between the first explosion and the second. */
  readonly delayTicks: number;
  /** Damage of the second explosion as a share of the first. */
  readonly damageBp: number;
}

/**
 * Delayed Fuse: the bomb lingers and explodes again.
 * onLand(ctx, self, fx, proj): if proj qualifies (shared rules), call ctx.spawnProjectile with
 *   { ownerId: proj.ownerId, weapon: proj.weapon, fromX: proj.toX, fromY: proj.toY,
 *     toX: proj.toX, toY: proj.toY, flightTicks: delayTicks, damage: mulBp(proj.damage, damageBp),
 *     splashRadius: proj.splashRadius, targetId: proj.targetId, gen: 1, source: id }
 * It runs even if self is dead (the core calls onLand for a dead owner's projectiles).
 * The new projectile is a landing marker like any other, so units evade it. No other hooks.
 */
export function delayedFuse(params: DelayedFuseParams): EffectHooks {
  void params;
  return {};
}

export interface HomingParams {
  readonly weapon: WeaponKind;
  /** How far the landing point may move per tick, in millitiles. */
  readonly turnMilli: number;
}

/**
 * Homing: the landing point bends toward a moving target.
 * onProjectileTick(ctx, self, fx, proj): do nothing unless proj qualifies (shared rules),
 * proj.landTick > ctx.state.tick, and the target t = ctx.unit(proj.targetId) exists, is alive
 * with hp > 0, and is mid-step (t.moveCost > 0). Then with c = unitCenter(t) (combat.ts),
 * dx = c.x - proj.toX, dy = c.y - proj.toY, d = isqrt(dx * dx + dy * dy):
 *   d === 0:          nothing
 *   d <= turnMilli:   proj.toX = c.x, proj.toY = c.y
 *   otherwise:        proj.toX += divFloor(dx * turnMilli, d), proj.toY += divFloor(dy * turnMilli, d)
 * landTick is never changed. The core clamps the point and emits the 'aim' event. No other hooks.
 */
export function homing(params: HomingParams): EffectHooks {
  void params;
  return {};
}
