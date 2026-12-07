// Audio interfaces (S8). Render/DOM side: floats are fine. Everything is synthesised with the Web
// Audio API (no audio files). Sound is silent until the first user gesture (browser autoplay rules)
// and can be muted; the mute choice is saved in localStorage.
import type { SimEvent } from '../sim/types';

/** One-shot sound effects. */
export type SoundId =
  // UI
  | 'click' // any button or card
  | 'place' // unit placed / moved
  | 'remove' // unit removed or undo
  | 'error' // refused action (soft "bonk")
  | 'buy' // upgrade bought
  | 'ready' // Ready pressed
  | 'handover' // hand-over cover / battle-ready screen
  // Battle (from replay events)
  | 'mg' // machine-gun burst
  | 'missile' // missile launch
  | 'bomb' // bomb lob
  | 'artillery' // big cannon thump
  | 'melee' // wrench bonk / clank
  | 'land' // shell / bomb / missile landing (cartoon pop)
  | 'hit' // unit damaged (rubbery bonk)
  | 'shield' // shield absorbed a hit
  | 'heal' // heal pulse
  | 'die' // unit destroyed (pop + falling whistle)
  | 'proc' // ability triggered (Earthquake, Reactive Armour, ...)
  | 'step' // rubbery "boing" footstep (sparse)
  // Results
  | 'win' // round / match win jingle
  | 'draw'
  | 'levelUp'; // level-up fanfare

/** Background music: calm loop in setup and menus, driving loop in battle. */
export type MusicMood = 'off' | 'calm' | 'battle';

export interface SoundCue {
  readonly id: SoundId;
  /** 0..1 */
  readonly volume: number;
  /** -1 (left) .. 1 (right); 0 when unknown. */
  readonly pan: number;
}

export interface AudioEngine {
  /** True once a user gesture has resumed the AudioContext (before that, play() is a no-op). */
  readonly unlocked: boolean;
  readonly muted: boolean;
  setMuted(muted: boolean): void;
  toggleMuted(): void;
  play(id: SoundId, volume?: number, pan?: number): void;
  playCues(cues: readonly SoundCue[]): void;
  /** Crossfades to the mood's loop; 'off' fades music out. Remembered while locked or muted. */
  setMusic(mood: MusicMood): void;
  /** Called when unlocked or muted changes. Returns an unsubscribe function. */
  onChange(cb: () => void): () => void;
  dispose(): void;
}

/**
 * Pure: the sound cues for the replay events with fromTick < tick <= toTick (forward playback only;
 * the caller skips seeks and restarts). Never returns more than a few cues of one id per call
 * (busy ticks are thinned), so 24 units firing together do not clip.
 */
export type ReplayCueFn = (events: readonly SimEvent[], fromTick: number, toTick: number) => SoundCue[];
