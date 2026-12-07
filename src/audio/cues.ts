// Pure mapping from sim events to sound cues (no DOM, no Web Audio). Render side: floats are fine.
import type { WeaponKind } from '../sim/types';
import type { ReplayCueFn, SoundCue, SoundId } from './types';

const MAX_PER_ID = 2;
const MAX_PER_ID_OVERRIDE: Partial<Record<SoundId, number>> = { hit: 3 };
/** Volume added to each kept cue for every cue of the same id that was dropped. */
const MERGE_BOOST = 0.04;

/** Fixed output order: by id in this order, then loudest first. */
const ID_ORDER: readonly SoundId[] = [
  'mg', 'melee', 'missile', 'bomb', 'artillery', 'land', 'hit', 'shield', 'heal', 'proc', 'die', 'step',
];

const FIRE_VOLUME: Record<WeaponKind, number> = { mg: 0.45, missile: 0.65, bomb: 0.65, artillery: 0.85, melee: 0.45 };
const LAND_VOLUME: Record<WeaponKind, number> = { mg: 0, missile: 0.55, bomb: 0.75, artillery: 0.9, melee: 0 };

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export const replayCues: ReplayCueFn = (events, fromTick, toTick) => {
  const byId = new Map<SoundId, number[]>();
  const add = (id: SoundId, volume: number): void => {
    const list = byId.get(id);
    if (list) list.push(volume);
    else byId.set(id, [volume]);
  };
  let stepSeen = false;

  for (const e of events) {
    if (!(e.tick > fromTick && e.tick <= toTick)) continue;
    switch (e.type) {
      case 'fire':
        add(e.weapon, FIRE_VOLUME[e.weapon] * (e.gen > 0 ? 0.5 : 1));
        break;
      case 'land':
        if (e.weapon !== 'mg' && e.weapon !== 'melee') add('land', LAND_VOLUME[e.weapon]);
        break;
      case 'damage':
        add('hit', e.weapon === 'effect' ? 0.3 : e.splash ? 0.45 : 0.7);
        break;
      case 'shield':
        add('shield', 0.6);
        break;
      case 'heal':
        add('heal', 0.5);
        break;
      case 'die':
        add('die', 0.9);
        break;
      case 'proc':
        add('proc', 0.7);
        break;
      case 'move':
        if (!stepSeen) {
          stepSeen = true;
          add('step', 0.15);
        }
        break;
      default:
        break;
    }
  }

  const out: SoundCue[] = [];
  for (const id of ID_ORDER) {
    const list = byId.get(id);
    if (!list) continue;
    const cap = MAX_PER_ID_OVERRIDE[id] ?? MAX_PER_ID;
    list.sort((a, b) => b - a);
    const dropped = Math.max(0, list.length - cap);
    const boost = dropped * MERGE_BOOST;
    for (let i = 0; i < Math.min(cap, list.length); i++) {
      out.push({ id, volume: clamp01(list[i]! + boost), pan: 0 });
    }
  }
  return out;
};
