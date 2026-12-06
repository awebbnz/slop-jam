// The battle simulation core: createBattle, step, simulate.
//
// Pure and deterministic (see src/sim/fixed.ts for the number rules). The replay renders the
// event list returned by simulate(), so the result of a battle is known before playback starts.
//
// =================================================================================================
// TICK ORDER. step() runs tick number T = state.tick + 1. Phases run in this order, and inside a
// phase units and projectiles are handled in ascending id order. A unit is "active" if it is
// alive and has hp > 0. Phases marked [S3] are reserved for the combat rules session; their
// place in the order is fixed here.
//
//  1. EFFECTS      For each active unit, each effect in list order: an effect whose expiresAt
//                  <= T is removed (onExpire, stats recomputed); otherwise if nextAt <= T its
//                  onPeriodic runs and nextAt advances by the period. A unit brought to 0 hp
//                  earlier in this phase is no longer active, so its own periodic hooks do
//                  not run (damage-taken hooks still do).
//  2. VISION       Team vision is computed from positions as they are now. Shared: a unit is
//                  visible if any active enemy sees it.
//  3. TARGETING    Each active unit targets the nearest visible active enemy (squared tile
//                  distance between block origins, ties to the lower id), or nothing.
//                  [S3: target preferences, taunt, stance, minimum range, secondary weapon.]
//  4. MOVEMENT     Each active unit:
//                  a. Mid-step: progress += speed. On reaching the step cost the unit arrives:
//                     its position becomes the destination, the tiles it left are released
//                     at once (a higher id may enter them this same tick), and the overshoot
//                     is carried into the next step if one starts this tick.
//                  b. Not mid-step (including just arrived): if its target is engaged (in
//                     effective range, with line of sight if its weapon needs it) it holds and
//                     turns to face it. Otherwise it plans with A* toward its target, or toward
//                     the nearest active enemy if it has no target, and starts the first step:
//                     the destination block is reserved immediately, so no two units ever
//                     overlap. If there is no step to take it waits repathWaitTicks.
//                  [S3: evade, plant, defensive leash, fall back.]
//  5. FIRING       [S3] Builds a ShotPlan per attack, runs onFire, spawns projectiles.
//  6. PROJECTILES  For each projectile that existed when the phase began: onProjectileTick,
//                  then if landTick <= T it lands: 'land' event, [S3: damage resolution],
//                  onLand, removed. Projectiles spawned during this phase wait for tick T + 1.
//  7. DEATHS       Each unit that is alive with hp <= 0 dies: its tiles are released, 'die' is
//                  emitted, then its onDeath and its killer's onKill run. Damage is applied to
//                  hp the moment it is dealt, but units only die here, so two units can kill
//                  each other in the same tick. A unit at 0 hp takes no further damage and the
//                  kill belongs to whoever brought it to 0. [S3: pending XP.]
//  8. END CHECK    If a side has no living units the other side wins ('eliminated'; both empty
//                  is a draw). Otherwise at T >= maxTicks the side with more total hp wins
//                  ('timeout'; equal is a draw).
//
// DAMAGE reported in 'damage' events and returned by damage() is the full hit after armour; it
// is not capped at the target's remaining hp (the event's hp field is).
//
// HOOKS run inside the phases above and act through SimContext. A hook that deals damage can
// trigger more hooks; beyond tuning.maxHookDepth nested levels the damage still applies but
// hooks are skipped. Hooks see a snapshot of the unit's effect list taken before the first call.
// =================================================================================================
import { computeStats, effectDef, makeEffectInstance, validateEffectRefs } from './effects';
import { BP, distSq, mulBp, ticksToCover } from './fixed';
import { hashState } from './hash';
import { canStep, findPath } from './pathfind';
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
import { computeVisibility, hasLineOfSight, inRange } from './vision';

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
      cancelled: false,
      final: 0,
    };
    const hooksOn = this.hookDepth < this.rules.tuning.maxHookDepth;
    this.hookDepth++;
    try {
      if (hooksOn) {
        if (source !== undefined) this.runHooks(source, 'modifyDamageDealt', hit);
        this.runHooks(target, 'modifyDamageTaken', hit);
      }
      if (hit.cancelled || hit.amount <= 0) return 0;
      let final = mulBp(mulBp(hit.amount, hit.dealtBp), hit.takenBp) - hit.armour;
      if (final < 1) final = 1;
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
      let best = 0;
      let bestD = 0;
      for (let i = 0; i < units.length; i++) {
        const e = units[i]!;
        if (e.side === u.side || visible[i] !== 1 || !isActive(e)) continue;
        const d = distSq(u.x, u.y, e.x, e.y);
        if (best === 0 || d < bestD) {
          best = e.id;
          bestD = d;
        }
      }
      if (best !== u.targetId) {
        u.targetId = best;
        this.events.push({ type: 'target', tick: this.state.tick, id: u.id, targetId: best });
      }
    }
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

  weaponNeedsLos(u: UnitState): boolean {
    const primary = this.rules.units[u.kind].primary;
    return primary !== null && this.rules.weapons[primary.weapon].needsLos;
  }

  /** Could a unit like `u` standing at (x, y) engage a target at (tx, ty)? */
  canEngageFrom(u: UnitState, x: number, y: number, tx: number, ty: number, needLos: boolean): boolean {
    const tuning = this.rules.tuning;
    if (!inRange(this.map, tuning, u.stats.range, x, y, tx, ty)) return false;
    return !needLos || hasLineOfSight(this.map, tuning, x, y, tx, ty);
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

  decideMove(u: UnitState, carry: number): void {
    const tick = this.state.tick;
    const target = u.targetId !== 0 ? this.unit(u.targetId) : undefined;
    const goal = target !== undefined && isActive(target) ? target : this.nearestEnemy(u);
    if (goal === undefined) return;
    const blind = goal !== target;
    const weaponLos = this.weaponNeedsLos(u);
    if (!blind && this.canEngageFrom(u, u.x, u.y, goal.x, goal.y, weaponLos)) {
      const facing = facingFor(goal.x - u.x, goal.y - u.y, u.facing);
      if (facing !== u.facing) {
        u.facing = facing;
        this.events.push({ type: 'face', tick, id: u.id, facing });
      }
      return;
    }
    if (tick < u.repathAt || u.stats.speed <= 0) return;
    // Without team vision of the goal the unit walks until it can see it itself.
    const needLos = weaponLos || blind;
    const tuning = this.rules.tuning;
    const gx = goal.x;
    const gy = goal.y;
    const path = findPath({
      map: this.map,
      occ: this.occ,
      selfId: u.id,
      fromX: u.x,
      fromY: u.y,
      targetX: gx,
      targetY: gy,
      goalRadius: u.stats.range + tuning.highGroundRangeMax,
      slopeCostBp: tuning.slopeCostBp,
      isGoal: (x, y) => this.canEngageFrom(u, x, y, gx, gy, needLos),
    });
    const first = path.steps[0];
    if (first === undefined || !canStep(this.map, this.occ, u.id, u.x, u.y, first.x, first.y)) {
      u.repathAt = tick + tuning.repathWaitTicks;
      return;
    }
    u.toX = first.x;
    u.toY = first.y;
    u.moveCost = first.cost;
    u.moveProgress = carry < first.cost ? carry : first.cost - 1;
    u.facing = facingFor(first.x - u.x, first.y - u.y, u.facing);
    this.mark(first.x, first.y, u.id);
    // The step starts after this unit's advance for the tick, so nothing more is added.
    this.movementDone = true;
    this.emitMove(u);
    this.movementDone = false;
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
      if (owner !== undefined) this.runHooks(owner, 'onProjectileTick', p);
      if (p.landTick > tick) {
        landed.push(false);
        continue;
      }
      landed.push(true);
      this.events.push({ type: 'land', tick, projectileId: p.id, ownerId: p.ownerId, weapon: p.weapon, milliX: p.toX, milliY: p.toY });
      // [S3] Damage resolution for the landing goes here, before onLand.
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
      const killer = u.killerId !== 0 ? this.unit(u.killerId) : undefined;
      this.runHooks(u, 'onDeath', killer);
      if (killer !== undefined) this.runHooks(killer, 'onKill', u);
    }
  }

  endCheck(): void {
    const state = this.state;
    let aliveA = 0;
    let aliveB = 0;
    let hpA = 0;
    let hpB = 0;
    for (const u of state.units) {
      if (!u.alive) continue;
      if (u.side === 'A') {
        aliveA++;
        hpA += u.hp;
      } else {
        aliveB++;
        hpB += u.hp;
      }
    }
    let winner: Winner;
    if (aliveA === 0 || aliveB === 0) {
      winner = aliveA > 0 ? 'A' : aliveB > 0 ? 'B' : 'draw';
      state.endReason = 'eliminated';
    } else if (state.tick >= state.maxTicks) {
      winner = hpA > hpB ? 'A' : hpB > hpA ? 'B' : 'draw';
      state.endReason = 'timeout';
    } else {
      return;
    }
    state.ended = true;
    state.winner = winner;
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
    validateEffectRefs(s.effects, rules, who);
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
  // 5. FIRING [S3]
  rt.projectilesPhase();
  rt.deathsPhase();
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
  };
}
