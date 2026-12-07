// Battle replay player: plays a SimResult's events with the unit layer, the effects layer and
// the HUD. Render side only. Everything drawn is a function of the clock's time t, so restart,
// skip, scrubbing and 2x speed never desynchronise the picture from the battle.
import type * as THREE from 'three';
import type { HeightMap, SimEvent } from '../../sim/types';
import { UNITS } from '../../data/units';
import { createUnitLayer } from '../units';
import type { UnitLayer } from '../units';
import { createReplayHud } from '../../ui/replay-hud';
import type { ReplayHud } from '../../ui/replay-hud';
import { createReplayClock } from './clock';
import type { ReplayClock } from './clock';
import { createEffectsLayer } from './effects';
import type { EffectsLayer } from './effects';
import { unitGroundY } from './pose';
import { buildTimeline } from './timeline';
import type { ReplayTimeline } from './types';

/** Ticks a hit flash lasts. */
const FLASH_TICKS = 3;
/** Ticks a fire recoil lasts. */
const RECOIL_TICKS = 4;
/** A dead unit's sprite stays this many ticks under its death puff. */
const DEATH_HIDE_TICKS = 2;

export interface ReplayPlayer {
  readonly timeline: ReplayTimeline;
  readonly clock: ReplayClock;
  /** Per animation frame: advance the clock by dtSeconds and draw. timeSeconds drives idle bobbing. */
  update(dtSeconds: number, timeSeconds: number, cameraYaw: number): void;
  /** Show or hide the replay HUD (a hidden HUD ignores its keys). */
  setHudVisible(visible: boolean): void;
  dispose(): void;
}

export function createReplayPlayer(
  parent: THREE.Object3D,
  map: HeightMap,
  events: readonly SimEvent[],
  hudRoot: HTMLElement,
): ReplayPlayer {
  const timeline = buildTimeline(events);
  const clock = createReplayClock(timeline.endTick);
  const layer: UnitLayer = createUnitLayer(map);
  const effects: EffectsLayer = createEffectsLayer(map);
  parent.add(layer.object, effects.object);
  for (const u of timeline.units) layer.add({ id: u.id, kind: u.kind, side: u.side, x: u.x, y: u.y, facing: 0 });

  const resultText =
    timeline.winner === 'draw'
      ? 'Draw!'
      : `${timeline.winner === 'A' ? 'Orange' : 'Teal'} wins!${timeline.endReason === 'timeout' ? ' (time up)' : ''}`;

  const hud: ReplayHud = createReplayHud(hudRoot, {
    onTogglePlay: () => clock.togglePlay(),
    onToggleSpeed: () => clock.toggleSpeed(),
    onRestart: () => clock.restart(),
    onSkip: () => clock.skip(),
    onSeek: (tick) => clock.seek(tick),
  });

  function update(dtSeconds: number, timeSeconds: number, cameraYaw: number): void {
    clock.advance(dtSeconds);
    const t = clock.t;
    const units = timeline.unitsAt(t);
    let aliveA = 0;
    let aliveB = 0;
    let hpA = 0;
    let hpB = 0;
    for (const u of units) {
      if (u.alive) {
        if (u.info.side === 'A') {
          aliveA++;
          hpA += u.hp;
        } else {
          aliveB++;
          hpB += u.hp;
        }
      }
      const hitAge = u.lastHitAt < 0 ? Infinity : t - u.lastHitAt;
      const fireAge = u.lastFireAt < 0 ? Infinity : t - u.lastFireAt;
      const maxShield = UNITS[u.info.kind].shield;
      layer.setPose(u.info.id, {
        cx: u.cx,
        cy: u.cy,
        groundY: unitGroundY(map, u),
        headingYaw: u.headingYaw,
        visible: u.alive || t - u.diedAt < DEATH_HIDE_TICKS,
        moving: u.moving,
        flash: hitAge < FLASH_TICKS ? 1 - hitAge / FLASH_TICKS : 0,
        recoil: fireAge < RECOIL_TICKS ? 1 - fireAge / RECOIL_TICKS : 0,
        hpFrac: u.alive ? u.hp / u.info.maxHp : null,
        shieldFrac: u.alive && maxShield > 0 ? u.shield / maxShield : 0,
      });
    }
    layer.update(timeSeconds, cameraYaw);
    effects.update({ t, timeline, units }, cameraYaw);
    hud.setState({
      t: Math.min(t, timeline.endTick),
      endTick: timeline.endTick,
      playing: clock.playing,
      speed: clock.speed,
      aliveA,
      aliveB,
      hpA,
      hpB,
      result: clock.ended ? resultText : null,
    });
  }

  function dispose(): void {
    parent.remove(layer.object, effects.object);
    layer.dispose();
    effects.dispose();
    hud.dispose();
  }

  return { timeline, clock, update, setHudVisible: (v: boolean) => hud.setVisible(v), dispose };
}
