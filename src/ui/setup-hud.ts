// Setup HUD: DOM overlay (no Three.js) shown while one player arranges their squad.
// A dumb view: renders a model and reports clicks/keys through callbacks. No game rules here.
import type { Side, Stance, UnitKind } from '../sim/types';

export interface SetupCard {
  /** 'g:<unitId>' for a garage unit or recruit, 't:<kind>' for a tray card. */
  readonly key: string;
  readonly kind: UnitKind;
  /** Unit name for garage cards; the kind's display name for tray cards. */
  readonly name: string;
  readonly level: number; // 1..3, shown as pips (tray: 1)
  readonly xp: number; // banked XP (tray: 0)
  readonly cost: number; // deployment cost now
  readonly wrecked: boolean; // show a small badge, e.g. an angry face "😠 Wrecked"
  readonly deployed: boolean; // garage unit already on the board (card dimmed with a "On board" tag)
  readonly affordable: boolean; // false: greyed, still clickable (the app explains why)
  readonly discardable: boolean; // show a small "✕" discard button on the card (garage only)
  readonly stats: {
    readonly hp: number;
    readonly damage: number;
    readonly range: number;
    readonly speed: number;
  }; // 0..1 fractions for mini bars
}

export interface SetupHudModel {
  readonly round: number;
  readonly side: Side;
  readonly playerName: string;
  readonly opponentName: string;
  readonly supply: number; // own supply at round start
  readonly opponentSupply: number;
  readonly spent: number;
  readonly cap: number;
  readonly left: number; // what can still be spent
  readonly deployed: number;
  readonly deployLimit: number;
  readonly garageCount: number;
  readonly garageSize: number;
  readonly garage: readonly SetupCard[]; // the player's units
  readonly tray: readonly SetupCard[]; // one card per unit kind, to recruit
  /** Key of the selected card, or null. */
  readonly selectedKey: string | null;
  /** A placed unit is selected on the board: its name and stance (stance buttons act on it). null otherwise. */
  readonly selectedUnit: { readonly name: string; readonly stance: Stance } | null;
  /** Stance given to the next unit placed when no placed unit is selected. */
  readonly nextStance: Stance;
  readonly canReady: boolean;
  readonly canUndo: boolean;
  readonly canRepeatLast: boolean;
  /** Seconds left on the setup timer, or null when the timer is off. */
  readonly timeLeft: number | null;
  readonly timeTotal: number | null;
  /** One-line hint or error, e.g. "Over the deployment cap". '' for none. */
  readonly message: string;
}

export interface SetupHudCallbacks {
  onSelectCard(key: string): void; // clicking the selected card again also calls this (the app toggles)
  onDiscard(unitId: number): void; // the ✕ on a garage card (does not select)
  onStance(stance: Stance): void;
  onCycleStance(): void; // key T
  onRemoveSelected(): void; // button "Remove", key Delete or X
  onUndo(): void; // button, key Z or Ctrl+Z
  onRepeatLast(): void; // button "Repeat last setup"
  onReady(): void; // big button, key Enter
  onCancel(): void; // key Escape: clear selection
}

export interface SetupHud {
  setModel(model: SetupHudModel): void;
  setVisible(visible: boolean): void;
  dispose(): void;
}

const NAVY = '#1d2342';
const ORANGE = '#ff8a3d';
const TEAL = '#2fc4c4';
const CREAM = '#fff6dc';
const YELLOW = '#ffd23f';

/** Display name of a kind, e.g. 'zippy' -> 'Zippy'. */
export function kindLabel(kind: UnitKind): string {
  const s: string = kind;
  return s.length === 0 ? s : s.charAt(0).toUpperCase() + s.slice(1);
}

/** Pure: "7 / 10" style text for the cap meter. */
export function formatCapLeft(left: number, cap: number): string {
  return `${Math.max(0, left)} / ${cap}`;
}

/** Pure: fraction 0..1 of a value over a max, safe against bad input. */
export function fraction(value: number, max: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(max) || max <= 0) return 0;
  return Math.min(1, Math.max(0, value / max));
}

/** Pure: timer text, whole seconds rounded up, never negative. */
export function formatSeconds(seconds: number): string {
  return String(Number.isFinite(seconds) ? Math.max(0, Math.ceil(seconds)) : 0);
}

/** Pure: cheap signature of everything the card strip shows. Equal signature = no rebuild needed. */
export function cardsSignature(model: SetupHudModel): string {
  const part = (c: SetupCard): string =>
    [
      c.key,
      c.kind,
      c.name,
      c.level,
      c.xp,
      c.cost,
      c.wrecked ? 1 : 0,
      c.deployed ? 1 : 0,
      c.affordable ? 1 : 0,
      c.discardable ? 1 : 0,
      c.stats.hp,
      c.stats.damage,
      c.stats.range,
      c.stats.speed,
    ].join(',');
  return [
    model.side,
    model.selectedKey ?? '',
    model.garageCount,
    model.garageSize,
    model.garage.map(part).join(';'),
    model.tray.map(part).join(';'),
  ].join('|');
}

const CSS = `
.shud{position:absolute;inset:0;pointer-events:none;z-index:20;color:${NAVY};
font:700 12px/1.2 ui-rounded,"Arial Rounded MT Bold","Nunito","Trebuchet MS",system-ui,sans-serif;user-select:none}
.shud.hidden{display:none}
.shud *{box-sizing:border-box}
.shud .panel{position:absolute;background:${CREAM};border:4px solid ${NAVY};border-radius:16px;box-shadow:0 4px 0 ${NAVY};pointer-events:auto}
.shud .top{top:10px;left:50%;transform:translateX(-50%);max-width:calc(100% - 20px);padding:6px 12px;display:flex;align-items:center;gap:14px;white-space:nowrap}
.shud .grp{display:flex;flex-direction:column;gap:3px;min-width:0}
.shud .row{display:flex;align-items:center;gap:6px}
.shud .big{font-size:15px}
.shud .small{font-size:11px;opacity:.75}
.shud .shape{flex:0 0 auto;width:14px;height:14px;border:3px solid ${NAVY}}
.shud .shape.circle{border-radius:50%;background:${ORANGE}}
.shud .shape.diamond{background:${TEAL};transform:rotate(45deg) scale(.85)}
.shud .meter{width:90px;height:12px;border:3px solid ${NAVY};border-radius:8px;background:#e8e2cc;overflow:hidden}
.shud .meter .fill{height:100%;width:0;background:${YELLOW};transform-origin:left}
.shud .meter .fill.over{background:#ff6b5a}
.shud .ring{position:relative;width:40px;height:40px;flex:0 0 auto}
.shud .ring svg{width:40px;height:40px;transform:rotate(-90deg)}
.shud .ring .num{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:14px;font-variant-numeric:tabular-nums}
.shud .side{top:84px;right:10px;width:168px;padding:8px;display:flex;flex-direction:column;gap:6px}
.shud .side .title{font-size:13px}
.shud button{width:100%;height:30px;border:3px solid ${NAVY};border-bottom-width:5px;border-radius:10px;background:${YELLOW};color:${NAVY};font:inherit;font-size:13px;cursor:pointer;padding:0 4px}
.shud button:hover:not(:disabled){filter:brightness(1.08)}
.shud button:active:not(:disabled){transform:translateY(2px);border-bottom-width:3px}
.shud button:disabled{opacity:.45;cursor:default}
.shud button.on{background:#fff;outline:3px solid ${YELLOW};outline-offset:1px}
.shud button.ready{height:44px;font-size:20px}
.shud .btn{display:flex;flex-direction:column;align-items:center;gap:1px}
.shud .key{font-size:10px;font-weight:600;opacity:.7}
.shud .msg{position:absolute;left:50%;transform:translateX(-50%);bottom:156px;max-width:calc(100% - 20px);padding:4px 14px;pointer-events:none;
background:${CREAM};border:3px solid ${NAVY};border-radius:12px;font-size:13px}
.shud .tray{bottom:10px;left:0;right:0;margin:0 auto;width:min(1100px,calc(100% - 20px));padding:6px 8px;display:flex;gap:12px;align-items:stretch;overflow-x:auto;overflow-y:hidden;box-shadow:none;border-bottom-width:8px}
.shud .tgrp{display:flex;flex-direction:column;gap:3px;flex:0 0 auto}
.shud .tgrp .label{font-size:11px;padding-left:2px}
.shud .cards{display:flex;gap:6px;padding:8px 2px 2px}
.shud .sep{flex:0 0 auto;width:3px;background:${NAVY};border-radius:2px;opacity:.35}
.shud .card{position:relative;flex:0 0 auto;width:92px;padding:4px;background:#fff;border:3px solid ${NAVY};border-radius:10px;cursor:pointer;transition:transform .08s}
.shud .card:hover{transform:translateY(-2px)}
.shud .card.sel{outline:4px solid ${YELLOW};transform:translateY(-6px)}
.shud .card.dim{background:#ece7da;color:#7a7f99;border-color:#8a8fa8}
.shud .card.poor{background:#e6e1d3;color:#7a7f99;border-color:#8a8fa8}
.shud .portrait{height:34px;border:3px solid ${NAVY};border-radius:8px;display:flex;align-items:center;justify-content:center;font-size:18px;color:#fff;text-shadow:0 2px 0 ${NAVY}}
.shud .portrait.A{background:${ORANGE}}
.shud .portrait.B{background:${TEAL}}
.shud .cname{margin-top:3px;font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.shud .pips{display:flex;gap:2px;margin:2px 0}
.shud .pip{width:8px;height:8px;border-radius:50%;border:2px solid ${NAVY};background:#e8e2cc}
.shud .pip.f{background:${YELLOW}}
.shud .cost{position:absolute;top:-8px;right:-8px;min-width:24px;height:24px;padding:0 4px;border:3px solid ${NAVY};border-radius:12px;background:${YELLOW};display:flex;align-items:center;justify-content:center;font-size:12px}
.shud .stat{display:flex;align-items:center;gap:3px;font-size:8px;line-height:1;margin-top:2px}
.shud .stat span{width:20px}
.shud .stat i{flex:1 1 auto;height:5px;border:1px solid ${NAVY};border-radius:3px;background:#e8e2cc;overflow:hidden}
.shud .stat b{display:block;height:100%;background:${NAVY}}
.shud .tag{margin-top:3px;font-size:9px;text-align:center;border-radius:6px;background:#e8e2cc}
.shud .tag.wr{background:#ffd9d2}
.shud .x{position:absolute;top:-8px;left:-8px;width:20px;height:20px;padding:0;border-width:2px;border-bottom-width:3px;border-radius:50%;font-size:10px;background:#fff}
`;

function isTypingTarget(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el || typeof el.tagName !== 'string') return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable === true;
}

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) =>
    c === '&' ? '&amp;' : c === '<' ? '&lt;' : c === '>' ? '&gt;' : c === '"' ? '&quot;' : '&#39;',
  );
}

const STANCES: ReadonlyArray<readonly [Stance, string]> = [
  ['aggressive', 'Aggressive'],
  ['balanced', 'Balanced'],
  ['defensive', 'Defensive'],
];

const RING_R = 16;
const RING_C = 2 * Math.PI * RING_R;

function cardHtml(c: SetupCard, side: Side, selected: boolean): string {
  const cls = ['card'];
  if (selected) cls.push('sel');
  if (c.deployed) cls.push('dim');
  else if (!c.affordable) cls.push('poor');
  const pips = [1, 2, 3].map((n) => `<span class="pip${n <= c.level ? ' f' : ''}"></span>`).join('');
  const bar = (label: string, v: number): string =>
    `<div class="stat"><span>${label}</span><i><b style="width:${Math.round(fraction(v, 1) * 100)}%"></b></i></div>`;
  const tags =
    (c.wrecked ? '<div class="tag wr">😠 Wrecked</div>' : '') + (c.deployed ? '<div class="tag">On board</div>' : '');
  const x = c.discardable ? `<button class="x" data-act="discard" title="Discard">✕</button>` : '';
  return (
    `<div class="${cls.join(' ')}" data-key="${esc(c.key)}">` +
    `<div class="portrait ${side}">${esc(kindLabel(c.kind).charAt(0))}</div>` +
    `<div class="cname" title="${esc(c.name)}">${esc(c.name)}</div>` +
    `<div class="pips">${pips}</div>` +
    `<div class="cost">${c.cost}</div>${x}` +
    bar('HP', c.stats.hp) +
    bar('DMG', c.stats.damage) +
    bar('RNG', c.stats.range) +
    tags +
    `</div>`
  );
}

export function createSetupHud(root: HTMLElement, callbacks: SetupHudCallbacks): SetupHud {
  const style = document.createElement('style');
  style.textContent = CSS;
  const el = document.createElement('div');
  el.className = 'shud';
  el.innerHTML = `
    <div class="panel top">
      <div class="grp"><div class="big" data-id="round"></div>
        <div class="row"><span class="shape" data-id="shape"></span><span class="big" data-id="player"></span></div></div>
      <div class="grp"><div class="row big" data-id="supply"></div>
        <div class="small" data-id="oppo"></div></div>
      <div class="grp"><div class="row"><span data-id="cap"></span></div>
        <div class="meter"><div class="fill" data-id="capfill"></div></div></div>
      <div class="grp"><div class="row big" data-id="units"></div></div>
      <div class="ring" data-id="ring" style="display:none">
        <svg viewBox="0 0 40 40"><circle cx="20" cy="20" r="${RING_R}" fill="none" stroke="#e8e2cc" stroke-width="5"/>
        <circle data-id="ringArc" cx="20" cy="20" r="${RING_R}" fill="none" stroke="${NAVY}" stroke-width="5" stroke-linecap="round"
          stroke-dasharray="${RING_C.toFixed(2)}" stroke-dashoffset="0"/></svg>
        <div class="num" data-id="ringNum"></div></div>
    </div>
    <div class="panel side">
      <div class="title" data-id="stanceTitle"></div>
      ${STANCES.map(([s, l]) => `<button data-stance="${s}">${l}</button>`).join('')}
      <div class="key" style="text-align:center">T: cycle</div>
      <div class="btn"><button data-id="remove">Remove</button><span class="key">Del / X</span></div>
      <div class="btn"><button data-id="undo">Undo</button><span class="key">Z</span></div>
      <div class="btn"><button data-id="repeat">Repeat last setup</button></div>
      <div class="btn"><button class="ready" data-id="ready">READY</button><span class="key">Enter</span></div>
    </div>
    <div class="msg" data-id="msg" style="display:none"></div>
    <div class="panel tray" data-id="tray"></div>`;
  root.appendChild(style);
  root.appendChild(el);

  const q = <T extends HTMLElement>(id: string): T => el.querySelector(`[data-id="${id}"]`) as T;
  const roundEl = q('round');
  const shapeEl = q('shape');
  const playerEl = q('player');
  const supplyEl = q('supply');
  const oppoEl = q('oppo');
  const capEl = q('cap');
  const capFill = q('capfill');
  const unitsEl = q('units');
  const ringEl = q('ring');
  const ringArc = el.querySelector('[data-id="ringArc"]') as unknown as SVGElement;
  const ringNum = q('ringNum');
  const stanceTitle = q('stanceTitle');
  const removeBtn = q<HTMLButtonElement>('remove');
  const undoBtn = q<HTMLButtonElement>('undo');
  const repeatBtn = q<HTMLButtonElement>('repeat');
  const readyBtn = q<HTMLButtonElement>('ready');
  const msgEl = q('msg');
  const trayEl = q('tray');
  const stanceBtns = Array.from(el.querySelectorAll<HTMLButtonElement>('[data-stance]'));

  const listeners: Array<[EventTarget, string, EventListener]> = [];
  const on = (t: EventTarget, type: string, fn: EventListener): void => {
    t.addEventListener(type, fn);
    listeners.push([t, type, fn]);
  };

  let visible = true;
  let canReady = false;
  const last = new Map<string, string>();
  /** Write textContent only when it changed. */
  const setText = (key: string, node: HTMLElement, text: string): void => {
    if (last.get(key) === text) return;
    last.set(key, text);
    node.textContent = text;
  };
  const setStyle = (key: string, node: HTMLElement | SVGElement, prop: string, v: string): void => {
    if (last.get(key) === v) return;
    last.set(key, v);
    (node as HTMLElement).style.setProperty(prop, v);
  };
  const setDisabled = (btn: HTMLButtonElement, v: boolean): void => {
    if (btn.disabled !== v) btn.disabled = v;
  };

  // Buttons.
  for (const b of stanceBtns) on(b, 'click', () => callbacks.onStance(b.dataset.stance as Stance));
  on(removeBtn, 'click', () => callbacks.onRemoveSelected());
  on(undoBtn, 'click', () => callbacks.onUndo());
  on(repeatBtn, 'click', () => callbacks.onRepeatLast());
  on(readyBtn, 'click', () => {
    if (canReady) callbacks.onReady();
  });

  // Cards (event delegation, so rebuilding the strip needs no re-binding).
  on(trayEl, 'click', ((e: Event) => {
    const target = e.target as HTMLElement | null;
    if (!target || typeof target.closest !== 'function') return;
    const card = target.closest('.card') as HTMLElement | null;
    if (!card) return;
    const key = card.dataset.key ?? '';
    if (target.closest('[data-act="discard"]')) {
      e.stopPropagation();
      if (key.startsWith('g:')) {
        const id = Number(key.slice(2));
        if (Number.isFinite(id)) callbacks.onDiscard(id);
      }
      return;
    }
    callbacks.onSelectCard(key);
  }) as EventListener);

  // Keep pointer events on the HUD from reaching the board's canvas handlers.
  on(el, 'pointerdown', ((e: Event) => e.stopPropagation()) as EventListener);
  on(el, 'click', ((e: Event) => e.stopPropagation()) as EventListener);
  on(el, 'wheel', ((e: Event) => e.stopPropagation()) as EventListener);

  on(window, 'keydown', ((e: KeyboardEvent) => {
    if (!visible || e.repeat || e.altKey) return;
    if (isTypingTarget(e.target)) return;
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key;
    if (mod) {
      if (k === 'z' || k === 'Z') callbacks.onUndo();
      else return;
      e.preventDefault();
      return;
    }
    switch (k) {
      case 'Enter':
        if (canReady) callbacks.onReady();
        break;
      case 't':
      case 'T':
        callbacks.onCycleStance();
        break;
      case 'z':
      case 'Z':
        callbacks.onUndo();
        break;
      case 'Delete':
      case 'Backspace':
      case 'x':
      case 'X':
        callbacks.onRemoveSelected();
        break;
      case 'Escape':
        callbacks.onCancel();
        break;
      default:
        return;
    }
    e.preventDefault();
  }) as EventListener);

  let lastSig = '';

  return {
    setModel(m) {
      // Top bar.
      setText('round', roundEl, `Round ${m.round}`);
      const sc = m.side === 'A' ? 'circle' : 'diamond';
      if (last.get('shape') !== sc) {
        last.set('shape', sc);
        shapeEl.className = `shape ${sc}`;
      }
      setText('player', playerEl, m.playerName);
      setText('supply', supplyEl, `Supply ${m.supply}`);
      setText('oppo', oppoEl, `${m.opponentName}: ${m.opponentSupply}`);
      setText('cap', capEl, `Cap left ${formatCapLeft(m.left, m.cap)}`);
      setStyle('capfill', capFill, 'width', `${(fraction(m.left, m.cap) * 100).toFixed(1)}%`);
      setText('units', unitsEl, `Units ${m.deployed} / ${m.deployLimit}`);

      // Timer ring.
      const hasTimer = m.timeLeft !== null;
      setStyle('ringDisp', ringEl, 'display', hasTimer ? '' : 'none');
      if (hasTimer && m.timeLeft !== null) {
        const f = m.timeTotal !== null ? fraction(m.timeLeft, m.timeTotal) : 0;
        setStyle('ringArc', ringArc, 'stroke-dashoffset', (RING_C * (1 - f)).toFixed(2));
        setText('ringNum', ringNum, formatSeconds(m.timeLeft));
      }

      // Side panel.
      const stance = m.selectedUnit ? m.selectedUnit.stance : m.nextStance;
      setText('stanceTitle', stanceTitle, m.selectedUnit ? `Stance for: ${m.selectedUnit.name}` : 'Next stance');
      for (const b of stanceBtns) {
        const want = b.dataset.stance === stance;
        if (b.classList.contains('on') !== want) b.classList.toggle('on', want);
      }
      setDisabled(removeBtn, m.selectedUnit === null);
      setDisabled(undoBtn, !m.canUndo);
      setDisabled(repeatBtn, !m.canRepeatLast);
      setDisabled(readyBtn, !m.canReady);
      canReady = m.canReady;

      // Message.
      setStyle('msgDisp', msgEl, 'display', m.message === '' ? 'none' : '');
      setText('msg', msgEl, m.message);

      // Card strip, only when it changed.
      const sig = cardsSignature(m);
      if (sig !== lastSig) {
        lastSig = sig;
        const scroll = trayEl.scrollLeft;
        const group = (label: string, cards: readonly SetupCard[]): string =>
          `<div class="tgrp"><div class="label">${esc(label)}</div><div class="cards">` +
          cards.map((c) => cardHtml(c, m.side, c.key === m.selectedKey)).join('') +
          `</div></div>`;
        trayEl.innerHTML =
          group(`Garage (${m.garageCount}/${m.garageSize})`, m.garage) + '<div class="sep"></div>' + group('Recruit', m.tray);
        trayEl.scrollLeft = scroll;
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
