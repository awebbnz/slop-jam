// Battle replay HUD: DOM overlay (no Three.js). Bottom bar with controls and scrub bar, top scoreboard, result banner.
export interface ReplayHudState {
  /** Playback time in ticks (float) and the battle's last tick. 20 ticks per second. */
  readonly t: number;
  readonly endTick: number;
  readonly playing: boolean;
  readonly speed: 1 | 2 | 4;
  /** Living units and total hp per side at t. */
  readonly aliveA: number;
  readonly aliveB: number;
  readonly hpA: number;
  readonly hpB: number;
  /** Tick of the Defensive-release event (S8b), or -1 if the battle had none. A short note shows once t reaches it. */
  readonly releaseTick?: number;
  /** Banner text once the replay reached the end (e.g. "Orange wins!"), else null. */
  readonly result: string | null;
}
export interface ReplayHudCallbacks {
  onTogglePlay(): void;
  onToggleSpeed(): void;
  onRestart(): void;
  onSkip(): void;
  /** Seek to a tick (scrub bar click or drag). */
  onSeek(tick: number): void;
}
export interface ReplayHud {
  /** Called every animation frame: must be cheap (update only text/styles that changed; no DOM rebuilds). */
  setState(state: ReplayHudState): void;
  /** Hidden HUD ignores keys. */
  setVisible(visible: boolean): void;
  dispose(): void;
}

const TICKS_PER_SECOND = 20;
const NAVY = '#1d2342';
const ORANGE = '#ff8a3d';
const TEAL = '#2fc4c4';
const CREAM = '#fff6dc';
const YELLOW = '#ffd23f';

/** Pure: ticks to "m:ss" (floor seconds), 20 ticks per second. */
export function formatTicks(ticks: number): string {
  const total = Number.isFinite(ticks) ? Math.max(0, Math.floor(ticks / TICKS_PER_SECOND)) : 0;
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

const CSS = `
.rhud{position:absolute;inset:0;pointer-events:none;z-index:20;color:${NAVY};
font:700 12px/1.2 ui-rounded,"Arial Rounded MT Bold","Nunito","Trebuchet MS",system-ui,sans-serif;user-select:none}
.rhud.hidden{display:none}
.rhud .panel{position:absolute;box-sizing:border-box;background:${CREAM};border:4px solid ${NAVY};border-radius:16px;box-shadow:0 4px 0 ${NAVY};pointer-events:auto}
.rhud .score{top:10px;left:50%;transform:translateX(-50%);width:min(440px,calc(100% - 20px));padding:6px 10px;display:flex;align-items:center;gap:10px}
.rhud .side{flex:1 1 0;min-width:0}
.rhud .side .head{display:flex;align-items:center;gap:6px;font-size:13px;margin-bottom:3px}
.rhud .side.b .head{flex-direction:row-reverse}
.rhud .count{margin-left:auto;font-size:16px}
.rhud .side.b .count{margin-left:0;margin-right:auto}
.rhud .shape{flex:0 0 auto;width:14px;height:14px;box-sizing:border-box;border:3px solid ${NAVY}}
.rhud .shape.circle{border-radius:50%;background:${ORANGE}}
.rhud .shape.diamond{background:${TEAL};transform:rotate(45deg) scale(.85)}
.rhud .hpbar{height:12px;box-sizing:border-box;border:3px solid ${NAVY};border-radius:8px;background:#e8e2cc;overflow:hidden}
.rhud .hpfill{height:100%;width:100%}
.rhud .side.a .hpfill{background:${ORANGE};background-image:repeating-linear-gradient(135deg,rgba(255,255,255,.28) 0 4px,transparent 4px 8px);transform-origin:left}
.rhud .side.b .hpfill{background:${TEAL};background-image:repeating-linear-gradient(45deg,rgba(255,255,255,.28) 0 4px,transparent 4px 8px);transform-origin:right;margin-left:auto}
.rhud .vs{flex:0 0 auto;font-size:13px}
.rhud .bar{bottom:12px;left:50%;transform:translateX(-50%);width:min(640px,calc(100% - 20px));padding:8px 10px 6px}
.rhud .controls{display:flex;gap:8px;align-items:flex-start}
.rhud .btn{flex:1 1 0;min-width:0;display:flex;flex-direction:column;align-items:center;gap:2px}
.rhud button{width:100%;height:32px;border:3px solid ${NAVY};border-bottom-width:5px;border-radius:10px;background:${YELLOW};color:${NAVY};font:inherit;font-size:14px;cursor:pointer;padding:0 4px}
.rhud button:hover{filter:brightness(1.08)}
.rhud button:active{transform:translateY(2px);border-bottom-width:3px}
.rhud .key{font-size:10px;font-weight:600;opacity:.7}
.rhud .scrub{display:flex;align-items:center;gap:10px;margin-top:6px}
.rhud .track{position:relative;flex:1 1 auto;height:18px;box-sizing:border-box;border:3px solid ${NAVY};border-radius:9px;background:#e8e2cc;cursor:pointer;touch-action:none}
.rhud .fill{position:absolute;left:0;top:0;bottom:0;width:0;background:${YELLOW};border-radius:6px 0 0 6px}
.rhud .time{flex:0 0 auto;min-width:88px;text-align:right;font-size:13px;font-variant-numeric:tabular-nums}
.rhud .note{top:70px;left:50%;transform:translateX(-50%);padding:3px 12px;font-size:12px;pointer-events:none}
.rhud .banner{top:15%;left:50%;transform:translateX(-50%);padding:14px 36px 10px;text-align:center;border-width:5px}
.rhud .banner .big{font-size:38px;line-height:1.1;letter-spacing:.02em}
.rhud .banner .hint{margin-top:6px;font-size:12px;font-weight:600;opacity:.7}
`;

function isTypingTarget(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el || typeof el.tagName !== 'string') return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable === true;
}

export function createReplayHud(root: HTMLElement, callbacks: ReplayHudCallbacks): ReplayHud {
  const style = document.createElement('style');
  style.textContent = CSS;
  const el = document.createElement('div');
  el.className = 'rhud';
  el.innerHTML = `
    <div class="panel score">
      <div class="side a"><div class="head"><span class="shape circle"></span><span>Orange</span><span class="count" data-id="cntA">0</span></div>
        <div class="hpbar"><div class="hpfill" data-id="hpA"></div></div></div>
      <div class="vs">vs</div>
      <div class="side b"><div class="head"><span class="shape diamond"></span><span>Teal</span><span class="count" data-id="cntB">0</span></div>
        <div class="hpbar"><div class="hpfill" data-id="hpB"></div></div></div>
    </div>
    <div class="panel note" data-id="note" style="display:none">Defensive units advance</div>
    <div class="panel banner" data-id="banner" style="display:none"><div class="big" data-id="result"></div><div class="hint">Backspace: restart</div></div>
    <div class="panel bar">
      <div class="controls">
        <div class="btn"><button data-id="restart" title="Restart (Backspace)">↺ Restart</button><span class="key">Backspace</span></div>
        <div class="btn"><button data-id="play" title="Play / Pause (Space)"></button><span class="key">Space</span></div>
        <div class="btn"><button data-id="speed" title="Speed (S)"></button><span class="key">S</span></div>
        <div class="btn"><button data-id="skip" title="Skip to end (Enter)">⏭ Skip</button><span class="key">Enter</span></div>
      </div>
      <div class="scrub"><div class="track" data-id="track"><div class="fill" data-id="fill"></div></div><span class="time" data-id="time"></span></div>
    </div>`;
  root.appendChild(style);
  root.appendChild(el);

  const q = <T extends HTMLElement>(id: string): T => el.querySelector(`[data-id="${id}"]`) as T;
  const cntA = q('cntA');
  const cntB = q('cntB');
  const hpAEl = q('hpA');
  const hpBEl = q('hpB');
  const banner = q('banner');
  const note = q('note');
  const resultEl = q('result');
  const playBtn = q('play');
  const speedBtn = q('speed');
  const track = q('track');
  const fill = q('fill');
  const timeEl = q('time');

  const listeners: Array<[EventTarget, string, EventListener]> = [];
  const on = (t: EventTarget, type: string, fn: EventListener): void => {
    t.addEventListener(type, fn);
    listeners.push([t, type, fn]);
  };

  let visible = true;
  let endTick = 0;
  let dragging = false;

  // Last written values (undefined = never written).
  let lastCntA = -1;
  let lastCntB = -1;
  let lastHpA = '';
  let lastHpB = '';
  let lastTime = '';
  let lastFill = '';
  let lastPlaying: boolean | undefined;
  let lastSpeed: number | undefined;
  let lastNote: boolean | undefined;
  let lastResult: string | null | undefined;
  // HP bars: each side's hp relative to the largest hp that side has had so far.
  let maxA = 0;
  let maxB = 0;

  on(q('restart'), 'click', () => callbacks.onRestart());
  on(playBtn, 'click', () => callbacks.onTogglePlay());
  on(speedBtn, 'click', () => callbacks.onToggleSpeed());
  on(q('skip'), 'click', () => callbacks.onSkip());

  const seekFromPointer = (e: PointerEvent): void => {
    const r = track.getBoundingClientRect();
    if (r.width <= 0) return;
    const f = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    callbacks.onSeek(Math.round(f * endTick));
  };
  on(track, 'pointerdown', ((e: PointerEvent) => {
    dragging = true;
    try {
      track.setPointerCapture(e.pointerId);
    } catch {
      /* synthetic pointers may not be capturable */
    }
    seekFromPointer(e);
  }) as EventListener);
  on(track, 'pointermove', ((e: PointerEvent) => {
    if (dragging) seekFromPointer(e);
  }) as EventListener);
  const endDrag = ((e: PointerEvent) => {
    if (!dragging) return;
    dragging = false;
    try {
      track.releasePointerCapture(e.pointerId);
    } catch {
      /* already released */
    }
  }) as EventListener;
  on(track, 'pointerup', endDrag);
  on(track, 'pointercancel', endDrag);

  // Keep pointer events on the HUD from reaching the camera's canvas handlers.
  on(el, 'pointerdown', ((e: Event) => e.stopPropagation()) as EventListener);
  on(el, 'wheel', ((e: Event) => e.stopPropagation()) as EventListener);

  on(window, 'keydown', ((e: KeyboardEvent) => {
    if (!visible || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (isTypingTarget(e.target)) return;
    switch (e.key) {
      case ' ':
        callbacks.onTogglePlay();
        break;
      case 's':
      case 'S':
        callbacks.onToggleSpeed();
        break;
      case 'Backspace':
        callbacks.onRestart();
        break;
      case 'Enter':
        callbacks.onSkip();
        break;
      default:
        return;
    }
    e.preventDefault();
  }) as EventListener);

  const share = (hp: number, max: number): string => {
    const f = max > 0 ? Math.min(1, Math.max(0, hp / max)) : 0;
    return (Math.round(f * 1000) / 10).toFixed(1);
  };

  return {
    setState(s) {
      endTick = s.endTick;
      if (s.aliveA !== lastCntA) {
        lastCntA = s.aliveA;
        cntA.textContent = String(s.aliveA);
      }
      if (s.aliveB !== lastCntB) {
        lastCntB = s.aliveB;
        cntB.textContent = String(s.aliveB);
      }
      if (s.hpA > maxA) maxA = s.hpA;
      if (s.hpB > maxB) maxB = s.hpB;
      const pa = share(s.hpA, maxA);
      if (pa !== lastHpA) {
        lastHpA = pa;
        hpAEl.style.width = `${pa}%`;
      }
      const pb = share(s.hpB, maxB);
      if (pb !== lastHpB) {
        lastHpB = pb;
        hpBEl.style.width = `${pb}%`;
      }
      const time = `${formatTicks(s.t)} / ${formatTicks(s.endTick)}`;
      if (time !== lastTime) {
        lastTime = time;
        timeEl.textContent = time;
      }
      const f = s.endTick > 0 ? Math.min(1, Math.max(0, s.t / s.endTick)) : 0;
      const fw = `${(Math.round(f * 1000) / 10).toFixed(1)}%`;
      if (fw !== lastFill) {
        lastFill = fw;
        fill.style.width = fw;
      }
      if (s.playing !== lastPlaying) {
        lastPlaying = s.playing;
        playBtn.textContent = s.playing ? '⏸ Pause' : '▶ Play';
      }
      if (s.speed !== lastSpeed) {
        lastSpeed = s.speed;
        speedBtn.textContent = `${s.speed}x`;
      }
      const showNote = s.releaseTick !== undefined && s.releaseTick >= 0 && s.t >= s.releaseTick && s.result === null;
      if (showNote !== lastNote) {
        lastNote = showNote;
        note.style.display = showNote ? '' : 'none';
      }
      if (s.result !== lastResult) {
        lastResult = s.result;
        banner.style.display = s.result === null ? 'none' : '';
        resultEl.textContent = s.result ?? '';
      }
    },
    setVisible(v) {
      visible = v;
      el.classList.toggle('hidden', !v);
    },
    dispose() {
      for (const [t, type, fn] of listeners) t.removeEventListener(type, fn);
      el.remove();
      style.remove();
    },
  };
}
