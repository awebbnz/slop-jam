// Web Audio engine: everything synthesised, silent until the first user gesture, mute saved in localStorage.
import { createMusic, type Music } from './music';
import type { AudioEngine, MusicMood, SoundId } from './types';

const SFX_GAIN = 0.3;
const MUSIC_GAIN = 0.1;
const MAX_VOICES = 24;

/** Pure: parse a stored mute value ('1'/'0', 'true'/'false', JSON boolean or {muted}). Invalid -> false. */
export function parseMuted(raw: string | null | undefined): boolean {
  if (raw === null || raw === undefined) return false;
  const s = raw.trim();
  if (s === '1' || s === 'true') return true;
  if (s === '0' || s === 'false' || s === '') return false;
  try {
    const v: unknown = JSON.parse(s);
    if (typeof v === 'boolean') return v;
    if (typeof v === 'number') return v !== 0;
    if (v && typeof v === 'object' && 'muted' in v) return (v as { muted: unknown }).muted === true;
  } catch {
    /* fall through */
  }
  return false;
}

function getStorage(): Storage | null {
  try {
    return (globalThis as { localStorage?: Storage }).localStorage ?? null;
  } catch {
    return null;
  }
}

type Ctor = new () => AudioContext;
function audioContextCtor(): Ctor | null {
  const g = globalThis as { AudioContext?: Ctor; webkitAudioContext?: Ctor };
  return g.AudioContext ?? g.webkitAudioContext ?? null;
}

// ---------- voices and synthesis helpers ----------

interface Voice {
  ctx: AudioContext;
  out: GainNode;
  noise: AudioBuffer;
  sources: (OscillatorNode | AudioBufferSourceNode)[];
  nodes: AudioNode[];
  endAt: number;
  vol: number;
}

function track(v: Voice, src: OscillatorNode | AudioBufferSourceNode, end: number, ...extra: AudioNode[]): void {
  v.sources.push(src);
  v.nodes.push(src, ...extra);
  if (end > v.endAt) v.endAt = end;
}

interface ToneOpts {
  type?: OscillatorType;
  attack?: number;
  vibHz?: number;
  vibDepth?: number;
}

function tone(v: Voice, t: number, dur: number, f0: number, f1: number, peak: number, o: ToneOpts = {}): void {
  const { ctx } = v;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = o.type ?? 'sine';
  osc.frequency.setValueAtTime(f0, t);
  if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(f1, t + dur);
  const attack = Math.min(o.attack ?? 0.006, dur * 0.9);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(peak * v.vol, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(g);
  g.connect(v.out);
  osc.start(t);
  osc.stop(t + dur + 0.02);
  track(v, osc, t + dur + 0.02, g);
  if (o.vibHz) {
    const lfo = ctx.createOscillator();
    const lg = ctx.createGain();
    lfo.frequency.value = o.vibHz;
    lg.gain.value = o.vibDepth ?? 20;
    lfo.connect(lg);
    lg.connect(osc.frequency);
    lfo.start(t);
    lfo.stop(t + dur + 0.02);
    track(v, lfo, t + dur + 0.02, lg);
  }
}

function noiseBurst(
  v: Voice, t: number, dur: number, type: BiquadFilterType, f0: number, f1: number, q: number, peak: number,
): void {
  const { ctx } = v;
  const src = ctx.createBufferSource();
  src.buffer = v.noise;
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.Q.value = q;
  f.frequency.setValueAtTime(f0, t);
  if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(f1, t + dur);
  const g = ctx.createGain();
  const attack = Math.min(0.01, dur * 0.4);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(peak * v.vol, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f);
  f.connect(g);
  g.connect(v.out);
  src.start(t);
  src.stop(t + dur + 0.02);
  track(v, src, t + dur + 0.02, f, g);
}

function arp(v: Voice, t: number, freqs: number[], gap: number, dur: number, peak: number, type: OscillatorType = 'triangle'): void {
  freqs.forEach((f, i) => tone(v, t + i * gap, dur, f, f, peak, { type }));
}

type SoundFn = (v: Voice, t: number) => void;
const SOUNDS: Record<SoundId, SoundFn> = {
  click: (v, t) => tone(v, t, 0.04, 1300, 800, 0.3, { type: 'square' }),
  place: (v, t) => {
    tone(v, t, 0.18, 523, 523, 0.5, { type: 'triangle' });
    tone(v, t, 0.1, 1046, 1046, 0.15);
  },
  remove: (v, t) => tone(v, t, 0.16, 523, 523, 0.5, { type: 'triangle', attack: 0.13 }),
  error: (v, t) => tone(v, t, 0.2, 190, 85, 0.7),
  buy: (v, t) => {
    tone(v, t, 0.12, 988, 988, 0.4, { type: 'square' });
    tone(v, t + 0.07, 0.3, 1319, 1319, 0.4, { type: 'square' });
  },
  ready: (v, t) => arp(v, t, [523, 784], 0.09, 0.22, 0.5),
  handover: (v, t) => {
    noiseBurst(v, t, 0.4, 'bandpass', 300, 1600, 1.5, 0.35);
    tone(v, t + 0.12, 0.35, 660, 660, 0.3);
  },
  mg: (v, t) => {
    for (let i = 0; i < 3; i++) {
      tone(v, t + i * 0.05, 0.04, 1500, 900, 0.22, { type: 'square' });
      noiseBurst(v, t + i * 0.05, 0.03, 'highpass', 4000, 4000, 1, 0.12);
    }
  },
  melee: (v, t) => {
    tone(v, t, 0.07, 900, 520, 0.4, { type: 'square' });
    tone(v, t, 0.12, 1480, 1320, 0.18, { type: 'triangle' });
    noiseBurst(v, t, 0.04, 'bandpass', 2500, 2500, 1.5, 0.2);
  },
  missile: (v, t) => noiseBurst(v, t, 0.5, 'bandpass', 400, 2600, 2, 1.2),
  bomb: (v, t) => tone(v, t, 0.4, 1200, 280, 0.5, { vibHz: 14, vibDepth: 25 }),
  artillery: (v, t) => {
    tone(v, t, 0.35, 150, 42, 0.9);
    noiseBurst(v, t, 0.1, 'lowpass', 700, 300, 0.7, 0.35);
  },
  land: (v, t) => {
    noiseBurst(v, t, 0.2, 'lowpass', 1800, 300, 0.7, 0.5);
    tone(v, t, 0.18, 170, 60, 0.6);
  },
  hit: (v, t) => {
    tone(v, t, 0.16, 340, 105, 0.7);
    tone(v, t, 0.06, 700, 300, 0.25, { type: 'triangle' });
  },
  shield: (v, t) => {
    tone(v, t, 0.35, 1760, 1800, 0.28);
    tone(v, t + 0.02, 0.3, 2349, 2349, 0.18);
  },
  heal: (v, t) => arp(v, t, [523, 659, 784], 0.08, 0.25, 0.3, 'sine'),
  die: (v, t) => {
    noiseBurst(v, t, 0.15, 'lowpass', 2000, 400, 0.7, 0.5);
    tone(v, t + 0.04, 0.5, 950, 140, 0.45, { vibHz: 10, vibDepth: 30 });
  },
  proc: (v, t) => arp(v, t, [1047, 1319, 1568, 2093], 0.05, 0.14, 0.28),
  step: (v, t) => tone(v, t, 0.13, 210, 300, 0.4, { vibHz: 18, vibDepth: 35 }),
  win: (v, t) => {
    arp(v, t, [523, 659, 784, 1047], 0.12, 0.2, 0.4);
    tone(v, t + 0.5, 0.7, 1319, 1319, 0.4, { type: 'triangle' });
    tone(v, t + 0.5, 0.7, 1047, 1047, 0.25, { type: 'square' });
  },
  draw: (v, t) => arp(v, t, [523, 392], 0.2, 0.3, 0.4, 'sine'),
  levelUp: (v, t) => {
    arp(v, t, [392, 523, 659, 784], 0.08, 0.18, 0.4, 'square');
    tone(v, t + 0.34, 0.6, 1047, 1047, 0.45, { type: 'triangle' });
  },
};

function makeNoise(ctx: AudioContext): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * 1);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  let s = 12345; // tiny LCG: no Math.random needed, same noise every time
  for (let i = 0; i < len; i++) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    data[i] = (s / 0x80000000) - 1;
  }
  return buf;
}

// ---------- engine ----------

export function createAudioEngine(opts: { storageKey: string; gestureTarget: EventTarget }): AudioEngine {
  const { storageKey, gestureTarget } = opts;
  const listeners = new Set<() => void>();
  const emit = (): void => {
    for (const cb of [...listeners]) cb();
  };

  let muted = false;
  try {
    muted = parseMuted(getStorage()?.getItem(storageKey));
  } catch {
    muted = false;
  }
  let unlocked = false;
  let disposed = false;
  let mood: MusicMood = 'off';

  let ctx: AudioContext | null = null;
  let master: GainNode | null = null;
  let sfxBus: GainNode | null = null;
  let noise: AudioBuffer | null = null;
  let music: Music | null = null;
  let active = 0;

  const saveMuted = (): void => {
    try {
      getStorage()?.setItem(storageKey, muted ? '1' : '0');
    } catch {
      /* storage unavailable: ignore */
    }
  };

  const applyMute = (): void => {
    if (!ctx || !master) return;
    master.gain.setTargetAtTime(muted ? 0 : 1, ctx.currentTime, 0.02);
    music?.setPaused(muted);
  };

  const unlock = (): void => {
    if (disposed || unlocked) return;
    const C = audioContextCtor();
    if (!C) return; // no Web Audio: stay a silent no-op
    try {
      ctx = new C();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : 1;
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -20;
      comp.knee.value = 10;
      comp.ratio.value = 20;
      comp.attack.value = 0.003;
      comp.release.value = 0.15;
      master.connect(comp);
      comp.connect(ctx.destination);
      sfxBus = ctx.createGain();
      sfxBus.gain.value = SFX_GAIN;
      sfxBus.connect(master);
      const musicBus = ctx.createGain();
      musicBus.gain.value = MUSIC_GAIN;
      musicBus.connect(master);
      noise = makeNoise(ctx);
      music = createMusic(ctx, musicBus, noise);
      void ctx.resume?.()?.catch?.(() => undefined);
    } catch {
      ctx = null;
      return;
    }
    unlocked = true;
    gestureTarget.removeEventListener('pointerdown', unlock, true);
    gestureTarget.removeEventListener('keydown', unlock, true);
    music.setPaused(muted);
    music.setMood(mood);
    emit();
  };

  gestureTarget.addEventListener('pointerdown', unlock, true);
  gestureTarget.addEventListener('keydown', unlock, true);

  const play = (id: SoundId, volume = 1, pan = 0): void => {
    if (disposed || !unlocked || muted || !ctx || !sfxBus || !noise) return;
    if (active >= MAX_VOICES) return;
    const fn = SOUNDS[id];
    if (!fn) return;
    const c = ctx;
    const out = c.createGain();
    let panner: StereoPannerNode | null = null;
    if (pan !== 0 && typeof c.createStereoPanner === 'function') {
      panner = c.createStereoPanner();
      panner.pan.value = Math.max(-1, Math.min(1, pan));
      out.connect(panner);
      panner.connect(sfxBus);
    } else {
      out.connect(sfxBus);
    }
    const v: Voice = {
      ctx: c, out, noise, sources: [], nodes: [], endAt: 0,
      vol: Math.max(0, Math.min(1, volume)),
    };
    try {
      fn(v, c.currentTime + 0.005);
    } catch {
      /* never let a sound break the game */
    }
    active++;
    let remaining = v.sources.length;
    const cleanup = (): void => {
      out.disconnect();
      panner?.disconnect();
      for (const n of v.nodes) n.disconnect();
    };
    if (remaining === 0) {
      active--;
      cleanup();
      return;
    }
    // Free the voice when every source has ended.
    for (const s of v.sources) {
      s.onended = () => {
        if (--remaining === 0) {
          active--;
          cleanup();
        }
      };
    }
  };

  const setMuted = (m: boolean): void => {
    if (m === muted) return;
    muted = m;
    saveMuted();
    applyMute();
    emit();
  };

  return {
    get unlocked() {
      return unlocked;
    },
    get muted() {
      return muted;
    },
    setMuted,
    toggleMuted() {
      setMuted(!muted);
    },
    play,
    playCues(cues) {
      for (const c of cues) play(c.id, c.volume, c.pan);
    },
    setMusic(m) {
      mood = m;
      music?.setMood(m);
    },
    onChange(cb) {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      gestureTarget.removeEventListener('pointerdown', unlock, true);
      gestureTarget.removeEventListener('keydown', unlock, true);
      music?.dispose();
      music = null;
      listeners.clear();
      const c = ctx;
      ctx = null;
      try {
        void c?.close?.()?.catch?.(() => undefined);
      } catch {
        /* ignore */
      }
    },
  };
}
