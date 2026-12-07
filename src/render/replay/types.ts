// Shared interfaces for the battle replay (S4, M1c). Render side: floats are fine, no Three.js
// in this file. The replay is built from SimEvent[] only (the result of simulate()).
//
// TIME. Playback time t is a float in ticks (TICKS_PER_SECOND = 20 per second). An event with
// tick T describes the state at the end of tick T, so the discrete state at time t (hp, alive,
// shield, target, ...) is the result of every event with tick <= floor(t). Movement and turning
// are interpolated continuously. Spawn events have tick 0, so t = 0 is the starting layout.
//
// POSITIONS are tile-centre coordinates (see layout.ts milliToTile): tile x's centre is x, a unit
// block with origin (x, y) is centred at (x + 0.5, y + 0.5), a millitile m maps to m / 1000 - 0.5.
import type { Facing, SimEvent, Side, Stance, UnitKind, WeaponKind, Winner, EndReason } from '../../sim/types';

/** Static facts about one unit, from its spawn event. */
export interface ReplayUnitInfo {
  readonly id: number;
  readonly side: Side;
  readonly kind: UnitKind;
  readonly stance: Stance;
  readonly maxHp: number;
  /** Shield pool at battle start (spawn event; Thick Bubble raises it), 0 without a shield. Use it as the bubble's full pool. */
  readonly maxShield: number;
  /** Starting block origin (integers). */
  readonly x: number;
  readonly y: number;
}

/** One unit at playback time t. */
export interface ReplayUnitState {
  readonly info: ReplayUnitInfo;
  /** Block centre in tile-centre coordinates (fractional while stepping). */
  readonly cx: number;
  readonly cy: number;
  /**
   * The step being taken at t, for ground height: block origins of the step's start and end and
   * how far along it is (0..1). When standing still, from = to = the current block and stepT = 0.
   */
  readonly fromX: number;
  readonly fromY: number;
  readonly toX: number;
  readonly toY: number;
  readonly stepT: number;
  /** True while a step is in progress at t. */
  readonly moving: boolean;
  /** Heading in the layout.ts yaw convention, turning smoothly (TURN_TICKS) after each facing change. */
  readonly headingYaw: number;
  readonly facing: Facing;
  readonly hp: number;
  /** Shield pool left on this unit (Shelly); 0 for units without a shield or once it is spent. */
  readonly shield: number;
  readonly alive: boolean;
  /** Tick of the 'die' event, or -1 while alive. */
  readonly diedAt: number;
  /** Tick of the latest 'damage' event on this unit with tick <= t, or -1. */
  readonly lastHitAt: number;
  /** Tick of the latest 'fire' (or heal given) by this unit with tick <= t, or -1. */
  readonly lastFireAt: number;
  /** Current target id (from 'target' events), 0 if none. */
  readonly targetId: number;
  /**
   * Statuses applied during the battle and active at t (from 'effect' events: 'slowed', 'stunned',
   * 'spree', ...), ascending effectId, with their stacks. An effect is active from the end of
   * the tick of its last 'applied' event until the end of the tick of its 'removed' event.
   * Empty for most units: do not allocate a new array per call when there are none.
   */
  readonly statuses: readonly ReplayStatus[];
}

export interface ReplayStatus {
  readonly id: string;
  readonly stacks: number;
  /** Tick of the 'applied' event that started the current run (refreshes do not move it). */
  readonly since: number;
}

/** One projectile, from its 'fire' event (and the matching 'land'). */
export interface ReplayShot {
  readonly projectileId: number;
  readonly ownerId: number;
  readonly side: Side;
  readonly weapon: WeaponKind;
  /** Tile-centre coordinates. */
  readonly fromX: number;
  readonly fromY: number;
  readonly toX: number;
  readonly toY: number;
  readonly fireTick: number;
  readonly landTick: number;
  /** Splash radius in tiles (0 for direct shots). */
  readonly splashRadius: number;
  readonly targetId: number;
  /** 0 for a shot fired by a weapon, 1+ for one an upgrade created (cluster part, follow-up, re-explosion). */
  readonly gen: number;
  /**
   * Re-aims from 'aim' events (Homing), ascending tick; empty for almost every shot. From the
   * end of tick aims[i].tick the landing point is (toX, toY) of that entry; before the first
   * entry it is the shot's own toX, toY. Use shotAimAt().
   */
  readonly aims: readonly ShotAim[];
}

export interface ShotAim {
  readonly tick: number;
  /** Tile-centre coordinates. */
  readonly toX: number;
  readonly toY: number;
}

/**
 * Landing point of `shot` at playback time t (ticks, fractional), written to `out`. With no
 * aims it is (shot.toX, shot.toY). Otherwise the point moves in a straight line between
 * consecutive aim points: it is at the shot's own point until aims[0].tick - 1, reaches aims[i]
 * at aims[i].tick, and stays at the last one afterwards (so a marker slides instead of jumping).
 */
export function shotAimAt(shot: ReplayShot, t: number, out: { x: number; y: number }): void {
  let px = shot.toX;
  let py = shot.toY;
  for (let i = 0; i < shot.aims.length; i++) {
    const a = shot.aims[i]!;
    if (t >= a.tick) {
      px = a.toX;
      py = a.toY;
      continue;
    }
    const start = a.tick - 1;
    if (t > start) {
      const k = t - start;
      px += (a.toX - px) * k;
      py += (a.toY - py) * k;
    }
    break;
  }
  out.x = px;
  out.y = py;
}

export interface ReplayTimeline {
  /** Tick of the 'end' event (the last tick of the battle). */
  readonly endTick: number;
  readonly winner: Winner;
  readonly endReason: EndReason;
  /** Every unit, ascending id. */
  readonly units: readonly ReplayUnitInfo[];
  /** Every shot, ascending fireTick then projectileId. */
  readonly shots: readonly ReplayShot[];
  /** The source events, unchanged (sorted by tick, as simulate() emits them). */
  readonly events: readonly SimEvent[];
  /** Every unit at time t (clamped to 0..endTick), ascending id. Dead units are included (alive = false). */
  unitsAt(t: number): ReplayUnitState[];
  /** Shots with fireTick <= t < max(landTick, fireTick + MIN_SHOT_TICKS). */
  shotsAt(t: number): ReplayShot[];
  /** Events with fromTick < tick <= toTick, in source order. Fast (binary search). */
  eventsIn(fromTick: number, toTick: number): readonly SimEvent[];
}

/** Ticks a facing change takes to turn on screen. */
export const TURN_TICKS = 3;
/** A shot that lands in the tick it is fired (or one tick later) is still drawn for this many ticks. */
export const MIN_SHOT_TICKS = 2;
