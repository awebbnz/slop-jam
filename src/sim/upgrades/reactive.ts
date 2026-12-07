// Upgrade hooks that change damage or react to it: Hot Rounds, Armour Piercing, Squad Spirit,
// Sticky Bomb, Reactive Armour, Earthquake, Afterimage.
// Each function returns the hooks of one effect; the numbers come from src/data/upgrades.ts.
// Pure and deterministic: whole numbers only, no randomness needed here.
//
// Shared rules:
//  - "Active" means alive && hp > 0. Enemies are units with side !== self.side.
//  - Areas are measured between unit centres in millitiles (combat.ts unitCenter and inBlast:
//    a unit is inside when its centre is strictly closer than the radius).
//  - Units are visited in ctx.state.units order (ascending id).
//  - An ability that triggers emits { type: 'proc', tick: ctx.state.tick, id: self.id,
//    effectId: params.id, radiusMilli } BEFORE its effects on other units.
import { inBlast, unitCenter } from '../combat';
import { BP, chebyshev, divFloor } from '../fixed';
import type { EffectHooks, UnitState, WeaponKind } from '../types';

const isActive = (u: UnitState): boolean => u.alive && u.hp > 0;

export interface WeaponDamageParams {
  readonly weapon: WeaponKind;
  /** Added to the hit's dealtBp (additive with every other damage bonus). */
  readonly addBp: number;
}

/**
 * Hot Rounds: more damage with one weapon kind.
 * modifyDamageDealt(ctx, self, fx, hit): if hit.weapon === weapon, hit.dealtBp += addBp * fx.stacks.
 */
export function weaponDamage(params: WeaponDamageParams): EffectHooks {
  return {
    modifyDamageDealt(_ctx, _self, fx, hit) {
      if (hit.weapon === params.weapon) hit.dealtBp += params.addBp * fx.stacks;
    },
  };
}

export interface ArmourPiercingParams {
  readonly weapon: WeaponKind;
}

/**
 * Armour Piercing: halves the armour penalty for one weapon kind, rounding the armour left up.
 * modifyDamageDealt: if hit.weapon === weapon, hit.armour -= divFloor(hit.armour, 2)
 * (armour 3 -> 2, 2 -> 1, 1 -> 1, 0 -> 0).
 */
export function armourPiercing(params: ArmourPiercingParams): EffectHooks {
  return {
    modifyDamageDealt(_ctx, _self, _fx, hit) {
      if (hit.weapon === params.weapon) hit.armour -= divFloor(hit.armour, 2);
    },
  };
}

export interface SquadSpiritParams {
  /** Allies of the same kind count within this Chebyshev distance between block origins, in tiles. */
  readonly radius: number;
  readonly perAllyBp: number;
  /** At most this many allies count. */
  readonly maxAllies: number;
}

/**
 * Squad Spirit: more damage per nearby ally of the same kind.
 * modifyDamageDealt (every weapon): n = number of active units a with a.side === self.side,
 * a.kind === self.kind, a.id !== self.id and chebyshev(self.x, self.y, a.x, a.y) <= radius,
 * capped at maxAllies; hit.dealtBp += perAllyBp * n. The allies do not need the upgrade.
 */
export function squadSpirit(params: SquadSpiritParams): EffectHooks {
  return {
    modifyDamageDealt(ctx, self, _fx, hit) {
      let n = 0;
      for (const a of ctx.state.units) {
        if (!isActive(a) || a.side !== self.side || a.kind !== self.kind || a.id === self.id) continue;
        if (chebyshev(self.x, self.y, a.x, a.y) <= params.radius) n++;
      }
      if (n > params.maxAllies) n = params.maxAllies;
      hit.dealtBp += params.perAllyBp * n;
    },
  };
}

export interface StickyBombParams {
  readonly weapon: WeaponKind;
  /** Effect applied to every unit the weapon damages. */
  readonly statusId: string;
  readonly durationTicks: number;
}

/**
 * Sticky Bomb: units damaged by the weapon are slowed.
 * onDamageDealt(ctx, self, fx, hit): if hit.weapon === weapon and hit.final > 0,
 * ctx.applyEffect(hit.targetId, statusId, 1, durationTicks). (Any gen: a Delayed Fuse
 * re-explosion slows too.)
 */
export function stickyBomb(params: StickyBombParams): EffectHooks {
  return {
    onDamageDealt(ctx, _self, _fx, hit) {
      if (hit.weapon === params.weapon && hit.final > 0) {
        ctx.applyEffect(hit.targetId, params.statusId, 1, params.durationTicks);
      }
    },
  };
}

export interface ReactiveArmourParams {
  readonly id: string;
  /** Triggers when hp falls below this share of max hp. */
  readonly hpBp: number;
  readonly radiusMilli: number;
  /** Raw damage to every enemy in the area (no falloff). */
  readonly damage: number;
}

/**
 * Reactive Armour: one shock-wave per battle when hp drops below the threshold.
 * onDamageTaken(ctx, self, fx, hit): do nothing if fx.counter !== 0, self.hp <= 0, or
 * self.hp * BP >= self.stats.maxHp * hpBp. Otherwise fx.counter = 1, emit the 'proc' event
 * (radiusMilli), then for each active enemy e whose centre is inside radiusMilli of self's centre:
 *   ctx.damage({ sourceId: self.id, targetId: e.id, amount: damage, weapon: 'effect', splash: true })
 * A hit that kills the carrier outright does not trigger it.
 */
export function reactiveArmour(params: ReactiveArmourParams): EffectHooks {
  return {
    onDamageTaken(ctx, self, fx) {
      if (fx.counter !== 0 || self.hp <= 0 || self.hp * BP >= self.stats.maxHp * params.hpBp) return;
      fx.counter = 1;
      ctx.emit({ type: 'proc', tick: ctx.state.tick, id: self.id, effectId: params.id, radiusMilli: params.radiusMilli });
      const c = unitCenter(self);
      for (const e of ctx.state.units) {
        if (!isActive(e) || e.side === self.side) continue;
        const ec = unitCenter(e);
        if (!inBlast(c.x, c.y, params.radiusMilli, ec.x, ec.y)) continue;
        ctx.damage({ sourceId: self.id, targetId: e.id, amount: params.damage, weapon: 'effect', splash: true });
      }
    },
  };
}

export interface EarthquakeParams {
  readonly id: string;
  readonly radiusMilli: number;
  /** Effect applied to every enemy in the area. */
  readonly statusId: string;
  readonly durationTicks: number;
}

/**
 * Earthquake: stuns nearby enemies. The period is EffectDef.periodTicks (src/data/upgrades.ts).
 * onPeriodic(ctx, self, fx): emit the 'proc' event (radiusMilli), even if nobody is in reach,
 * then for each active enemy e whose centre is inside radiusMilli of self's centre:
 *   ctx.applyEffect(e.id, statusId, 1, durationTicks)
 */
export function earthquake(params: EarthquakeParams): EffectHooks {
  return {
    onPeriodic(ctx, self) {
      ctx.emit({ type: 'proc', tick: ctx.state.tick, id: self.id, effectId: params.id, radiusMilli: params.radiusMilli });
      const c = unitCenter(self);
      for (const e of ctx.state.units) {
        if (!isActive(e) || e.side === self.side) continue;
        const ec = unitCenter(e);
        if (!inBlast(c.x, c.y, params.radiusMilli, ec.x, ec.y)) continue;
        ctx.applyEffect(e.id, params.statusId, 1, params.durationTicks);
      }
    },
  };
}

export interface AfterimageParams {
  readonly id: string;
}

/**
 * Afterimage: the first shell aimed at the carrier that would hit it misses.
 * modifyDamageTaken(ctx, self, fx, hit): do nothing if fx.counter !== 0, hit.cancelled,
 * hit.projectileId === 0, hit.weapon === 'mg' or hit.weapon === 'effect'. Find the projectile
 * with id hit.projectileId in ctx.state.projectiles; do nothing if it is missing or its
 * targetId !== self.id (splash from a shell aimed at someone else still hurts). Otherwise
 * fx.counter = 1, hit.cancelled = true, and emit the 'proc' event with radiusMilli 0.
 * One hit per battle: the other missiles of a salvo, or the other parts of a cluster, still hit.
 */
export function afterimage(params: AfterimageParams): EffectHooks {
  return {
    modifyDamageTaken(ctx, self, fx, hit) {
      if (fx.counter !== 0 || hit.cancelled || hit.projectileId === 0) return;
      if (hit.weapon === 'mg' || hit.weapon === 'effect') return;
      const p = ctx.state.projectiles.find((q) => q.id === hit.projectileId);
      if (p === undefined || p.targetId !== self.id) return;
      fx.counter = 1;
      hit.cancelled = true;
      ctx.emit({ type: 'proc', tick: ctx.state.tick, id: self.id, effectId: params.id, radiusMilli: 0 });
    },
  };
}
