// Full-screen and overlay screens for the match loop: title, hand-over, battle-ready, results, match end.
// Dumb DOM views: they render what they are given and report clicks/keys through callbacks.
import type { Side, Winner } from '../sim/types';
import type { RoundSummary, SideRoundLine } from '../game/types';

export interface TitleOptions {
  readonly names: Readonly<Record<Side, string>>;
  readonly seed: number;
  readonly setupSeconds: number;
  readonly timerChoices: readonly number[];
  readonly canContinue: boolean;
}
export interface TitleCallbacks {
  onStart(opts: { names: Record<Side, string>; seed: number; setupSeconds: number }): void;
  onContinue(): void;
  onRandomSeed(): number;
}

export interface HandoverInfo {
  readonly side: Side;
  readonly name: string;
  readonly round: number;
  readonly order: 'first' | 'second';
}

export interface MatchEndInfo {
  readonly winner: Winner;
  readonly reason: 'supply' | 'maxRounds';
  readonly names: Readonly<Record<Side, string>>;
  readonly rounds: number;
  readonly roundsWon: Readonly<Record<Side, number>>;
  readonly supply: Readonly<Record<Side, number>>;
  readonly kills: Readonly<Record<Side, number>>;
  readonly topUnit: {
    readonly name: string;
    readonly kind: string;
    readonly side: Side;
    readonly kills: number;
  } | null;
}

export interface Screens {
  showTitle(opts: TitleOptions, cb: TitleCallbacks): void;
  showHandover(info: HandoverInfo, onContinue: () => void): void;
  showBattleReady(onContinue: () => void, autoMs?: number): void;
  showResults(
    summary: RoundSummary,
    names: Readonly<Record<Side, string>>,
    isLastRound: boolean,
    cb: { onWatchAgain(): void; onNext(): void },
  ): void;
  showMatchEnd(info: MatchEndInfo, cb: { onRematch(): void; onTitle(): void }): void;
  hide(): void;
  dispose(): void;
}

const NAVY = '#1d2342';
const ORANGE = '#ff8a3d';
const TEAL = '#2fc4c4';
const CREAM = '#fff6dc';
const YELLOW = '#ffd23f';
const SIDE_COLOR: Record<Side, string> = { A: ORANGE, B: TEAL };
const SIDE_SHAPE: Record<Side, string> = { A: 'circle', B: 'diamond' };
const SIDE_TEAM: Record<Side, string> = { A: 'Orange', B: 'Teal' };

/** Banner text for a round: "<name> wins the round!" or "Draw!"; " (time up)" appended on timeout. */
/** 'bruno' -> 'Bruno'. */
function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function roundBanner(summary: RoundSummary, names: Readonly<Record<Side, string>>): string {
  const base = summary.winner === 'draw' ? 'Draw!' : `${names[summary.winner]} wins the round!`;
  return summary.endReason === 'timeout' ? `${base} (time up)` : base;
}

/** Clamp a typed seed to a uint32: non-numeric -> null, otherwise Math.trunc(abs(n)) >>> 0. */
export function parseSeed(text: string): number | null {
  const t = text.trim();
  if (t === '') return null;
  const n = Number(t);
  if (!Number.isFinite(n)) return null;
  return Math.trunc(Math.abs(n)) >>> 0;
}

/** "30 - 12 spent + 8 income - 3 damage = 23"; with upgrades: "30 - 12 spent - 4 upgrades + 8 income - 3 damage = 19". */
export function formatSupplyLine(line: SideRoundLine): string {
  const up = line.upgrades ?? 0; // missing in old saves
  const upgrades = up > 0 ? ` - ${up} upgrades` : '';
  return `${line.supplyBefore} - ${line.spent} spent${upgrades} + ${line.income} income - ${line.damage} damage = ${line.supplyAfter}`;
}

/** Setup timer choice label: 0 -> "Off", else "60 s". */
export function timerLabel(seconds: number): string {
  return seconds === 0 ? 'Off' : `${seconds} s`;
}

/** Match end headline. */
export function matchEndHeadline(info: MatchEndInfo): string {
  return info.winner === 'draw' ? "It's a draw!" : `${info.names[info.winner]} wins the match!`;
}

/** Match end reason text. */
export function matchEndReason(info: MatchEndInfo): string {
  if (info.reason === 'maxRounds') return 'Round limit reached: most supply wins';
  if (info.winner === 'draw') return 'Both ran out of supply';
  const loser: Side = info.winner === 'A' ? 'B' : 'A';
  return `${info.names[loser]} ran out of supply`;
}

const CSS = `
.scr{position:absolute;inset:0;z-index:50;pointer-events:auto;display:flex;align-items:center;justify-content:center;box-sizing:border-box;color:${NAVY};
font:700 14px/1.25 ui-rounded,"Arial Rounded MT Bold","Nunito","Trebuchet MS",system-ui,sans-serif;user-select:none;overflow:hidden}
.scr *{box-sizing:border-box}
.scr.solid{background:${NAVY};background-image:radial-gradient(circle at 20% 30%,rgba(255,255,255,.07) 0 6px,transparent 7px),radial-gradient(circle at 70% 70%,rgba(255,255,255,.07) 0 10px,transparent 11px);background-size:90px 90px,140px 140px}
.scr.sky{background:linear-gradient(#8fd3f4,#fff6dc)}
.scr.dim{background:rgba(29,35,66,.6)}
.scr .panel{background:${CREAM};border:4px solid ${NAVY};border-radius:18px;box-shadow:0 4px 0 ${NAVY};padding:18px 22px}
.scr h1{margin:0;font-size:56px;line-height:1.05;letter-spacing:.02em;text-align:center;text-shadow:0 4px 0 ${YELLOW}}
.scr .sub{text-align:center;margin:6px 0 16px;font-size:16px;opacity:.75}
.scr .shape{flex:0 0 auto;display:inline-block;width:18px;height:18px;border:3px solid ${NAVY}}
.scr .shape.circle{border-radius:50%;background:${ORANGE}}
.scr .shape.diamond{background:${TEAL};transform:rotate(45deg) scale(.85)}
.scr .shape.big{width:56px;height:56px;border-width:5px}
.scr button{border:3px solid ${NAVY};border-bottom-width:6px;border-radius:12px;background:${YELLOW};color:${NAVY};font:inherit;font-size:16px;padding:8px 16px;cursor:pointer}
.scr button:hover{filter:brightness(1.08)}
.scr button:active{transform:translateY(2px);border-bottom-width:4px}
.scr button.big{font-size:24px;padding:12px 28px}
.scr button.alt{background:#fff;}
.scr button.sel{background:${YELLOW}}
.scr button.off{background:#fff}
.scr input{font:inherit;font-size:16px;color:${NAVY};border:3px solid ${NAVY};border-radius:10px;padding:6px 10px;background:#fff;min-width:0}
.scr .title-form{width:min(460px,calc(100% - 24px));display:flex;flex-direction:column;gap:12px}
.scr .row{display:flex;align-items:center;gap:10px}
.scr .row label{flex:0 0 64px}
.scr .row input{flex:1 1 auto}
.scr .seg{display:flex;gap:6px;flex:1 1 auto}
.scr .seg button{flex:1 1 0;padding:6px 4px}
.scr .err{color:#c0262d;font-size:12px;min-height:14px;margin-left:74px}
.scr .stack{display:flex;flex-direction:column;align-items:center;gap:10px}
.scr .stack .actions{display:flex;flex-direction:column;gap:10px;margin-top:6px;align-items:stretch}
.scr .band{position:absolute;left:0;right:0;top:50%;height:60%;transform:translateY(-50%);opacity:.95;border-top:6px solid ${NAVY};border-bottom:6px solid ${NAVY}}
.scr .hand{position:relative;text-align:center;display:flex;flex-direction:column;align-items:center;gap:10px;padding:0 16px}
.scr .hand .pass{font-size:52px;line-height:1.05;color:${NAVY}}
.scr .hand .round{font-size:24px}
.scr .hand .ready{font-size:18px;background:${CREAM};border:4px solid ${NAVY};border-radius:14px;padding:8px 18px;margin-top:14px;animation:scrpulse 1.2s ease-in-out infinite}
@keyframes scrpulse{50%{transform:scale(1.05)}}
.scr .bounce{font-size:84px;color:${YELLOW};-webkit-text-stroke:3px ${NAVY};text-shadow:0 6px 0 ${NAVY};animation:scrbounce .7s ease-out}
@keyframes scrbounce{0%{transform:scale(.3)}55%{transform:scale(1.2)}75%{transform:scale(.95)}100%{transform:scale(1)}}
.scr .results{width:min(980px,calc(100% - 20px));max-height:calc(100% - 20px);display:flex;flex-direction:column;gap:10px}
.scr .results .banner{font-size:40px;text-align:center;line-height:1.1;text-shadow:0 3px 0 ${NAVY};-webkit-text-stroke:2px ${NAVY};paint-order:stroke fill}
.scr .results .rn{text-align:center;font-size:14px;opacity:.7;margin-top:-6px}
.scr .scroll{overflow-y:auto;min-height:0;flex:1 1 auto;display:flex;flex-direction:column;gap:10px;padding-right:4px}
.scr .cols{display:flex;gap:12px}
.scr .col{flex:1 1 0;min-width:0;border:3px solid ${NAVY};border-radius:12px;background:#fff;padding:8px 10px}
.scr .col .head{display:flex;align-items:center;gap:8px;font-size:17px;margin-bottom:4px}
.scr .col .line{font-size:13px;font-variant-numeric:tabular-nums}
.scr .mvp{display:flex;align-items:center;gap:10px;border:3px solid ${NAVY};border-radius:12px;background:${YELLOW};padding:6px 12px;font-size:15px}
.scr .mvp .star{font-size:26px}
.scr table{width:100%;border-collapse:collapse;font-size:12px}
.scr th{text-align:left;font-size:11px;opacity:.65;padding:2px 4px}
.scr td{padding:3px 4px;border-top:2px solid rgba(29,35,66,.15);vertical-align:middle}
.scr td.num,.scr th.num{text-align:right;font-variant-numeric:tabular-nums}
.scr .wrecked{color:#c0262d}
.scr .lvl{display:inline-block;white-space:nowrap;margin-left:6px;background:${YELLOW};border:2px solid ${NAVY};border-radius:8px;padding:0 5px;font-size:10px}
.scr .btns{display:flex;gap:12px;justify-content:center;flex:0 0 auto}
.scr .btns .hint{font-size:10px;font-weight:600;opacity:.7;text-align:center;margin-top:2px}
.scr .matchend{width:min(560px,calc(100% - 20px));max-height:calc(100% - 20px);overflow-y:auto;display:flex;flex-direction:column;gap:10px;text-align:center}
.scr .matchend h2{margin:0;font-size:38px;line-height:1.1}
.scr .matchend .why{font-size:15px;opacity:.75}
.scr .stats th,.scr .stats td{text-align:center;font-size:14px}
.scr .stats th{opacity:1}
`;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function marker(side: Side, big = false): HTMLElement {
  return el('span', `shape ${SIDE_SHAPE[side]}${big ? ' big' : ''}`);
}

function isTypingTarget(t: EventTarget | null): boolean {
  const e = t as HTMLElement | null;
  if (!e || typeof e.tagName !== 'string') return false;
  const tag = e.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.isContentEditable === true;
}

function isModifierKey(key: string): boolean {
  return key === 'Shift' || key === 'Control' || key === 'Alt' || key === 'Meta' || key === 'CapsLock' || key === 'AltGraph';
}

export function createScreens(root: HTMLElement): Screens {
  const style = document.createElement('style');
  style.textContent = CSS;
  root.appendChild(style);

  let current: HTMLElement | null = null;
  let listeners: Array<[EventTarget, string, EventListener]> = [];
  let timer: ReturnType<typeof setTimeout> | null = null;

  const on = (t: EventTarget, type: string, fn: EventListener): void => {
    t.addEventListener(type, fn);
    listeners.push([t, type, fn]);
  };

  const hide = (): void => {
    for (const [t, type, fn] of listeners) t.removeEventListener(type, fn);
    listeners = [];
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    if (current) {
      current.remove();
      current = null;
    }
  };

  const mount = (cls: string): HTMLElement => {
    hide();
    const e = el('div', `scr ${cls}`);
    // Keep pointer input from reaching a camera canvas underneath.
    on(e, 'pointerdown', ((ev: Event) => ev.stopPropagation()) as EventListener);
    on(e, 'wheel', ((ev: Event) => ev.stopPropagation()) as EventListener);
    root.appendChild(e);
    current = e;
    return e;
  };

  /** Fires `fn` once on click or any non-modifier key after a 300 ms grace period. */
  const onceOnInput = (target: HTMLElement, fn: () => void): void => {
    const shownAt = performance.now();
    let done = false;
    const fire = (): void => {
      if (done) return;
      done = true;
      fn();
    };
    on(target, 'click', fire);
    on(window, 'keydown', ((e: KeyboardEvent) => {
      if (e.repeat || isModifierKey(e.key)) return;
      if (performance.now() - shownAt < 300) return;
      e.preventDefault();
      fire();
    }) as EventListener);
  };

  const showTitle = (opts: TitleOptions, cb: TitleCallbacks): void => {
    const e = mount('sky');
    const form = el('form', 'title-form');
    form.noValidate = true;
    const head = el('div');
    head.append(el('h1', undefined, 'Tiny Tanks Tactics'), el('div', 'sub', 'Hot-seat tank tactics for two'));
    form.appendChild(head);

    const panel = el('div', 'panel');
    panel.style.display = 'flex';
    panel.style.flexDirection = 'column';
    panel.style.gap = '12px';

    const nameInputs = {} as Record<Side, HTMLInputElement>;
    for (const side of ['A', 'B'] as const) {
      const row = el('div', 'row');
      const label = el('label');
      label.append(marker(side), ' ', SIDE_TEAM[side]);
      label.style.display = 'flex';
      label.style.alignItems = 'center';
      label.style.gap = '6px';
      const input = el('input');
      input.type = 'text';
      input.maxLength = 16;
      input.value = opts.names[side];
      input.setAttribute('aria-label', `${SIDE_TEAM[side]} nickname`);
      nameInputs[side] = input;
      row.append(label, input);
      panel.appendChild(row);
    }

    const seedRow = el('div', 'row');
    const seedLabel = el('label', undefined, 'Seed');
    const seedInput = el('input');
    seedInput.type = 'text';
    seedInput.inputMode = 'numeric';
    seedInput.value = String(opts.seed);
    seedInput.setAttribute('aria-label', 'Match seed');
    const dice = el('button', undefined, '\u{1F3B2}');
    dice.type = 'button';
    dice.title = 'Random seed';
    seedRow.append(seedLabel, seedInput, dice);
    const err = el('div', 'err');
    panel.append(seedRow, err);

    const timerRow = el('div', 'row');
    timerRow.appendChild(el('label', undefined, 'Setup timer'));
    (timerRow.firstChild as HTMLElement).style.flexBasis = '64px';
    const seg = el('div', 'seg');
    let setupSeconds = opts.setupSeconds;
    const segButtons: Array<[number, HTMLButtonElement]> = [];
    const refreshSeg = (): void => {
      for (const [s, b] of segButtons) b.className = s === setupSeconds ? 'sel' : 'off';
    };
    for (const s of opts.timerChoices) {
      const b = el('button', undefined, timerLabel(s));
      b.type = 'button';
      on(b, 'click', () => {
        setupSeconds = s;
        refreshSeg();
      });
      segButtons.push([s, b]);
      seg.appendChild(b);
    }
    refreshSeg();
    timerRow.appendChild(seg);
    panel.appendChild(timerRow);
    form.appendChild(panel);

    const start = el('button', 'big', 'Start match');
    start.type = 'submit';
    form.appendChild(start);
    if (opts.canContinue) {
      const cont = el('button', 'alt', 'Continue saved match');
      cont.type = 'button';
      on(cont, 'click', () => cb.onContinue());
      form.appendChild(cont);
    }

    on(dice, 'click', () => {
      seedInput.value = String(cb.onRandomSeed());
      err.textContent = '';
    });
    on(form, 'submit', ((ev: Event) => {
      ev.preventDefault();
      const seed = parseSeed(seedInput.value);
      if (seed === null) {
        err.textContent = 'Seed must be a number.';
        return;
      }
      err.textContent = '';
      cb.onStart({
        names: { A: nameInputs.A.value.trim() || 'Orange', B: nameInputs.B.value.trim() || 'Teal' },
        seed,
        setupSeconds,
      });
    }) as EventListener);
    // Enter in a text field also submits (native form behaviour needs the submit button; be explicit).
    on(form, 'keydown', ((ev: KeyboardEvent) => {
      if (ev.key === 'Enter' && ev.target instanceof HTMLInputElement) {
        ev.preventDefault();
        start.click();
      }
    }) as EventListener);
    e.appendChild(form);
  };

  const showHandover = (info: HandoverInfo, onContinue: () => void): void => {
    const e = mount('solid');
    const band = el('div', 'band');
    band.style.background = SIDE_COLOR[info.side];
    const hand = el('div', 'hand');
    const pass = el('div', 'pass');
    pass.append(marker(info.side, true));
    pass.append(el('div', undefined, `Pass to ${info.name}`));
    const round = el('div', 'round', `Round ${info.round}, ${info.order} setup`);
    const ready = el('div', 'ready', `Click or press any key when ${info.name} is ready`);
    hand.append(pass, round, ready);
    e.append(band, hand);
    onceOnInput(e, onContinue);
  };

  const showBattleReady = (onContinue: () => void, autoMs = 1500): void => {
    const e = mount('dim');
    e.appendChild(el('div', 'bounce', 'Both ready, battle!'));
    let done = false;
    const fire = (): void => {
      if (done) return;
      done = true;
      onContinue();
    };
    on(e, 'click', fire);
    on(window, 'keydown', ((ev: KeyboardEvent) => {
      if (ev.repeat || isModifierKey(ev.key)) return;
      ev.preventDefault();
      fire();
    }) as EventListener);
    timer = setTimeout(() => {
      timer = null;
      fire();
    }, autoMs);
  };

  const showResults: Screens['showResults'] = (summary, names, isLastRound, cb) => {
    const e = mount('dim');
    const panel = el('div', 'panel results');
    const banner = el('div', 'banner', roundBanner(summary, names));
    banner.style.color = summary.winner === 'draw' ? CREAM : SIDE_COLOR[summary.winner];
    panel.append(banner, el('div', 'rn', `Round ${summary.round}`));

    const scroll = el('div', 'scroll');
    const cols = el('div', 'cols');
    for (const side of ['A', 'B'] as const) {
      const line = summary.sides[side];
      const col = el('div', 'col');
      col.style.borderColor = NAVY;
      const head = el('div', 'head');
      head.append(marker(side), el('span', undefined, names[side]));
      col.append(head, el('div', 'line', formatSupplyLine(line)), el('div', 'line', `Fielded ${line.fielded}, survivors ${line.survivors}`));
      cols.appendChild(col);
    }
    scroll.appendChild(cols);

    const mvp = summary.mvp === null ? undefined : summary.units.find((u) => u.unitId === summary.mvp);
    if (mvp) {
      const card = el('div', 'mvp');
      card.append(
        el('span', 'star', '★'),
        el('span', undefined, 'MVP'),
        marker(mvp.side),
        el('span', undefined, `${mvp.title ? `${mvp.name} ${mvp.title}` : mvp.name} (${cap(mvp.kind)}) - ${mvp.kills} kills, ${mvp.damage} damage`),
      );
      scroll.appendChild(card);
    }

    const tables = el('div', 'cols');
    for (const side of ['A', 'B'] as const) {
      const col = el('div', 'col');
      const head = el('div', 'head');
      head.append(marker(side), el('span', undefined, names[side]));
      col.appendChild(head);
      const table = el('table');
      const thead = el('thead');
      const hr = el('tr');
      for (const [t, num] of [['Unit', false], ['Kind', false], ['Status', false], ['Kills', true], ['Dmg', true], ['XP', true]] as const) {
        hr.appendChild(el('th', num ? 'num' : undefined, t));
      }
      thead.appendChild(hr);
      table.appendChild(thead);
      const tbody = el('tbody');
      for (const u of summary.units.filter((x) => x.side === side)) {
        const tr = el('tr');
        const nameTd = el('td', undefined, u.title ? `${u.name} ${u.title}` : u.name);
        if (u.newTitle) nameTd.appendChild(el('span', 'lvl', 'New title!'));
        tr.appendChild(nameTd);
        tr.appendChild(el('td', undefined, cap(u.kind)));
        tr.appendChild(el('td', u.survived ? undefined : 'wrecked', u.survived ? 'Survived' : '\u{1F620} Wrecked'));
        tr.appendChild(el('td', 'num', String(u.kills)));
        tr.appendChild(el('td', 'num', String(u.damage)));
        const xp = el('td', 'num', `+${u.xpGained}`);
        if (u.levelAfter > u.levelBefore) xp.appendChild(el('span', 'lvl', 'Level up! Upgrade offer in setup'));
        tr.appendChild(xp);
        tbody.appendChild(tr);
      }
      table.appendChild(tbody);
      col.appendChild(table);
      tables.appendChild(col);
    }
    scroll.appendChild(tables);
    panel.appendChild(scroll);

    const btns = el('div', 'btns');
    const mk = (label: string, key: string, cls: string, fn: () => void): HTMLElement => {
      const wrap = el('div');
      const b = el('button', cls, label);
      b.type = 'button';
      on(b, 'click', fn);
      wrap.append(b, el('div', 'hint', key));
      return wrap;
    };
    btns.append(
      mk('Watch again', 'Backspace', 'alt', () => cb.onWatchAgain()),
      mk(isLastRound ? 'See match result' : 'Next round', 'Enter', '', () => cb.onNext()),
    );
    panel.appendChild(btns);
    e.appendChild(panel);

    on(window, 'keydown', ((ev: KeyboardEvent) => {
      if (ev.repeat || ev.ctrlKey || ev.metaKey || ev.altKey) return;
      if (isTypingTarget(ev.target)) return;
      if (ev.key === 'Enter') {
        ev.preventDefault();
        cb.onNext();
      } else if (ev.key === 'Backspace') {
        ev.preventDefault();
        cb.onWatchAgain();
      }
    }) as EventListener);
  };

  const showMatchEnd: Screens['showMatchEnd'] = (info, cb) => {
    const e = mount('dim');
    const panel = el('div', 'panel matchend');
    const h = el('h2', undefined, matchEndHeadline(info));
    if (info.winner !== 'draw') h.style.color = SIDE_COLOR[info.winner];
    h.style.webkitTextStroke = `2px ${NAVY}`;
    panel.append(h, el('div', 'why', matchEndReason(info)));

    const table = el('table', 'stats');
    const thead = el('thead');
    const hr = el('tr');
    hr.appendChild(el('th'));
    for (const side of ['A', 'B'] as const) {
      const th = el('th');
      th.append(marker(side), ' ', info.names[side]);
      hr.appendChild(th);
    }
    thead.appendChild(hr);
    table.appendChild(thead);
    const tbody = el('tbody');
    const rows: Array<[string, string, string]> = [
      ['Rounds', String(info.rounds), String(info.rounds)],
      ['Rounds won', String(info.roundsWon.A), String(info.roundsWon.B)],
      ['Supply', String(info.supply.A), String(info.supply.B)],
      ['Kills', String(info.kills.A), String(info.kills.B)],
    ];
    for (const [label, a, b] of rows) {
      const tr = el('tr');
      tr.append(el('td', undefined, label), el('td', undefined, a), el('td', undefined, b));
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    panel.appendChild(table);

    if (info.topUnit) {
      const card = el('div', 'mvp');
      card.append(
        el('span', 'star', '★'),
        el('span', undefined, 'Top unit'),
        marker(info.topUnit.side),
        el('span', undefined, `${info.topUnit.name} (${info.topUnit.kind}) - ${info.topUnit.kills} kills`),
      );
      panel.appendChild(card);
    }

    const btns = el('div', 'btns');
    const rematch = el('button', undefined, 'Rematch');
    rematch.type = 'button';
    on(rematch, 'click', () => cb.onRematch());
    const title = el('button', 'alt', 'Back to title');
    title.type = 'button';
    on(title, 'click', () => cb.onTitle());
    btns.append(rematch, title);
    panel.appendChild(btns);
    e.appendChild(panel);
  };

  return {
    showTitle,
    showHandover,
    showBattleReady,
    showResults,
    showMatchEnd,
    hide,
    dispose() {
      hide();
      style.remove();
    },
  };
}
