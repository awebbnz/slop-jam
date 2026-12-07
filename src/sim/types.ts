// Shared simulation types. Pure TypeScript: no DOM, no Three.js.
// Determinism: whole numbers only in sim state (see docs/06-tech-architecture.md).

/** Player side. A owns rows y < height/2 (0..23 on the 72 x 48 board), B owns the rest (24..47). */
export type Side = 'A' | 'B';

/**
 * Grid facing. 0 = +y (toward side B), 1 = +x, 2 = -y (toward side A), 3 = -x.
 * Units on side A face 0 at battle start, units on side B face 2.
 */
export type Facing = 0 | 1 | 2 | 3;

/** Unit type keys for the MVP roster (docs/02-gameplay.md). */
export type UnitKind =
  | 'zippy'
  | 'pip'
  | 'patch'
  | 'shelly'
  | 'bruno'
  | 'sparky'
  | 'boomer'
  | 'stompy';

export const UNIT_KINDS: readonly UnitKind[] = [
  'zippy',
  'pip',
  'patch',
  'shelly',
  'bruno',
  'sparky',
  'boomer',
  'stompy',
];

/**
 * Terrain heights, 0..+5 steps (no pits). Index is y * width + x.
 * x runs 0..width-1 (columns), y runs 0..height-1 (rows, side A first).
 */
export interface HeightMap {
  readonly width: number;
  readonly height: number;
  readonly heights: Int8Array;
}

export function tileIndex(map: HeightMap, x: number, y: number): number {
  return y * map.width + x;
}

export function heightAt(map: HeightMap, x: number, y: number): number {
  return map.heights[y * map.width + x]!;
}

/** Which side owns row y. */
export function sideOfRow(map: HeightMap, y: number): Side {
  return y < map.height / 2 ? 'A' : 'B';
}

/** Height a 2x2 unit stands at when its block origin is (x, y): the highest of the four tiles. */
export function blockHeight(map: HeightMap, x: number, y: number): number {
  const w = map.width;
  const i = y * w + x;
  const h = map.heights;
  let m = h[i]!;
  if (h[i + 1]! > m) m = h[i + 1]!;
  if (h[i + w]! > m) m = h[i + w]!;
  if (h[i + w + 1]! > m) m = h[i + w + 1]!;
  return m;
}

/** True if (x, y) is a legal block origin: the whole 2x2 block is on the board. */
export function blockInBounds(map: HeightMap, x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x <= map.width - 2 && y <= map.height - 2;
}

// =================================================================================================
// Battle simulation types (M1a). Conventions: src/sim/fixed.ts. Tick order: src/sim/sim.ts.
// SimState holds plain data only (integers, strings, booleans, arrays, plain objects): it is
// hashed generically by hashState, which throws on floats, undefined and functions.
// =================================================================================================

export type Stance = 'aggressive' | 'balanced' | 'defensive';

/** 'melee' is Patch's wrench: direct, instant, no splash, used only when standing still. */
export type WeaponKind = 'mg' | 'missile' | 'bomb' | 'artillery' | 'melee';

/** How a weapon may be used while its unit is moving. */
export type FireWhileMoving = 'yes' | 'slow' | 'no';

/** Properties shared by every weapon of one kind (docs/02-gameplay.md, Weapons). */
export interface WeaponKindDef {
  readonly kind: WeaponKind;
  /** Minimum range in tiles (0 = none). */
  readonly minRange: number;
  /** Flight time in ticks at the shortest and the longest shot. */
  readonly flightTicksMin: number;
  readonly flightTicksMax: number;
  /** Splash radius in tiles (0 = single target). */
  readonly splashRadius: number;
  /** Direct fire: needs the shooter's own line of sight. Lobbed weapons ignore it. */
  readonly needsLos: boolean;
  /** Ticks the unit must stand still before firing (artillery plants). */
  readonly plantTicks: number;
  readonly fireWhileMoving: FireWhileMoving;
  /**
   * Scatter of a lobbed or missile shot in millitiles: each shot's landing point is moved by
   * a seeded offset in [-scatter, +scatter] on each axis. 0 for machine guns (never scattered).
   */
  readonly scatter: number;
}

/** Healing ability (Patch). The healer heals one ally every `interval` ticks. */
export interface HealSpec {
  /** HP restored per heal pulse. */
  readonly amount: number;
  /** Ticks between pulses. */
  readonly interval: number;
  /** Range in tiles (no line of sight needed). */
  readonly range: number;
}

/**
 * How a unit picks among visible enemies when no taunt applies:
 *  - 'nearest': nearest (after `prefers`).
 *  - 'clump':   the attackable enemy with the most enemy value (cost) inside the primary
 *               weapon's splash radius around it (artillery).
 */
export type TargetingMode = 'nearest' | 'clump';

/** One weapon mounted on a unit type. */
export interface WeaponMount {
  readonly weapon: WeaponKind;
  /** Damage per projectile. */
  readonly damage: number;
  /** Projectiles per attack (Bruno's salvo is 3). */
  readonly salvo: number;
  /** Ticks between attacks. */
  readonly interval: number;
  /** Maximum range in tiles. */
  readonly range: number;
}

/** Static definition of a unit type (src/data/units.ts). */
export interface UnitDef {
  readonly kind: UnitKind;
  /** Base deployment cost (supply). */
  readonly cost: number;
  readonly maxHp: number;
  /** Flat damage reduction per hit: 0 light, 1 medium, 2 heavy, 3 super-heavy. */
  readonly armour: number;
  /** Move speed in millitiles per tick (tiles/s * 50). */
  readonly speed: number;
  /** Engagement range in tiles: the primary weapon's range, or the heal range for Patch. */
  readonly range: number;
  readonly primary: WeaponMount | null;
  readonly secondary: WeaponMount | null;
  /** Kinds this unit prefers to target when any of them is visible (Zippy: artillery and bombers). */
  readonly prefers: readonly UnitKind[];
  readonly targeting: TargetingMode;
  /** Enemies within this many tiles must target this unit (Bruno). 0 = no taunt. */
  readonly tauntRange: number;
  /** Shield pool at battle start (Shelly). 0 = no shield. */
  readonly shield: number;
  /** Allies within this many tiles of the shield carrier are covered by its bubble. */
  readonly shieldRadius: number;
  readonly heal: HealSpec | null;
}

/** Shared combat tuning (src/data/combat.ts). All whole numbers. */
export interface CombatTuning {
  readonly maxTicks: number;
  readonly footprint: number;
  readonly slopeCostBp: number;
  readonly sightBonus: number;
  readonly sightPerStep: number;
  readonly highGroundRangePerStep: number;
  readonly highGroundRangeMax: number;
  readonly losBlockSteps: number;
  readonly repathWaitTicks: number;
  readonly maxHookDepth: number;
  /** Ticks after a shell is fired before a unit reacts to its landing marker (Quick Reflexes halves it). */
  readonly evadeDelayTicks: number;
  /** An evading unit looks for a safe block at most this many tiles (Chebyshev) from where it stands. */
  readonly evadeSearchRadius: number;
  /** Aggressive units only evade below this share of max HP (or when the shell alone would kill them). */
  readonly aggressiveEvadeHpBp: number;
  /** Splash damage at the edge of the radius, in basis points of full damage (5000 = 50%). */
  readonly splashEdgeBp: number;
  /** Attack interval multiplier for 'slow' fire-while-moving weapons when fired mid-step. */
  readonly slowFireBp: number;
  /** Damage taken multiplier for shell, bomb and missile hits on a unit inside a live shield bubble. */
  readonly shieldShellBp: number;
  /** Defensive stance: stays within this many tiles (Euclidean, block origins) of its starting block. */
  readonly leashTiles: number;
  /**
   * Anti-stalemate (S8b): when no unit has fired for this many ticks, Defensive units are released
   * (they act as Balanced for the rest of the battle). See TICK ORDER 9 in sim.ts.
   */
  readonly defensiveReleaseTicks: number;
  /** Kill XP = victim cost * xpPerCost. */
  readonly xpPerCost: number;
  /** Pending kill XP banks after the killer survives this many ticks. */
  readonly xpBankTicks: number;
}

// ---- Stats and modifiers ---------------------------------------------------------------------

/**
 * Stats that effects can modify. To add a stat (S6): add the key here and to STAT_KEYS, and
 * give it a base value in baseStats() (src/sim/effects.ts). Nothing else changes.
 *  - maxHp, armour, speed (millitiles/tick), range (tiles, primary weapon or heal),
 *    sight (tiles, before height bonus)
 *  - damageBp: outgoing damage multiplier. damageTakenBp: incoming, all damage.
 *    splashTakenBp: incoming, splash hits only (multiplies with damageTakenBp).
 * Primary weapon only (the secondary MG uses its mount and weapon-kind values as they are):
 *  - salvo: projectiles per attack. flightBp: flight time multiplier. splash: splash radius in
 *    millitiles. scatter: scatter in millitiles. plantTicks: ticks standing still before firing.
 *    leadBp: share of the target's predicted movement the aim leads by (0 = none).
 *    moveFireBp: attack interval multiplier when fired mid-step; 0 = cannot fire mid-step.
 * Abilities:
 *  - evadeDelay: ticks before reacting to a landing marker. tauntRange: tiles (0 = none).
 *    shield: shield pool at battle start. heal: HP per heal pulse (0 = not a healer).
 *    healTargets: allies healed per pulse (1 for a healer, 0 otherwise).
 * Added for upgrades (S6); all are 0 without an effect:
 *  - highRange: extra range in tiles for the primary weapon while the shooter stands above its
 *    target, on top of the normal high-ground bonus and its cap (Spotter).
 *  - retreatHpBp: below this share of max hp the unit walks back to its starting block
 *    (TICK ORDER 4.b.ii, Hit and Run). 0 = never.
 *  - stun: while > 0 the unit does not fire or heal (TICK ORDER 5). The core does not stop a
 *    stunned unit from moving: a stun effect must also carry a speed modifier of -100%, which
 *    freezes a step in progress and re-times it for the replay (see 'stunned', data/effects.ts).
 */
export type StatKey =
  | 'maxHp'
  | 'armour'
  | 'speed'
  | 'range'
  | 'sight'
  | 'damageBp'
  | 'damageTakenBp'
  | 'splashTakenBp'
  | 'salvo'
  | 'flightBp'
  | 'splash'
  | 'scatter'
  | 'plantTicks'
  | 'leadBp'
  | 'moveFireBp'
  | 'evadeDelay'
  | 'tauntRange'
  | 'shield'
  | 'heal'
  | 'healTargets'
  | 'highRange'
  | 'retreatHpBp'
  | 'stun';

export const STAT_KEYS: readonly StatKey[] = [
  'maxHp',
  'armour',
  'speed',
  'range',
  'sight',
  'damageBp',
  'damageTakenBp',
  'splashTakenBp',
  'salvo',
  'flightBp',
  'splash',
  'scatter',
  'plantTicks',
  'leadBp',
  'moveFireBp',
  'evadeDelay',
  'tauntRange',
  'shield',
  'heal',
  'healTargets',
  'highRange',
  'retreatHpBp',
  'stun',
];

export type UnitStats = Record<StatKey, number>;

/**
 * One stat modifier, applied once per stack of its effect.
 * final = floor(base * (BP + sum of addBp) / BP) + sum of add, then clamped to >= 0 (maxHp >= 1).
 * Percentages are additive across effects, never multiplied together (docs/04-progression.md).
 */
export interface StatMod {
  readonly stat: StatKey;
  /** Additive percentage of the base value, in basis points. May be negative. */
  readonly addBp?: number;
  /** Flat amount added after the percentage. May be negative. */
  readonly add?: number;
}

// ---- Effects (the hook layer) ----------------------------------------------------------------

/** An effect requested on a unit in the battle input (upgrade, Wrecked, ...). */
export interface EffectRef {
  readonly id: string;
  readonly stacks: number;
}

/** A live effect on a unit. Plain integers so it can be hashed. */
export interface EffectInstance {
  id: string;
  stacks: number;
  appliedTick: number;
  /** Tick at which the effect is removed (in the EFFECTS phase); 0 = permanent. */
  expiresAt: number;
  /** Next tick at which onPeriodic runs; 0 = not periodic. */
  nextAt: number;
  /** Free integer scratch for the effect's own hooks (charges used, toggles, ...). */
  counter: number;
}

/**
 * A hit being resolved. Hooks may change amount, dealtBp, takenBp, armour, minDamage and cancelled.
 * final = max(minDamage, floor(floor(amount * dealtBp / BP) * takenBp / BP) - armour); 0 if cancelled.
 */
export interface Hit {
  /** Attacking unit id, 0 if none (environment). */
  readonly sourceId: number;
  readonly targetId: number;
  /** Weapon that caused the hit, or 'effect' for damage dealt by an effect hook. */
  readonly weapon: WeaponKind | 'effect';
  /** True for splash hits (uses splashTakenBp as well). */
  readonly splash: boolean;
  /** Id of the projectile that caused it, 0 if none. */
  readonly projectileId: number;
  /** Raw damage, after splash falloff, before multipliers and armour. */
  amount: number;
  dealtBp: number;
  takenBp: number;
  armour: number;
  /** Least damage the hit does after armour: 1, unless a hook raises it (Armour Piercing). */
  minDamage: number;
  cancelled: boolean;
  /** Filled in by the core after the modify hooks have run. */
  final: number;
}

export interface DamageSpec {
  sourceId: number;
  targetId: number;
  amount: number;
  weapon: WeaponKind | 'effect';
  splash?: boolean;
  projectileId?: number;
}

/** A projectile about to be spawned. Positions are in millitiles (tile * SUB). */
export interface ProjectileSpec {
  ownerId: number;
  weapon: WeaponKind;
  fromX: number;
  fromY: number;
  /** Landing point, fixed at the moment of firing. */
  toX: number;
  toY: number;
  /** Ticks in the air (0 = lands in this tick's PROJECTILES phase). */
  flightTicks: number;
  damage: number;
  /** Splash radius in millitiles (0 = none). */
  splashRadius: number;
  /** Unit the shot was aimed at, 0 if none. Direct-fire weapons hit this unit. */
  targetId: number;
  /** 0 for a shot fired by a weapon; hooks that spawn follow-ups (cluster, re-explode) use 1+. */
  gen?: number;
  /** Effect id that spawned it, '' for a normal shot. */
  source?: string;
}

export interface Projectile {
  id: number;
  ownerId: number;
  side: Side;
  weapon: WeaponKind;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  firedTick: number;
  landTick: number;
  damage: number;
  splashRadius: number;
  targetId: number;
  gen: number;
  source: string;
}

export type WeaponSlot = 'primary' | 'secondary';

/** An attack about to be fired (built by planAttack, combat.ts). onFire hooks may edit, add or remove shots. */
export interface ShotPlan {
  readonly shooterId: number;
  readonly targetId: number;
  readonly slot: WeaponSlot;
  shots: ProjectileSpec[];
}

/**
 * What hooks may do. Hooks must be deterministic: read only ctx and their arguments, change
 * the battle only through these methods (or the mutable fields of Hit / ShotPlan / fx.counter),
 * use ctx.rngInt for randomness, and keep all numbers whole.
 */
export interface SimContext {
  readonly map: HeightMap;
  readonly rules: SimRules;
  readonly state: SimState;
  /** Unit by id (alive or dead), or undefined. */
  unit(id: number): UnitState | undefined;
  /** Seeded random integer in [0, maxExclusive). */
  rngInt(maxExclusive: number): number;
  emit(event: SimEvent): void;
  /** Resolve a hit through the full damage pipeline. Returns the damage dealt (0 if none). */
  damage(spec: DamageSpec): number;
  /** Restore HP up to maxHp. Returns the amount healed. */
  heal(targetId: number, amount: number, sourceId: number): number;
  /**
   * Add an effect, or add stacks to (and refresh the duration of) one the unit already has.
   * durationTicks 0 or omitted uses the effect's own default (0 = permanent).
   */
  applyEffect(unitId: number, effectId: string, stacks?: number, durationTicks?: number): void;
  removeEffect(unitId: number, effectId: string): void;
  spawnProjectile(spec: ProjectileSpec): Projectile;
}

/**
 * Hooks an effect can implement. `self` is the unit that carries the effect and `fx` its
 * instance. Order of calls is fixed: units in ascending id, a unit's effects in list order.
 * Hooks of a dead unit still run for its projectiles (onLand, onProjectileTick).
 */
export interface EffectHooks {
  /** Once, at tick 0, after all units have spawned. */
  onBattleStart?(ctx: SimContext, self: UnitState, fx: EffectInstance): void;
  /** Every EffectDef.periodTicks ticks, in the EFFECTS phase. */
  onPeriodic?(ctx: SimContext, self: UnitState, fx: EffectInstance): void;
  /** When the effect is removed because its duration ran out. */
  onExpire?(ctx: SimContext, self: UnitState, fx: EffectInstance): void;
  /** Before self's attack spawns its projectiles. May edit plan.shots. */
  onFire?(ctx: SimContext, self: UnitState, fx: EffectInstance, plan: ShotPlan): void;
  /**
   * Each tick for each of self's projectiles in flight (homing). May edit toX / toY / landTick;
   * the core clamps the point to the board and emits an 'aim' event if anything changed.
   */
  onProjectileTick?(ctx: SimContext, self: UnitState, fx: EffectInstance, proj: Projectile): void;
  /** When one of self's projectiles lands, after its damage has been resolved. */
  onLand?(ctx: SimContext, self: UnitState, fx: EffectInstance, proj: Projectile): void;
  /** self is attacking: adjust the hit before it is applied. */
  modifyDamageDealt?(ctx: SimContext, self: UnitState, fx: EffectInstance, hit: Hit): void;
  /** self is being hit: adjust or cancel the hit before it is applied. */
  modifyDamageTaken?(ctx: SimContext, self: UnitState, fx: EffectInstance, hit: Hit): void;
  /** After self's hit was applied (hit.final is set). */
  onDamageDealt?(ctx: SimContext, self: UnitState, fx: EffectInstance, hit: Hit): void;
  /** After self took a hit (hit.final is set; self.hp may be <= 0). */
  onDamageTaken?(ctx: SimContext, self: UnitState, fx: EffectInstance, hit: Hit): void;
  /** In the DEATHS phase, when self is credited with a kill. */
  onKill?(ctx: SimContext, self: UnitState, fx: EffectInstance, victim: UnitState): void;
  /** In the DEATHS phase, when self dies. killer may be undefined. */
  onDeath?(ctx: SimContext, self: UnitState, fx: EffectInstance, killer: UnitState | undefined): void;
}

/** Definition of an effect: an upgrade, a status such as Wrecked, or a timed debuff. */
export interface EffectDef {
  readonly id: string;
  /** Stat modifiers, applied once per stack. */
  readonly mods?: readonly StatMod[];
  /** Highest stack count; extra stacks are ignored. Default 1. */
  readonly maxStacks?: number;
  /** Default duration when applied during a battle; 0 or omitted = permanent. */
  readonly durationTicks?: number;
  /** If set, onPeriodic runs every this many ticks. */
  readonly periodTicks?: number;
  /** Effect ids that may not be on the same unit (guard rails). Checked when the battle is built. */
  readonly excludes?: readonly string[];
  /**
   * Unit kinds that may carry the effect in the battle input (upgrades belong to a class).
   * Omitted = any kind. Checked when the battle is built, not by applyEffect during a battle.
   */
  readonly kinds?: readonly UnitKind[];
  readonly hooks?: EffectHooks;
}

export type UpgradeTier = 'common' | 'class' | 'rare';

/**
 * One upgrade a unit can buy (src/data/upgrades.ts). In a battle it is the effect `effect`
 * (same id), carried in UnitSetup.effects with stacks = the rank owned. The sim reads only
 * `effect`; name, text, tier, minLevel and prices are for the match loop and the UI (S7).
 */
export interface UpgradeDef {
  readonly id: string;
  readonly name: string;
  /** One line for the card. */
  readonly text: string;
  readonly tier: UpgradeTier;
  /** Unit level needed before the upgrade can be offered (rare: 3). */
  readonly minLevel: number;
  /** Supply price of rank 1, 2, ...; its length is the highest rank (= effect.maxStacks). */
  readonly prices: readonly number[];
  /** effect.id === id, effect.kinds lists the unit kinds that can own it. */
  readonly effect: EffectDef;
}

/** Everything constant that the sim reads besides the battle input. */
export interface SimRules {
  readonly units: Readonly<Record<UnitKind, UnitDef>>;
  readonly weapons: Readonly<Record<WeaponKind, WeaponKindDef>>;
  readonly effects: Readonly<Record<string, EffectDef>>;
  readonly tuning: CombatTuning;
}

// ---- Input, state, result --------------------------------------------------------------------

/** One deployed unit in the battle input. */
export interface UnitSetup {
  /** Unique positive integer. Units act in ascending id order. */
  readonly id: number;
  readonly side: Side;
  readonly kind: UnitKind;
  /** Block origin (lowest x, lowest y tile of the 2x2 footprint). */
  readonly x: number;
  readonly y: number;
  readonly stance: Stance;
  /** Upgrades and statuses, in a fixed order (the order hooks run in). */
  readonly effects: readonly EffectRef[];
}

/** Everything that decides a battle. Serialisable; the same input always gives the same result. */
export interface SimInput {
  readonly map: HeightMap;
  readonly roundSeed: number;
  readonly units: readonly UnitSetup[];
  /** Overrides rules.tuning.maxTicks (tests and debugging). */
  readonly maxTicks?: number;
}

export interface UnitState {
  id: number;
  side: Side;
  kind: UnitKind;
  stance: Stance;
  /** Block origin the unit occupies. While moving it is the tile being left, until arrival. */
  x: number;
  y: number;
  /** Starting block origin (defensive leash). */
  homeX: number;
  homeY: number;
  facing: Facing;
  /** Destination of the current step; equal to x, y when not moving. Its block is reserved. */
  toX: number;
  toY: number;
  /** Cost of the current step in millitiles; 0 when not moving. */
  moveCost: number;
  /** Millitiles covered in the current step. */
  moveProgress: number;
  hp: number;
  alive: boolean;
  /** Unit credited with the kill once hp reached 0; 0 if none. */
  killerId: number;
  /** Current target unit id; 0 if none. */
  targetId: number;
  /** The unit does not plan a move before this tick. */
  repathAt: number;
  /** Ticks stood still, counted in FIRING, capped at stats.plantTicks; 0 while mid-step. */
  plant: number;
  /** First tick the primary / secondary weapon (or the heal) may be used again. */
  primaryReadyAt: number;
  secondaryReadyAt: number;
  /** Shield pool left (Shelly); the bubble is up while > 0. */
  shield: number;
  /** Allied unit this healer is healing or following; 0 if none (healers only). */
  healTargetId: number;
  /** Kills credited this battle. */
  kills: number;
  /** XP banked this battle. */
  xp: number;
  /** Kill XP not yet banked, oldest first. */
  pendingXp: PendingXp[];
  /** Current stats: base values with all effect modifiers applied. */
  stats: UnitStats;
  effects: EffectInstance[];
}

export interface PendingXp {
  xp: number;
  /** Tick in whose XP phase it banks if the unit is still alive. */
  bankAt: number;
}

export type EndReason = 'eliminated' | 'timeout';
export type Winner = Side | 'draw';

export interface SimState {
  /** Completed ticks. step() runs tick number state.tick + 1. */
  tick: number;
  maxTicks: number;
  /** mulberry32 state (uint32), see prng.ts rngU32. */
  rngState: number;
  /** Sorted by id, ascending. Dead units stay in the list with alive = false. */
  units: UnitState[];
  /** Sorted by id, ascending. */
  projectiles: Projectile[];
  nextProjectileId: number;
  /** Last tick in which a hit landed on any unit (damage to HP or a shield; 0 = none yet). Drives the Defensive release. */
  lastHitTick: number;
  /** Tick in which Defensive units were released (they act as Balanced from then on); 0 = not released. */
  defensiveReleasedAt: number;
  ended: boolean;
  /** '' until the battle has ended. */
  winner: Winner | '';
  endReason: EndReason | '';
}

/** Constant data for one battle: built once by createBattle, passed to every step. */
export interface SimWorld {
  readonly map: HeightMap;
  readonly rules: SimRules;
}

/**
 * The event stream the replay renderer plays back. Every event carries the tick it happened in.
 * Positions x, y are block origins in tiles unless the name says Milli (millitiles).
 */
export type SimEvent =
  | {
      type: 'spawn';
      tick: number;
      id: number;
      side: Side;
      kind: UnitKind;
      stance: Stance;
      x: number;
      y: number;
      facing: Facing;
      hp: number;
      maxHp: number;
      /** Shield pool at battle start (Shelly, with Thick Bubble), 0 for units without one. */
      shield: number;
    }
  /**
   * A unit starts a one-tile step, or its step is re-timed because its speed changed. At the
   * end of `tick` it has covered progressBp of the way from (fromX, fromY) to (toX, toY); its
   * position switches to (toX, toY) in arriveTick (at its current speed).
   */
  | {
      type: 'move';
      tick: number;
      id: number;
      fromX: number;
      fromY: number;
      toX: number;
      toY: number;
      facing: Facing;
      /** Share of the step already covered at the end of `tick`, in basis points. */
      progressBp: number;
      /** Tick in which the unit arrives, at current speed. */
      arriveTick: number;
    }
  | { type: 'face'; tick: number; id: number; facing: Facing }
  | { type: 'target'; tick: number; id: number; targetId: number }
  /** A projectile was fired. For lobbed weapons this is also the landing marker. */
  | {
      type: 'fire';
      tick: number;
      projectileId: number;
      ownerId: number;
      weapon: WeaponKind;
      fromMilliX: number;
      fromMilliY: number;
      toMilliX: number;
      toMilliY: number;
      landTick: number;
      splashRadiusMilli: number;
      targetId: number;
      gen: number;
    }
  /**
   * A projectile in flight was re-aimed by an onProjectileTick hook (Homing): its landing marker
   * and landing point move to (toMilliX, toMilliY), landing in landTick.
   */
  | { type: 'aim'; tick: number; projectileId: number; toMilliX: number; toMilliY: number; landTick: number }
  | { type: 'land'; tick: number; projectileId: number; ownerId: number; weapon: WeaponKind; milliX: number; milliY: number }
  | {
      type: 'damage';
      tick: number;
      targetId: number;
      sourceId: number;
      amount: number;
      hp: number;
      weapon: WeaponKind | 'effect';
      splash: boolean;
    }
  | { type: 'heal'; tick: number; targetId: number; sourceId: number; amount: number; hp: number }
  | { type: 'effect'; tick: number; id: number; effectId: string; stacks: number; change: 'applied' | 'removed' }
  /**
   * An ability of unit `id` triggered (Earthquake, Reactive Armour, Afterimage): for the replay
   * to show. radiusMilli is the area around the unit's centre it affected, 0 if it has no area.
   */
  | { type: 'proc'; tick: number; id: number; effectId: string; radiusMilli: number }
  | { type: 'die'; tick: number; id: number; killerId: number }
  /** A shield bubble absorbed part of a hit on targetId; `shield` is the pool left on carrier `id`. */
  | { type: 'shield'; tick: number; id: number; targetId: number; absorbed: number; shield: number }
  /** Kill XP became pending, banked, or was lost because the unit died first. */
  | { type: 'xp'; tick: number; id: number; amount: number; change: 'pending' | 'banked' | 'lost' }
  /** No hit landed for tuning.defensiveReleaseTicks: Defensive units act as Balanced from now on (S8b). */
  | { type: 'release'; tick: number }
  /** reason 'timeout' means the safety cap was reached; the winner is then always 'draw' (S8b). */
  | { type: 'end'; tick: number; winner: Winner; reason: EndReason };

export interface SimResult {
  readonly events: SimEvent[];
  readonly finalState: SimState;
  readonly finalHash: number;
  /** State hash after every HASH_INTERVAL ticks (for the later two-device desync check). */
  readonly checkpoints: { tick: number; hash: number }[];
  readonly winner: Winner;
  readonly endReason: EndReason;
  readonly ticks: number;
  /** Per unit, ascending id: what the match loop needs after the battle. */
  readonly outcomes: UnitOutcome[];
}

export interface UnitOutcome {
  readonly id: number;
  readonly side: Side;
  readonly alive: boolean;
  readonly hp: number;
  readonly kills: number;
  /** XP banked this battle (pending XP of survivors banks when the battle ends). */
  readonly xp: number;
}
