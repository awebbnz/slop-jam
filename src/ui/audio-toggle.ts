// Mute button (top-left) with a speaker icon, a short status label and the M hotkey.
import type { AudioEngine } from '../audio/types';

const NAVY = '#1d2342';
const CREAM = '#fff6dc';

/** Pure: the text next to the button, or '' for none. */
export function audioLabelText(unlocked: boolean, muted: boolean): string {
  if (!unlocked) return 'Click to enable sound';
  return muted ? 'Muted (M)' : '';
}

/** Pure: aria-label / title of the button. */
export function audioAriaLabel(unlocked: boolean, muted: boolean): string {
  if (!unlocked) return 'Enable sound';
  return muted ? 'Unmute sound (M)' : 'Mute sound (M)';
}

/** Pure: should this key press toggle mute? */
export function isMuteKey(e: {
  key: string; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean; target?: unknown;
}): boolean {
  if (e.key !== 'm' && e.key !== 'M') return false;
  if (e.ctrlKey || e.metaKey || e.altKey) return false;
  const t = e.target as { tagName?: string; isContentEditable?: boolean } | null | undefined;
  if (t) {
    const tag = (t.tagName ?? '').toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t.isContentEditable === true) return false;
  }
  return true;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

function iconSvg(muted: boolean): string {
  const body = `<path d="M4 9 H8 L13 5 V19 L8 15 H4 Z" fill="${NAVY}" stroke="${NAVY}" stroke-width="1.5" stroke-linejoin="round"/>`;
  const extra = muted
    ? `<path d="M16 9 L22 15 M22 9 L16 15" fill="none" stroke="#e0483c" stroke-width="2.4" stroke-linecap="round"/>`
    : `<path d="M16 9.5 Q18 12 16 14.5 M18.5 7 Q22.5 12 18.5 17" fill="none" stroke="${NAVY}" stroke-width="2" stroke-linecap="round"/>`;
  return `<svg xmlns="${SVG_NS}" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false">${body}${extra}</svg>`;
}

export function createAudioToggle(
  root: HTMLElement,
  engine: AudioEngine,
): { setVisible(v: boolean): void; dispose(): void } {
  const wrap = document.createElement('div');
  wrap.style.cssText =
    'position:fixed;left:12px;top:12px;z-index:1000;display:flex;align-items:center;gap:8px;pointer-events:none;' +
    "font:700 14px/1 'Trebuchet MS',system-ui,sans-serif;";
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.style.cssText =
    `pointer-events:auto;width:44px;height:44px;border-radius:50%;padding:0;cursor:pointer;display:flex;` +
    `align-items:center;justify-content:center;background:${CREAM};border:3px solid ${NAVY};` +
    `border-bottom-width:5px;color:${NAVY};`;
  const label = document.createElement('span');
  label.style.cssText =
    `background:${CREAM};color:${NAVY};border:2px solid ${NAVY};border-radius:12px;padding:5px 9px;` +
    'white-space:nowrap;';
  wrap.append(btn, label);
  root.appendChild(wrap);

  let lastIcon: boolean | null = null;
  const refresh = (): void => {
    const { unlocked, muted } = engine;
    if (lastIcon !== muted) {
      btn.innerHTML = iconSvg(muted);
      lastIcon = muted;
    }
    const aria = audioAriaLabel(unlocked, muted);
    btn.setAttribute('aria-label', aria);
    btn.title = aria;
    btn.setAttribute('aria-pressed', muted ? 'true' : 'false');
    const text = audioLabelText(unlocked, muted);
    label.textContent = text;
    label.style.display = text ? '' : 'none';
  };
  refresh();
  const off = engine.onChange(refresh);

  // A press that unlocks the engine (via the gesture listener) must not also mute it.
  let pressedWhileLocked = false;
  const onPress = (e: Event): void => {
    if (e.type === 'keydown') {
      const k = (e as KeyboardEvent).key;
      if (k !== 'Enter' && k !== ' ') return;
    }
    pressedWhileLocked = !engine.unlocked;
  };
  const onClick = (): void => {
    if (pressedWhileLocked || !engine.unlocked) {
      pressedWhileLocked = false;
      engine.setMuted(false);
      refresh();
      return;
    }
    engine.toggleMuted();
  };
  btn.addEventListener('pointerdown', onPress);
  btn.addEventListener('keydown', onPress);
  btn.addEventListener('click', onClick);

  // The engine's gesture listener unlocks on the same key press that reaches onKey (whichever
  // listener runs first), so an M press right after the unlock is the press that enabled sound:
  // it must not also mute.
  let unlockedAt = -Infinity;
  let wasUnlocked = engine.unlocked;
  const offUnlock = engine.onChange(() => {
    if (engine.unlocked && !wasUnlocked) unlockedAt = performance.now();
    wasUnlocked = engine.unlocked;
  });
  const onKey = (e: KeyboardEvent): void => {
    if (e.repeat || !isMuteKey(e)) return;
    if (!engine.unlocked || performance.now() - unlockedAt < 100) {
      engine.setMuted(false);
      refresh();
      return;
    }
    engine.toggleMuted();
  };
  window.addEventListener('keydown', onKey);

  return {
    setVisible(v) {
      wrap.style.display = v ? 'flex' : 'none';
    },
    dispose() {
      off();
      btn.removeEventListener('pointerdown', onPress);
      btn.removeEventListener('keydown', onPress);
      btn.removeEventListener('click', onClick);
      window.removeEventListener('keydown', onKey);
      offUnlock();
      wrap.remove();
    },
  };
}
