// Procedural background music: two loops driven by a lookahead scheduler on AudioContext time.
import type { MusicMood } from './types';

const LOOKAHEAD = 0.15; // seconds scheduled ahead
const TICK_MS = 25;
const FADE_TC = 0.15; // setTargetAtTime constant: ~0.6 s to settle

export interface Music {
  setMood(mood: MusicMood): void;
  /** Paused (muted) stops the scheduler; resuming restarts the loop from its start. */
  setPaused(paused: boolean): void;
  dispose(): void;
}

const mtof = (m: number): number => 440 * Math.pow(2, (m - 69) / 12);

interface MoodDef {
  stepDur: number;
  steps: number; // total steps in the loop
  play(ctx: AudioContext, out: AudioNode, step: number, t: number, noise: AudioBuffer): void;
}

function note(
  ctx: AudioContext, out: AudioNode, type: OscillatorType, freq: number,
  t: number, dur: number, peak: number, lowpass = 0, freqEnd = 0,
): void {
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (freqEnd) osc.frequency.exponentialRampToValueAtTime(freqEnd, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(peak, t + 0.005);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  let tail: AudioNode = g;
  let filter: BiquadFilterNode | null = null;
  osc.connect(g);
  if (lowpass) {
    filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = lowpass;
    g.connect(filter);
    tail = filter;
  }
  tail.connect(out);
  osc.start(t);
  osc.stop(t + dur + 0.02);
  osc.onended = () => {
    osc.disconnect();
    g.disconnect();
    filter?.disconnect();
  };
}

function hat(ctx: AudioContext, out: AudioNode, noise: AudioBuffer, t: number, peak: number): void {
  const src = ctx.createBufferSource();
  src.buffer = noise;
  const f = ctx.createBiquadFilter();
  f.type = 'highpass';
  f.frequency.value = 7000;
  const g = ctx.createGain();
  g.gain.setValueAtTime(peak, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.04);
  src.connect(f);
  f.connect(g);
  g.connect(out);
  src.start(t);
  src.stop(t + 0.05);
  src.onended = () => {
    src.disconnect();
    f.disconnect();
    g.disconnect();
  };
}

// Calm: 96 bpm, eighth-note grid, C Am F G (4 bars of 8 steps).
const CALM_CHORDS = [
  { root: 48, tones: [60, 64, 67, 72] },
  { root: 45, tones: [57, 60, 64, 69] },
  { root: 41, tones: [57, 60, 65, 69] },
  { root: 43, tones: [55, 59, 62, 67] },
];
const CALM_STRUM = new Set([0, 2, 3, 5, 6]);
const calm: MoodDef = {
  stepDur: 60 / 96 / 2,
  steps: 32,
  play(ctx, out, step, t) {
    const chord = CALM_CHORDS[Math.floor(step / 8) % 4]!;
    const s = step % 8;
    if (CALM_STRUM.has(s)) {
      const down = s !== 3 && s !== 6;
      chord.tones.forEach((m, i) => {
        const k = down ? i : chord.tones.length - 1 - i;
        note(ctx, out, 'triangle', mtof(m), t + k * 0.012, 0.4, s === 0 ? 0.2 : 0.14, 3200);
      });
    }
    if (s === 0) note(ctx, out, 'sine', mtof(chord.root), t, 0.55, 0.3);
    if (s === 4) note(ctx, out, 'sine', mtof(chord.root + 7), t, 0.4, 0.22);
  },
};

// Battle: 132 bpm, sixteenth-note grid, Am F C G (4 bars of 16 steps).
const BATTLE_CHORDS = [
  { root: 33, tones: [57, 60, 64, 60] },
  { root: 29, tones: [53, 57, 60, 57] },
  { root: 36, tones: [60, 64, 67, 64] },
  { root: 31, tones: [55, 59, 62, 59] },
];
const battle: MoodDef = {
  stepDur: 60 / 132 / 4,
  steps: 64,
  play(ctx, out, step, t, noise) {
    const chord = BATTLE_CHORDS[Math.floor(step / 16) % 4]!;
    const s = step % 16;
    if (s % 2 === 0) {
      const m = chord.root + (s % 4 === 2 ? 12 : 0);
      note(ctx, out, 'square', mtof(m), t, 0.11, 0.17, 700);
    }
    note(ctx, out, 'square', mtof(chord.tones[s % 4]! + (s >= 8 ? 12 : 0)), t, 0.09, 0.09, 3000);
    if (s % 4 === 0) note(ctx, out, 'sine', 120, t, 0.14, 0.4, 0, 45);
    if (s % 2 === 1) hat(ctx, out, noise, t, s % 4 === 3 ? 0.25 : 0.14);
  },
};

const DEFS: Record<'calm' | 'battle', MoodDef> = { calm, battle };

export function createMusic(ctx: AudioContext, dest: AudioNode, noise: AudioBuffer): Music {
  const gains = {
    calm: ctx.createGain(),
    battle: ctx.createGain(),
  };
  gains.calm.gain.value = 0;
  gains.battle.gain.value = 0;
  gains.calm.connect(dest);
  gains.battle.connect(dest);

  let mood: MusicMood = 'off';
  let paused = false;
  let timer: ReturnType<typeof setInterval> | null = null;
  let step = 0;
  let nextTime = 0;
  let offAt = 0;
  let disposed = false;

  const stopTimer = (): void => {
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
  };

  const tick = (): void => {
    if (disposed) return;
    const now = ctx.currentTime;
    if (mood === 'off') {
      if (now > offAt) stopTimer();
      return;
    }
    const def = DEFS[mood];
    if (nextTime < now) nextTime = now + 0.05; // timers were throttled: resync without bursts
    while (nextTime < now + LOOKAHEAD) {
      def.play(ctx, gains[mood], step, nextTime, noise);
      step = (step + 1) % def.steps;
      nextTime += def.stepDur;
    }
  };

  const startTimer = (): void => {
    if (timer === null && !disposed) timer = setInterval(tick, TICK_MS);
  };

  const applyGains = (): void => {
    const now = ctx.currentTime;
    gains.calm.gain.setTargetAtTime(mood === 'calm' ? 1 : 0, now, FADE_TC);
    gains.battle.gain.setTargetAtTime(mood === 'battle' ? 1 : 0, now, FADE_TC);
  };

  return {
    setMood(next) {
      if (disposed || next === mood) return;
      mood = next;
      applyGains();
      if (mood === 'off') {
        offAt = ctx.currentTime + 1;
        return;
      }
      step = 0;
      nextTime = ctx.currentTime + 0.06;
      if (!paused) {
        tick();
        startTimer();
      }
    },
    setPaused(p) {
      if (disposed || p === paused) return;
      paused = p;
      if (paused) {
        stopTimer();
      } else if (mood !== 'off') {
        step = 0;
        nextTime = ctx.currentTime + 0.06;
        tick();
        startTimer();
      }
    },
    dispose() {
      disposed = true;
      stopTimer();
      gains.calm.disconnect();
      gains.battle.disconnect();
    },
  };
}
