// The battle simulation core: createBattle, step, simulate.
//
// Pure and deterministic (see src/sim/fixed.ts for the number rules). The replay renders the
// event list returned by simulate(), so the result of a battle is known before playback starts.
//
// =================================================================================================
// TICK ORDER. step() runs tick number T = state.tick + 1. Phases run in this order, and inside a
// phase units and projectiles are handled in ascending id order. A unit is "active" if it is
// alive and has hp > 0. Distances between units are squared tile distances between block
// origins; blasts and aim points use unit centres in millitiles (combat.ts, POSITIONS).
//
//  1. EFFECTS      For each active unit, each effect in list order: an effect whose expiresAt
//                  <= T is removed (onExpire, stats recomputed); otherwise if nextAt <= T its
//                  onPeriodic runs and nextAt advances by the period. A unit brought to 0 hp
//                  earlier in this phase is no longer active, so its own periodic hooks do
//                  not run (damage-taken hooks still do).
//  2. VISION       Team vision is computed from positions as they are now. Shared: a unit is
//                  visible if any active enemy sees it.
//  3. TARGETING    Each active unit with a weapon picks a target with chooseTarget
//                  (targeting.ts): Bruno's taunt first, then preferred kinds (Zippy), then the
//                  most valuable clump (artillery), else the nearest visible enemy; or nothing.
//                  A healer (a unit with a heal: Patch) first sets healTargetId to the most
//                  damaged ally (chooseHealTarget, any range), else the nearest ally; if it has
//                  a weapon (Patch's melee secondary, S8b) it then also picks a target as above.
//                  A unit with no weapon never has a target.
//  4. MOVEMENT     Each active unit:
//                  a. Mid-step: progress += speed. On reaching the step cost the unit arrives:
//                     its position becomes the destination, the tiles it left are released
//                     at once (a higher id may enter them this same tick), and the overshoot
//                     is carried into the next step if one starts this tick.
//                  b. Not mid-step (including just arrived): the first rule that applies:
//                     i.   EVADE. If the unit's centre is inside the blast of a known landing
//                          marker (combat.ts knownThreats: enemy, splash, fired at least
//                          stats.evadeDelay ticks ago, not landed) and it may evade, it takes
//                          the first step of findEscape toward the cheapest block outside every
//                          known blast that it can reach by the earliest of those landings
//                          (cost <= speed * (landTick - T), within evadeSearchRadius). If there
//                          is none it carries on with the rules below.
//                          May evade: speed > 0; not planting or planted (plantTicks > 0 and
//                          plant > 0); not inside a live shield bubble; and if Aggressive, only
//                          below aggressiveEvadeHpBp of max hp or when one marker's damage >= hp.
//                     ii.  RETREAT. A unit with stats.retreatHpBp > 0 and hp below that share
//                          of max hp (hp * BP < maxHp * retreatHpBp) goes home: it holds if its
//                          block is within 1 tile (Chebyshev) of its starting block, turning to
//                          face its target if it has one; otherwise it plans with A* toward such
//                          a block. It still fires in FIRING if its weapon allows. Healed above
//                          the threshold, it follows the rules below again.
//                     iii. HEAL. A healer holds if healTargetId is within stats.range (no line
//                          of sight needed), otherwise walks toward it. With no ally left it
//                          holds: a healer never walks toward an enemy (it only hits enemies that
//                          come within reach of its melee weapon, in FIRING).
//                     iv.  FALL BACK. A leashed Defensive unit whose target is inside its primary
//                          weapon's minimum range steps to the free neighbouring block inside
//                          its leash that is farthest from the target, if that is farther than
//                          now (ties to the lower tile index); otherwise it holds.
//                     v.   ENGAGED. If canAttackFrom its block (combat.ts: the weapon it would
//                          use, its range with the high-ground bonus, line of sight if needed),
//                          it holds and turns to face the target.
//                     vi.  ADVANCE. It plans with A* toward a block from which it can attack its
//                          target, or toward the nearest active enemy if it has no target (then
//                          the goal also needs its own line of sight). A leashed Defensive unit
//                          outside its leash plans back into it instead.
//                     Steps from ii, iii, iv and vi are only started if (1) for a leashed unit
//                     (Defensive and not released, TICK ORDER 9) the destination is inside the
//                     leash or nearer home than now, and (2) for a unit
//                     that may evade, the destination's centre is not inside a known blast;
//                     otherwise the unit holds this tick. A started step reserves its block at
//                     once, so no two units ever overlap. If ii, iii or vi finds no step
//                     it waits repathWaitTicks.
//                  A unit with speed 0 (a stun or root effect) makes no progress on a step and
//                  starts none; rule b still turns it to face its target.
//  5. FIRING       Each active unit: plant = 0 if mid-step, else plant + 1 (capped at
//                  stats.plantTicks). A stunned unit (stats.stun > 0) does nothing more; its
//                  cooldowns keep running. Otherwise:
//                  - A healer whose heal is ready (primaryReadyAt <= T) heals the most damaged
//                    ally within stats.range by stats.heal, then the next most damaged, up to
//                    stats.healTargets different allies, and waits heal.interval (if it healed
//                    at least one). It then also attacks like any other unit (below) if it has
//                    a weapon; its heal uses primaryReadyAt, its melee secondaryReadyAt.
//                  - A unit with an active target picks its weapon (weaponSlotFor: the primary,
//                    or the secondary when the target is inside the primary's minimum range)
//                    and fires if canAttackFrom its block, the slot is ready, it is not mid-step
//                    or the weapon fires on the move (moveFireBp > 0; the secondary uses its
//                    weapon kind), and for a primary with plantTicks > 0, plant >= plantTicks.
//                    planAttack builds the ShotPlan (aim, lead, flight time, scatter drawn from
//                    the seeded PRNG in shot order), onFire hooks may edit it, then each shot is
//                    spawned ('fire' event = landing marker). The slot waits its interval
//                    (x moveFireBp / BP if fired mid-step). A unit not mid-step turns to face
//                    its target.
//  6. PROJECTILES  For each projectile that existed when the phase began: onProjectileTick
//                  (if a hook moved its landing point or time, the point is clamped to the
//                  board, landTick to >= T, and an 'aim' event is emitted; evading units read the
//                  new marker from the next tick's MOVEMENT), then if landTick <= T it lands: 'land' event, then damage: a direct shot
//                  (splashRadius 0) hits its target if it is still active; a blast hits every
//                  active enemy whose centre is inside it, with splash falloff
//                  (combat.ts splashAmount) and splash = true. Then onLand, and it is removed.
//                  Projectiles spawned during this phase (by onLand hooks: Delayed Fuse) wait for
//                  tick T + 1 and get no onProjectileTick this tick.
//  7. DEATHS       Each unit that is alive with hp <= 0 dies: its tiles are released, 'die' is
//                  emitted, its pending XP is lost ('xp' lost), its onDeath runs, then the
//                  killer is credited: kills + 1, and if the killer is still active it gains
//                  pending XP (victim cost x xpPerCost, banks at T + xpBankTicks), then its
//                  onKill runs. Damage is applied to hp the moment it is dealt, but units only
//                  die here, so two units can kill each other in the same tick. A unit at 0 hp
//                  takes no further damage and the kill belongs to whoever brought it to 0.
//  8. XP           Each active unit banks its pending XP entries with bankAt <= T.
//  9. END CHECK    If a side has no living units the other side wins ('eliminated'; both empty
//                  is a draw). Otherwise at T >= maxTicks (the safety cap) the battle is a draw
//                  ('timeout'); there is no HP tiebreak (S8b). When the battle ends, every living
//                  unit banks all its pending XP. If it goes on: DEFENSIVE RELEASE. If Defensive
//                  units are not yet released (defensiveReleasedAt = 0) and
//                  T - lastHitTick >= tuning.defensiveReleaseTicks, set defensiveReleasedAt = T
//                  and emit 'release'. lastHitTick is set whenever a hit lands on a unit: any damage
//                  that is not cancelled (Afterimage) and reaches HP or a shield, from any source
//                  (shots, splash, Reactive Armour, effects). Firing alone does not count, so
//                  artillery that keeps missing an evading unit cannot hold off the release (S8b,
//                  Aidan's choice). Heals do not count. From the next tick on, every Defensive unit
//                  is "released" and acts as Balanced: no leash, no FALL BACK (4.b.iv), no leash
//                  check (4.b (1)), no walking back into the leash (4.b.vi). The release is
//                  battle-wide, for both sides, and never undone. Defensive evades as before.
//
// DAMAGE (Runtime.damage). The hit starts as amount, the attacker's damageBp and the target's
// damageTakenBp (x splashTakenBp for splash hits). If the target is inside a live shield bubble
// (combat.ts shelterOf) and the weapon is not a machine gun or an effect, takenBp is multiplied
// by shieldShellBp. Then the modify hooks run, then
//   final = max(minDamage, floor(floor(amount * dealtBp) * takenBp) - armour)
// (minDamage is 1 unless a modify hook raised it: Armour Piercing)
// and the bubble (if any, and still up) absorbs min(final, shield) of it ('shield' event). If
// nothing is left the hit ends there (no 'damage' event, no damage hooks). Damage reported in
// 'damage' events and returned by damage() is the hit after armour and shield; it is not capped
// at the target's remaining hp (the event's hp field is).
//
// UPGRADES (S6) are effects: stat modifiers plus the hooks in src/sim/upgrades/, with the numbers
// in src/data/upgrades.ts. Rules they rely on:
//  - Hooks that reshape an attack (Cluster Shot, Barrage, Delayed Fuse, Homing) act only on
//    projectiles of the unit's primary weapon kind with gen 0, and mark what they create with
//    gen 1 and source = their effect id, so they never feed each other or themselves.
//  - A unit's effects run in list order. With both Cluster Shot and Barrage the earlier one in
//    the list shapes the plan first and the later one sees only the gen-0 shots that are left.
//    The match loop passes upgrades in the canonical order of the upgrade table.
//  - Damage from an ability (Reactive Armour) is a hit with weapon 'effect': it goes through the
//    full pipeline (armour, hooks) but not through a shield bubble's halving.
//  - Statuses applied in battle ('slowed', 'stunned') are timed effects: applying one again
//    refreshes its duration. They are removed in the EFFECTS phase of the tick they expire in.
//
// HOOKS run inside the phases above and act through SimContext. A hook that deals damage can
// trigger more hooks; beyond tuning.maxHookDepth nested levels the damage still applies but
// hooks are skipped. Hooks see a snapshot of the unit's effect list taken before the first call.
// =================================================================================================
import { computeStats, effectDef, makeEffectInstance, validateEffectRefs } from './effects';
import { BP, SUB, chebyshev, clampInt, distSq, isqrt, mulBp, ticksToCover } from './fixed';
import {
  canAttackFrom,
  inBlast,
  knownThreats,
  mountOf,
  planAttack,
  shelterOf,
  splashAmount,
  unitCenter,
  weaponSlotFor,
} from './combat';
import { chooseHealTarget, chooseTarget, nearestAlly } from './targeting';
import { hashState } from './hash';
import { canStep, findEscape, findPath, stepCost, type PathStep } from './pathfind';
import { rngInt } from './prng';
import { DEFAULT_RULES } from './rules';
import {
  blockInBounds,
  type DamageSpec,
  type EffectHooks,
  type EffectInstance,
  type Facing,
  type HeightMap,
  type Hit,
  type Projectile,
  type ProjectileSpec,
  type SimContext,
  type SimEvent,
  type SimInput,
  type SimResult,
  type SimRules,
  type SimState,
  type SimWorld,
  type UnitState,
  type Winner,
} from './types';
import { computeVisibility, hasLineOfSight } from './vision';

/** simulate() records a state hash every this many ticks. */
export const HASH_INTERVAL = 100;
/** Unit ids must fit the Int16 occupancy grid. */
export const MAX_UNIT_ID = 32767;

export function isActive(u: UnitState): boolean {
  return u.alive && u.hp > 0;
}

/** Facing for a step or a look direction (dx, dy). The y axis wins ties and diagonals. */
export function facingFor(dx: number, dy: number, current: Facing): Facing {
  const ax = dx < 0 ? -dx : dx;
  const ay = dy < 0 ? -dy : dy;
  if (ax === 0 && ay === 0) return current;
  if (ay >= ax) return dy > 0 ? 0 : 2;
  return dx > 0 ? 1 : 3;
}

type HookName = keyof EffectHooks;

class Runtime implements SimContext {
  readonly map: HeightMap;
  readonly rules: SimRules;
  readonly state: SimState;
  readonly events: SimEvent[] = [];
  /** Unit id per tile (0 = empty). Derived from state at the start of every step, never hashed. */
  readonly occ: Int16Array;
  private hookDepth = 0;
  /** True once this tick's MOVEMENT phase has run (or for tick 0, where nothing moves). */
  movementDone = false;

  constructor(world: SimWorld, state: SimState) {
    this.map = world.map;
    this.rules = world.rules;
    this.state = state;
    this.occ = new Int16Array(world.map.width * world.map.height);
    for (const u of state.units) {
      if (!u.alive) continue;
      this.mark(u.x, u.y, u.id);
      if (u.moveCost > 0) this.mark(u.toX, u.toY, u.id);
    }
  }

  // ---- occupancy ------------------------------------------------------------------------------

  mark(x: number, y: number, id: number): void {
    const w = this.map.width;
    const i = y * w + x;
    this.occ[i] = id;
    this.occ[i + 1] = id;
    this.occ[i + w] = id;
    this.occ[i + w + 1] = id;
  }

  /** Clear every tile of the block at (x, y) that still belongs to `id`. */
  unmark(x: number, y: number, id: number): void {
    const w = this.map.width;
    const i = y * w + x;
    if (this.occ[i] === id) this.occ[i] = 0;
    if (this.occ[i + 1] === id) this.occ[i + 1] = 0;
    if (this.occ[i + w] === id) this.occ[i + w] = 0;
    if (this.occ[i + w + 1] === id) this.occ[i + w + 1] = 0;
  }

  // ---- SimContext -----------------------------------------------------------------------------

  unit(id: number): UnitState | undefined {
    const units = this.state.units;
    let lo = 0;
    let hi = units.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const u = units[mid]!;
      if (u.id === id) return u;
      if (u.id < id) lo = mid + 1;
      else hi = mid - 1;
    }
    return undefined;
  }

  rngInt(maxExclusive: number): number {
    return rngInt(this.state, maxExclusive);
  }

  emit(event: SimEvent): void {
    this.events.push(event);
  }

  damage(spec: DamageSpec): number {
    const target = this.unit(spec.targetId);
    if (target === undefined || !isActive(target) || spec.amount <= 0) return 0;
    const source = spec.sourceId !== 0 ? this.unit(spec.sourceId) : undefined;
    const splash = spec.splash === true;
    const hit: Hit = {
      sourceId: source !== undefined ? source.id : 0,
      targetId: target.id,
      weapon: spec.weapon,
      splash,
      projectileId: spec.projectileId ?? 0,
      amount: spec.amount,
      dealtBp: source !== undefined ? source.stats.damageBp : BP,
      takenBp: splash ? mulBp(target.stats.damageTakenBp, target.stats.splashTakenBp) : target.stats.damageTakenBp,
      armour: target.stats.armour,
      minDamage: 1,
      cancelled: false,
      final: 0,
    };
    const shelter = shelterOf(this.rules, this.state.units, target);
    // Shells, bombs and missiles are halved inside a bubble; direct hits (machine guns, melee) are not.
    if (shelter !== undefined && spec.weapon !== 'mg' && spec.weapon !== 'melee' && spec.weapon !== 'effect') {
      hit.takenBp = mulBp(hit.takenBp, this.rules.tuning.shieldShellBp);
    }
    const hooksOn = this.hookDepth < this.rules.tuning.maxHookDepth;
    this.hookDepth++;
    try {
      if (hooksOn) {
        if (source !== undefined) this.runHooks(source, 'modifyDamageDealt', hit);
        this.runHooks(target, 'modifyDamageTaken', hit);
      }
      if (hit.cancelled || hit.amount <= 0) return 0;
      // A landed hit (it deals at least 1 to a shield or HP below): resets the Defensive release clock.
      this.state.lastHitTick = this.state.tick;
      let final = mulBp(mulBp(hit.amount, hit.dealtBp), hit.takenBp) - hit.armour;
      const least = hit.minDamage > 1 ? hit.minDamage : 1;
      if (final < least) final = least;
      if (shelter !== undefined && shelter.shield > 0) {
        const absorbed = final < shelter.shield ? final : shelter.shield;
        shelter.shield -= absorbed;
        final -= absorbed;
        this.events.push({ type: 'shield', tick: this.state.tick, id: shelter.id, targetId: target.id, absorbed, shield: shelter.shield });
        if (final === 0) return 0;
      }
      hit.final = final;
      target.hp = target.hp > final ? target.hp - final : 0;
      if (target.hp === 0) target.killerId = hit.sourceId;
      this.events.push({
        type: 'damage',
        tick: this.state.tick,
        targetId: target.id,
        sourceId: hit.sourceId,
        amount: final,
        hp: target.hp,
        weapon: hit.weapon,
        splash,
      });
      if (hooksOn) {
        if (source !== undefined) this.runHooks(source, 'onDamageDealt', hit);
        this.runHooks(target, 'onDamageTaken', hit);
      }
      return final;
    } finally {
      this.hookDepth--;
    }
  }

  heal(targetId: number, amount: number, sourceId: number): number {
    const target = this.unit(targetId);
    if (target === undefined || !isActive(target)) return 0;
    const room = target.stats.maxHp - target.hp;
    const healed = amount < room ? amount : room;
    if (healed <= 0) return 0;
    target.hp += healed;
    this.events.push({ type: 'heal', tick: this.state.tick, targetId, sourceId, amount: healed, hp: target.hp });
    return healed;
  }

  applyEffect(unitId: number, effectId: string, stacks = 1, durationTicks = 0): void {
    const u = this.unit(unitId);
    if (u === undefined || !u.alive) return;
    const def = effectDef(this.rules, effectId);
    const tick = this.state.tick;
    const existing = u.effects.find((fx) => fx.id === effectId);
    if (existing !== undefined) {
      const max = def.maxStacks ?? 1;
      const total = existing.stacks + stacks;
      existing.stacks = total > max ? max : total;
      const duration = durationTicks > 0 ? durationTicks : (def.durationTicks ?? 0);
      if (duration > 0) existing.expiresAt = tick + duration;
    } else {
      u.effects.push(makeEffectInstance(def, stacks, tick, durationTicks));
    }
    const now = u.effects.find((fx) => fx.id === effectId)!;
    this.events.push({ type: 'effect', tick, id: u.id, effectId, stacks: now.stacks, change: 'applied' });
    this.refreshStats(u);
  }

  removeEffect(unitId: number, effectId: string): void {
    const u = this.unit(unitId);
    if (u === undefined) return;
    const i = u.effects.findIndex((fx) => fx.id === effectId);
    if (i < 0) return;
    u.effects.splice(i, 1);
    this.events.push({ type: 'effect', tick: this.state.tick, id: u.id, effectId, stacks: 0, change: 'removed' });
    this.refreshStats(u);
  }

  spawnProjectile(spec: ProjectileSpec): Projectile {
    const owner = this.unit(spec.ownerId);
    if (owner === undefined) throw new Error(`spawnProjectile: unknown owner ${spec.ownerId}`);
    const state = this.state;
    const p: Projectile = {
      id: state.nextProjectileId++,
      ownerId: owner.id,
      side: owner.side,
      weapon: spec.weapon,
      fromX: spec.fromX,
      fromY: spec.fromY,
      toX: spec.toX,
      toY: spec.toY,
      firedTick: state.tick,
      landTick: state.tick + (spec.flightTicks > 0 ? spec.flightTicks : 0),
      damage: spec.damage,
      splashRadius: spec.splashRadius,
      targetId: spec.targetId,
      gen: spec.gen ?? 0,
      source: spec.source ?? '',
    };
    state.projectiles.push(p);
    this.events.push({
      type: 'fire',
      tick: state.tick,
      projectileId: p.id,
      ownerId: p.ownerId,
      weapon: p.weapon,
      fromMilliX: p.fromX,
      fromMilliY: p.fromY,
      toMilliX: p.toX,
      toMilliY: p.toY,
      landTick: p.landTick,
      splashRadiusMilli: p.splashRadius,
      targetId: p.targetId,
      gen: p.gen,
    });
    return p;
  }

  // ---- hooks and stats ------------------------------------------------------------------------

  /** Call one hook on every effect of `self`, in list order, over a snapshot of the list. */
  runHooks(self: UnitState, name: HookName, arg?: unknown): void {
    if (self.effects.length === 0) return;
    const snapshot = self.effects.slice();
    for (const fx of snapshot) {
      const hooks = effectDef(this.rules, fx.id).hooks;
      if (hooks === undefined) continue;
      const fn = hooks[name] as ((ctx: SimContext, self: UnitState, fx: EffectInstance, arg?: unknown) => void) | undefined;
      if (fn !== undefined) fn(this, self, fx, arg);
    }
  }

  /** Recompute stats after the effect list changed. Clamps hp and re-times a step in progress. */
  refreshStats(u: UnitState): void {
    const oldSpeed = u.stats.speed;
    u.stats = computeStats(this.rules.units[u.kind], u.effects, this.rules);
    if (u.hp > u.stats.maxHp) u.hp = u.stats.maxHp;
    if (u.alive && u.moveCost > 0 && u.stats.speed !== oldSpeed) this.emitMove(u);
  }

  emitMove(u: UnitState): void {
    const tick = this.state.tick;
    const speed = u.stats.speed;
    // The event describes the end of this tick. If MOVEMENT has not run yet (a speed change in
    // the EFFECTS phase), this tick's advance is still to come and is included here.
    let progress = u.moveProgress;
    if (!this.movementDone && isActive(u)) progress += speed;
    if (progress > u.moveCost) progress = u.moveCost;
    this.events.push({
      type: 'move',
      tick,
      id: u.id,
      fromX: u.x,
      fromY: u.y,
      toX: u.toX,
      toY: u.toY,
      facing: u.facing,
      progressBp: Math.floor((progress * BP) / u.moveCost),
      // A unit with no speed never arrives; report the cap so the renderer just holds it.
      arriveTick: speed > 0 ? tick + ticksToCover(u.moveCost - progress, speed) : this.state.maxTicks + 1,
    });
  }

  // ---- phases ---------------------------------------------------------------------------------

  effectsPhase(): void {
    const tick = this.state.tick;
    for (const u of this.state.units) {
      if (!isActive(u) || u.effects.length === 0) continue;
      const snapshot = u.effects.slice();
      for (const fx of snapshot) {
        if (!u.effects.includes(fx)) continue;
        const def = effectDef(this.rules, fx.id);
        if (fx.expiresAt > 0 && fx.expiresAt <= tick) {
          u.effects.splice(u.effects.indexOf(fx), 1);
          def.hooks?.onExpire?.(this, u, fx);
          this.events.push({ type: 'effect', tick, id: u.id, effectId: fx.id, stacks: 0, change: 'removed' });
          this.refreshStats(u);
        } else if (fx.nextAt > 0 && fx.nextAt <= tick) {
          fx.nextAt += def.periodTicks ?? 0;
          if (def.periodTicks === undefined || def.periodTicks <= 0) fx.nextAt = 0;
          def.hooks?.onPeriodic?.(this, u, fx);
        }
      }
    }
  }

  targetingPhase(): void {
    const units = this.state.units;
    const visible = new Uint8Array(units.length);
    // Vision works on `alive`; a unit at 0 hp dies at the end of the tick it was hit in, so
    // alive and active only differ here after periodic damage in the EFFECTS phase.
    computeVisibility(this.map, this.rules.tuning, units, visible);
    for (const u of units) {
      if (!isActive(u)) continue;
      if (this.isHealer(u)) {
        const h = chooseHealTarget(units, u, 0);
        u.healTargetId = h !== 0 ? h : nearestAlly(units, u);
        if (!this.hasWeapon(u)) continue;
      }
      const best = chooseTarget(this.map, this.rules, units, visible, u);
      if (best !== u.targetId) {
        u.targetId = best;
        this.events.push({ type: 'target', tick: this.state.tick, id: u.id, targetId: best });
      }
    }
  }

  /** A unit with a heal ability (Patch). It may also carry a weapon (its melee secondary). */
  isHealer(u: UnitState): boolean {
    return this.rules.units[u.kind].heal !== null;
  }

  hasWeapon(u: UnitState): boolean {
    const def = this.rules.units[u.kind];
    return def.primary !== null || def.secondary !== null;
  }

  /** Nearest active enemy whether visible or not (units advance on the enemy even when blind). */
  nearestEnemy(u: UnitState): UnitState | undefined {
    let best: UnitState | undefined;
    let bestD = 0;
    for (const e of this.state.units) {
      if (e.side === u.side || !isActive(e)) continue;
      const d = distSq(u.x, u.y, e.x, e.y);
      if (best === undefined || d < bestD) {
        best = e;
        bestD = d;
      }
    }
    return best;
  }

  movementPhase(): void {
    for (const u of this.state.units) {
      if (!isActive(u)) continue;
      let carry = 0;
      if (u.moveCost > 0) {
        u.moveProgress += u.stats.speed;
        if (u.moveProgress < u.moveCost) continue;
        carry = u.moveProgress - u.moveCost;
        const oldX = u.x;
        const oldY = u.y;
        u.x = u.toX;
        u.y = u.toY;
        u.moveCost = 0;
        u.moveProgress = 0;
        this.unmark(oldX, oldY, u.id);
        this.mark(u.x, u.y, u.id);
      }
      this.decideMove(u, carry);
    }
    this.movementDone = true;
  }

  /** May `u` evade landing markers now (TICK ORDER 4.b.i)? `threats` are the ones covering it. */
  mayEvade(u: UnitState, threats: readonly Projectile[]): boolean {
    if (u.stats.speed <= 0) return false;
    if (u.stats.plantTicks > 0 && u.plant > 0) return false;
    if (shelterOf(this.rules, this.state.units, u) !== undefined) return false;
    if (u.stance === 'aggressive') {
      if (u.hp * BP < u.stats.maxHp * this.rules.tuning.aggressiveEvadeHpBp) return true;
      for (const p of threats) if (p.damage >= u.hp) return true;
      return false;
    }
    return true;
  }

  faceToward(u: UnitState, tx: number, ty: number): void {
    const facing = facingFor(tx - u.x, ty - u.y, u.facing);
    if (facing !== u.facing) {
      u.facing = facing;
      this.events.push({ type: 'face', tick: this.state.tick, id: u.id, facing });
    }
  }

  /** A Defensive unit that has not been released (TICK ORDER 9) keeps to its leash. */
  leashed(u: UnitState): boolean {
    return u.stance === 'defensive' && this.state.defensiveReleasedAt === 0;
  }

  insideLeash(u: UnitState, x: number, y: number): boolean {
    const r = this.rules.tuning.leashTiles;
    return distSq(x, y, u.homeX, u.homeY) <= r * r;
  }

  /**
   * Start a step to the adjacent block `step` (checks 4.b (1) and (2) unless `evading`).
   * Returns false, without moving, if the step is refused.
   */
  tryStep(u: UnitState, step: PathStep, carry: number, known: readonly Projectile[], canEvade: boolean, evading: boolean): boolean {
    if (!canStep(this.map, this.occ, u.id, u.x, u.y, step.x, step.y)) return false;
    if (!evading) {
      if (
        this.leashed(u) &&
        !this.insideLeash(u, step.x, step.y) &&
        distSq(step.x, step.y, u.homeX, u.homeY) >= distSq(u.x, u.y, u.homeX, u.homeY)
      ) {
        return false;
      }
      if (canEvade) {
        const cx = (step.x + 1) * SUB;
        const cy = (step.y + 1) * SUB;
        for (const p of known) if (inBlast(p.toX, p.toY, p.splashRadius, cx, cy)) return false;
      }
    }
    u.toX = step.x;
    u.toY = step.y;
    u.moveCost = step.cost;
    u.moveProgress = carry < step.cost ? carry : step.cost - 1;
    u.facing = facingFor(step.x - u.x, step.y - u.y, u.facing);
    this.mark(step.x, step.y, u.id);
    // The step starts after this unit's advance for the tick, so nothing more is added.
    this.movementDone = true;
    this.emitMove(u);
    this.movementDone = false;
    return true;
  }

  /** Plan with A* and take the first step (4.b ii, iii and vi). */
  pathStep(
    u: UnitState,
    carry: number,
    tx: number,
    ty: number,
    goalRadius: number,
    isGoal: (x: number, y: number) => boolean,
    known: readonly Projectile[],
    canEvade: boolean,
  ): void {
    const tick = this.state.tick;
    if (tick < u.repathAt || u.stats.speed <= 0) return;
    const tuning = this.rules.tuning;
    const path = findPath({
      map: this.map,
      occ: this.occ,
      selfId: u.id,
      fromX: u.x,
      fromY: u.y,
      targetX: tx,
      targetY: ty,
      goalRadius,
      slopeCostBp: tuning.slopeCostBp,
      isGoal,
    });
    const first = path.steps[0];
    if (first === undefined) {
      u.repathAt = tick + tuning.repathWaitTicks;
      return;
    }
    if (!canStep(this.map, this.occ, u.id, u.x, u.y, first.x, first.y)) {
      u.repathAt = tick + tuning.repathWaitTicks;
      return;
    }
    // A refused step (leash, known blast) just holds this tick.
    this.tryStep(u, first, carry, known, canEvade, false);
  }

  decideMove(u: UnitState, carry: number): void {
    const tick = this.state.tick;
    const tuning = this.rules.tuning;
    const known = knownThreats(this.state.projectiles, u, tick);
    const c = unitCenter(u);
    const covering = known.filter((p) => inBlast(p.toX, p.toY, p.splashRadius, c.x, c.y));
    const canEvade = this.mayEvade(u, covering);

    // i. EVADE
    if (covering.length > 0 && canEvade) {
      let land = covering[0]!.landTick;
      for (const p of covering) if (p.landTick < land) land = p.landTick;
      const steps = findEscape({
        map: this.map,
        occ: this.occ,
        selfId: u.id,
        fromX: u.x,
        fromY: u.y,
        maxRadius: tuning.evadeSearchRadius,
        maxCost: u.stats.speed * (land - tick),
        slopeCostBp: tuning.slopeCostBp,
        isSafe: (x, y) => {
          const cx = (x + 1) * SUB;
          const cy = (y + 1) * SUB;
          for (const p of known) if (inBlast(p.toX, p.toY, p.splashRadius, cx, cy)) return false;
          return true;
        },
      });
      if (steps !== null && steps.length > 0 && this.tryStep(u, steps[0]!, carry, known, canEvade, true)) return;
    }

    // ii. RETREAT
    if (u.stats.retreatHpBp > 0 && u.hp * BP < u.stats.maxHp * u.stats.retreatHpBp) {
      if (chebyshev(u.x, u.y, u.homeX, u.homeY) <= 1) {
        const t = u.targetId !== 0 ? this.unit(u.targetId) : undefined;
        if (t !== undefined && isActive(t)) this.faceToward(u, t.x, t.y);
        return;
      }
      const hx = u.homeX;
      const hy = u.homeY;
      this.pathStep(u, carry, hx, hy, 1, (x, y) => chebyshev(x, y, hx, hy) <= 1, known, canEvade);
      return;
    }

    // iii. HEAL
    if (this.isHealer(u)) {
      const ally = u.healTargetId !== 0 ? this.unit(u.healTargetId) : undefined;
      if (ally === undefined || !isActive(ally)) return;
      const r = u.stats.range;
      if (distSq(u.x, u.y, ally.x, ally.y) <= r * r) return;
      const ax = ally.x;
      const ay = ally.y;
      this.pathStep(u, carry, ax, ay, r, (x, y) => distSq(x, y, ax, ay) <= r * r, known, canEvade);
      return;
    }

    const target = u.targetId !== 0 ? this.unit(u.targetId) : undefined;
    const engagedTarget = target !== undefined && isActive(target) ? target : undefined;

    // iv. FALL BACK
    const primary = this.rules.units[u.kind].primary;
    if (this.leashed(u) && engagedTarget !== undefined && primary !== null) {
      const minR = this.rules.weapons[primary.weapon].minRange;
      const d0 = distSq(u.x, u.y, engagedTarget.x, engagedTarget.y);
      if (d0 < minR * minR) {
        if (u.stats.speed > 0) {
          let best: PathStep | undefined;
          let bestD = d0;
          let bestIdx = 0;
          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              if (dx === 0 && dy === 0) continue;
              const nx = u.x + dx;
              const ny = u.y + dy;
              if (!canStep(this.map, this.occ, u.id, u.x, u.y, nx, ny) || !this.insideLeash(u, nx, ny)) continue;
              const d = distSq(nx, ny, engagedTarget.x, engagedTarget.y);
              const idx = ny * this.map.width + nx;
              if (d > bestD || (best !== undefined && d === bestD && idx < bestIdx)) {
                best = { x: nx, y: ny, cost: stepCost(this.map, u.x, u.y, nx, ny, tuning.slopeCostBp) };
                bestD = d;
                bestIdx = idx;
              }
            }
          }
          if (best !== undefined && this.tryStep(u, best, carry, known, canEvade, false)) return;
        }
        this.faceToward(u, engagedTarget.x, engagedTarget.y);
        return;
      }
    }

    // v. ENGAGED
    if (engagedTarget !== undefined && canAttackFrom(this.map, this.rules, u, u.x, u.y, engagedTarget.x, engagedTarget.y)) {
      this.faceToward(u, engagedTarget.x, engagedTarget.y);
      return;
    }

    // vi. ADVANCE (or back into the leash)
    if (this.leashed(u) && !this.insideLeash(u, u.x, u.y)) {
      const r = tuning.leashTiles;
      this.pathStep(u, carry, u.homeX, u.homeY, r, (x, y) => this.insideLeash(u, x, y), known, canEvade);
      return;
    }
    const goal = engagedTarget ?? this.nearestEnemy(u);
    if (goal === undefined) return;
    const blind = goal !== engagedTarget;
    const gx = goal.x;
    const gy = goal.y;
    this.pathStep(
      u,
      carry,
      gx,
      gy,
      u.stats.range + tuning.highGroundRangeMax + u.stats.highRange,
      (x, y) =>
        canAttackFrom(this.map, this.rules, u, x, y, gx, gy) && (!blind || hasLineOfSight(this.map, tuning, x, y, gx, gy)),
      known,
      canEvade,
    );
  }

  firingPhase(): void {
    const tick = this.state.tick;
    const units = this.state.units;
    for (const u of units) {
      if (!isActive(u)) continue;
      const moving = u.moveCost > 0;
      if (moving) u.plant = 0;
      else if (u.plant < u.stats.plantTicks) u.plant++;

      if (u.stats.stun > 0) continue;

      const def = this.rules.units[u.kind];
      if (this.isHealer(u)) {
        if (u.stats.heal > 0 && def.heal !== null && u.primaryReadyAt <= tick) {
          const healed: number[] = [];
          while (healed.length < u.stats.healTargets) {
            const id = chooseHealTarget(units, u, u.stats.range, healed);
            if (id === 0) break;
            this.heal(id, u.stats.heal, u.id);
            healed.push(id);
          }
          if (healed.length > 0) u.primaryReadyAt = tick + def.heal.interval;
        }
        if (!this.hasWeapon(u)) continue;
      }

      const target = u.targetId !== 0 ? this.unit(u.targetId) : undefined;
      if (target === undefined || !isActive(target)) continue;
      const slot = weaponSlotFor(this.rules, u, distSq(u.x, u.y, target.x, target.y));
      if (slot === null) continue;
      if (!canAttackFrom(this.map, this.rules, u, u.x, u.y, target.x, target.y)) continue;
      const readyAt = slot === 'primary' ? u.primaryReadyAt : u.secondaryReadyAt;
      if (tick < readyAt) continue;
      const mount = mountOf(this.rules, u, slot);
      let moveFireBp = u.stats.moveFireBp;
      if (slot === 'secondary') {
        const fwm = this.rules.weapons[mount.weapon].fireWhileMoving;
        moveFireBp = fwm === 'yes' ? BP : fwm === 'slow' ? this.rules.tuning.slowFireBp : 0;
      }
      if (moving && moveFireBp <= 0) continue;
      if (slot === 'primary' && u.stats.plantTicks > 0 && u.plant < u.stats.plantTicks) continue;

      const plan = planAttack(this, u, target, slot);
      this.runHooks(u, 'onFire', plan);
      for (const shot of plan.shots) this.spawnProjectile(shot);
      const wait = moving ? mulBp(mount.interval, moveFireBp) : mount.interval;
      if (slot === 'primary') u.primaryReadyAt = tick + wait;
      else u.secondaryReadyAt = tick + wait;
      if (!moving) this.faceToward(u, target.x, target.y);
    }
  }

  /** Damage of a projectile landing this tick (TICK ORDER 6). */
  resolveLanding(p: Projectile): void {
    if (p.splashRadius <= 0) {
      const t = this.unit(p.targetId);
      if (t !== undefined && isActive(t) && t.side !== p.side) {
        this.damage({ sourceId: p.ownerId, targetId: t.id, amount: p.damage, weapon: p.weapon, projectileId: p.id });
      }
      return;
    }
    const edge = this.rules.tuning.splashEdgeBp;
    for (const e of this.state.units) {
      if (e.side === p.side || !isActive(e)) continue;
      const c = unitCenter(e);
      if (!inBlast(p.toX, p.toY, p.splashRadius, c.x, c.y)) continue;
      const amount = splashAmount(p.damage, isqrt(distSq(p.toX, p.toY, c.x, c.y)), p.splashRadius, edge);
      if (amount > 0) {
        this.damage({ sourceId: p.ownerId, targetId: e.id, amount, weapon: p.weapon, splash: true, projectileId: p.id });
      }
    }
  }

  projectilesPhase(): void {
    const state = this.state;
    const tick = state.tick;
    const list = state.projectiles;
    const count = list.length;
    if (count === 0) return;
    const landed: boolean[] = [];
    for (let i = 0; i < count; i++) {
      const p = list[i]!;
      const owner = this.unit(p.ownerId);
      if (owner !== undefined && owner.effects.length > 0) {
        const oldX = p.toX;
        const oldY = p.toY;
        const oldLand = p.landTick;
        this.runHooks(owner, 'onProjectileTick', p);
        if (p.toX !== oldX || p.toY !== oldY || p.landTick !== oldLand) {
          p.toX = clampInt(p.toX, 0, this.map.width * SUB - 1);
          p.toY = clampInt(p.toY, 0, this.map.height * SUB - 1);
          if (p.landTick < tick) p.landTick = tick;
          this.events.push({ type: 'aim', tick, projectileId: p.id, toMilliX: p.toX, toMilliY: p.toY, landTick: p.landTick });
        }
      }
      if (p.landTick > tick) {
        landed.push(false);
        continue;
      }
      landed.push(true);
      this.events.push({ type: 'land', tick, projectileId: p.id, ownerId: p.ownerId, weapon: p.weapon, milliX: p.toX, milliY: p.toY });
      this.resolveLanding(p);
      if (owner !== undefined) this.runHooks(owner, 'onLand', p);
    }
    // Keep ids ascending: survivors in order, then anything spawned during the phase.
    state.projectiles = list.filter((_, i) => i >= count || landed[i] !== true);
  }

  deathsPhase(): void {
    const tick = this.state.tick;
    for (const u of this.state.units) {
      if (!u.alive || u.hp > 0) continue;
      u.alive = false;
      this.unmark(u.x, u.y, u.id);
      this.unmark(u.toX, u.toY, u.id);
      u.toX = u.x;
      u.toY = u.y;
      u.moveCost = 0;
      u.moveProgress = 0;
      u.targetId = 0;
      this.events.push({ type: 'die', tick, id: u.id, killerId: u.killerId });
      if (u.pendingXp.length > 0) {
        let lost = 0;
        for (const e of u.pendingXp) lost += e.xp;
        u.pendingXp = [];
        this.events.push({ type: 'xp', tick, id: u.id, amount: lost, change: 'lost' });
      }
      const killer = u.killerId !== 0 ? this.unit(u.killerId) : undefined;
      this.runHooks(u, 'onDeath', killer);
      if (killer !== undefined) {
        killer.kills++;
        if (isActive(killer)) {
          const xp = this.rules.units[u.kind].cost * this.rules.tuning.xpPerCost;
          killer.pendingXp.push({ xp, bankAt: tick + this.rules.tuning.xpBankTicks });
          this.events.push({ type: 'xp', tick, id: killer.id, amount: xp, change: 'pending' });
        }
        this.runHooks(killer, 'onKill', u);
      }
    }
  }

  /** Bank pending XP due by `upTo` (all of it when upTo is Infinity-like: pass maxTicks + bank). */
  xpPhase(all: boolean): void {
    const tick = this.state.tick;
    for (const u of this.state.units) {
      if (!isActive(u) || u.pendingXp.length === 0) continue;
      let k = 0;
      while (k < u.pendingXp.length && (all || u.pendingXp[k]!.bankAt <= tick)) {
        const e = u.pendingXp[k]!;
        u.xp += e.xp;
        this.events.push({ type: 'xp', tick, id: u.id, amount: e.xp, change: 'banked' });
        k++;
      }
      if (k > 0) u.pendingXp = u.pendingXp.slice(k);
    }
  }

  endCheck(): void {
    const state = this.state;
    let aliveA = 0;
    let aliveB = 0;
    for (const u of state.units) {
      if (!u.alive) continue;
      if (u.side === 'A') aliveA++;
      else aliveB++;
    }
    let winner: Winner;
    if (aliveA === 0 || aliveB === 0) {
      winner = aliveA > 0 ? 'A' : aliveB > 0 ? 'B' : 'draw';
      state.endReason = 'eliminated';
    } else if (state.tick >= state.maxTicks) {
      // Safety cap: always a draw, no HP tiebreak (S8b).
      winner = 'draw';
      state.endReason = 'timeout';
    } else {
      if (state.defensiveReleasedAt === 0 && state.tick - state.lastHitTick >= this.rules.tuning.defensiveReleaseTicks) {
        state.defensiveReleasedAt = state.tick;
        this.events.push({ type: 'release', tick: state.tick });
      }
      return;
    }
    state.ended = true;
    state.winner = winner;
    this.xpPhase(true);
    this.events.push({ type: 'end', tick: state.tick, winner, reason: state.endReason });
  }
}

/**
 * Validate the input and build the world and the tick-0 state. Returns the tick-0 events
 * (one 'spawn' per unit, then anything onBattleStart hooks emit). Throws on invalid input.
 */
export function createBattle(input: SimInput, rules: SimRules = DEFAULT_RULES): { world: SimWorld; state: SimState; events: SimEvent[] } {
  const map = input.map;
  const world: SimWorld = { map, rules };
  const maxTicks = input.maxTicks ?? rules.tuning.maxTicks;
  if (!Number.isInteger(maxTicks) || maxTicks < 1) throw new Error(`invalid maxTicks ${maxTicks}`);
  if (!Number.isInteger(input.roundSeed)) throw new Error(`invalid roundSeed ${input.roundSeed}`);

  const setups = input.units.slice().sort((a, b) => a.id - b.id);
  const taken = new Int16Array(map.width * map.height);
  const units: UnitState[] = [];
  for (let i = 0; i < setups.length; i++) {
    const s = setups[i]!;
    const who = `unit ${s.id}`;
    if (!Number.isInteger(s.id) || s.id < 1 || s.id > MAX_UNIT_ID) throw new Error(`${who}: id must be an integer in 1..${MAX_UNIT_ID}`);
    if (i > 0 && setups[i - 1]!.id === s.id) throw new Error(`${who}: duplicate id`);
    if (s.side !== 'A' && s.side !== 'B') throw new Error(`${who}: invalid side`);
    const def = rules.units[s.kind];
    if (def === undefined) throw new Error(`${who}: unknown kind '${String(s.kind)}'`);
    if (!Number.isInteger(s.x) || !Number.isInteger(s.y) || !blockInBounds(map, s.x, s.y)) {
      throw new Error(`${who}: block (${s.x}, ${s.y}) is off the board`);
    }
    for (let dy = 0; dy < 2; dy++) {
      for (let dx = 0; dx < 2; dx++) {
        const t = (s.y + dy) * map.width + s.x + dx;
        if (taken[t] !== 0) throw new Error(`${who}: overlaps unit ${taken[t]}`);
        taken[t] = s.id;
      }
    }
    validateEffectRefs(s.effects, rules, who, s.kind);
    const effects = s.effects.map((ref) => makeEffectInstance(effectDef(rules, ref.id), ref.stacks, 0, 0));
    const stats = computeStats(def, effects, rules);
    units.push({
      id: s.id,
      side: s.side,
      kind: s.kind,
      stance: s.stance,
      x: s.x,
      y: s.y,
      homeX: s.x,
      homeY: s.y,
      facing: s.side === 'A' ? 0 : 2,
      toX: s.x,
      toY: s.y,
      moveCost: 0,
      moveProgress: 0,
      hp: stats.maxHp,
      alive: true,
      killerId: 0,
      targetId: 0,
      repathAt: 0,
      plant: 0,
      primaryReadyAt: 0,
      secondaryReadyAt: 0,
      shield: stats.shield,
      healTargetId: 0,
      kills: 0,
      xp: 0,
      pendingXp: [],
      stats,
      effects,
    });
  }

  const state: SimState = {
    tick: 0,
    maxTicks,
    rngState: input.roundSeed >>> 0,
    units,
    projectiles: [],
    nextProjectileId: 1,
    lastHitTick: 0,
    defensiveReleasedAt: 0,
    ended: false,
    winner: '',
    endReason: '',
  };

  const rt = new Runtime(world, state);
  rt.movementDone = true;
  for (const u of units) {
    rt.emit({
      type: 'spawn',
      tick: 0,
      id: u.id,
      side: u.side,
      kind: u.kind,
      stance: u.stance,
      x: u.x,
      y: u.y,
      facing: u.facing,
      hp: u.hp,
      maxHp: u.stats.maxHp,
      shield: u.shield,
    });
  }
  for (const u of units) rt.runHooks(u, 'onBattleStart');
  return { world, state, events: rt.events };
}

/** Advance the battle by one tick (see TICK ORDER). Mutates state; returns the tick's events. */
export function step(world: SimWorld, state: SimState): SimEvent[] {
  if (state.ended) return [];
  state.tick++;
  const rt = new Runtime(world, state);
  rt.effectsPhase();
  rt.targetingPhase();
  rt.movementPhase();
  rt.firingPhase();
  rt.projectilesPhase();
  rt.deathsPhase();
  rt.xpPhase(false);
  rt.endCheck();
  return rt.events;
}

/** Run a whole battle. The same input and rules always give the same result. */
export function simulate(input: SimInput, rules: SimRules = DEFAULT_RULES): SimResult {
  const { world, state, events } = createBattle(input, rules);
  const checkpoints: { tick: number; hash: number }[] = [];
  while (!state.ended) {
    const tickEvents = step(world, state);
    for (const e of tickEvents) events.push(e);
    if (state.tick % HASH_INTERVAL === 0) checkpoints.push({ tick: state.tick, hash: hashState(state) });
  }
  return {
    events,
    finalState: state,
    finalHash: hashState(state),
    checkpoints,
    winner: state.winner === '' ? 'draw' : state.winner,
    endReason: state.endReason === '' ? 'timeout' : state.endReason,
    ticks: state.tick,
    outcomes: state.units.map((u) => ({ id: u.id, side: u.side, alive: u.alive, hp: u.hp, kills: u.kills, xp: u.xp })),
  };
}
