// Debug overlay panel (UI only; Math.random is allowed here, it is not sim code).
import { UNIT_KINDS } from '../sim/types';
import type { Side, UnitKind } from '../sim/types';

export type CameraModeKind = 'setup' | 'replay';
export interface DebugState {
  readonly seed: number;
  readonly side: Side;
  readonly cameraMode: CameraModeKind;
  /** Label of the current replay camera preset (shown in Replay mode). */
  readonly replayViewLabel?: string;
  /** A battle replay is playing (the Battle button becomes Stop). */
  readonly battle: boolean;
}
export interface DebugCallbacks {
  onSeed(seed: number): void;
  onSide(side: Side): void;
  onCameraMode(mode: CameraModeKind): void;
  onReplayViewStep(step: 1 | -1): void;
  onSpawn(kind: UnitKind): void;
  onSpawnSquad(): void;
  onClearUnits(): void;
  /** Start a scripted 12 v 12 battle replay on the current seed, or stop the one playing. */
  onBattle(): void;
}
export interface DebugPanel {
  setStatus(text: string): void;
  setState(state: DebugState): void;
  dispose(): void;
}

const NAVY = '#1d2342';
const ORANGE = '#ff8a3d';
const TEAL = '#2fc4c4';
const CREAM = '#fff6dc';
const YELLOW = '#ffd23f';

const CSS = `
.dbg{position:absolute;top:10px;left:10px;width:226px;box-sizing:border-box;padding:8px 10px 10px;background:${CREAM};
border:4px solid ${NAVY};border-radius:16px;box-shadow:0 4px 0 ${NAVY};color:${NAVY};
font:700 12px/1.2 ui-rounded,"Arial Rounded MT Bold","Nunito","Trebuchet MS",system-ui,sans-serif;user-select:none;z-index:10}
.dbg h1{margin:0 0 6px;font-size:13px;letter-spacing:.04em;text-transform:uppercase}
.dbg .row{display:flex;gap:5px;margin-bottom:6px;align-items:center}
.dbg .row>*{flex:1 1 0;min-width:0}
.dbg label{flex:0 0 auto;font-size:11px}
.dbg input,.dbg select{box-sizing:border-box;height:26px;border:3px solid ${NAVY};border-radius:9px;background:#fff;color:${NAVY};font:inherit;padding:0 6px}
.dbg button{height:26px;border:3px solid ${NAVY};border-bottom-width:4px;border-radius:9px;background:${YELLOW};color:${NAVY};font:inherit;cursor:pointer;padding:0 4px}
.dbg button:hover{filter:brightness(1.08)}
.dbg button:active{transform:translateY(2px);border-bottom-width:3px}
.dbg button.on{color:#fff;text-shadow:0 1px 0 ${NAVY}}
.dbg button.sideA.on{background:${ORANGE}}
.dbg button.sideB.on{background:${TEAL}}
.dbg button.mode.on{background:#7a6cff}
.dbg button.battle{background:#ff5d73;color:#fff;text-shadow:0 1px 0 ${NAVY}}
.dbg button.off{background:#e8e2cc;color:#6a6f8c}
.dbg .status{margin:2px 0 0;font-size:11px;font-weight:600;white-space:pre-line;min-height:28px}
`;

export function createDebugPanel(root: HTMLElement, initial: DebugState, callbacks: DebugCallbacks): DebugPanel {
  const style = document.createElement('style');
  style.textContent = CSS;
  const el = document.createElement('div');
  el.className = 'dbg';
  el.innerHTML = `
    <h1>Debug</h1>
    <div class="row"><label>Seed</label><input type="number" step="1" data-id="seed"></div>
    <div class="row"><button data-id="regen">Regenerate</button><button data-id="rand">Random seed</button></div>
    <div class="row"><label>Side</label><button class="sideA" data-id="sideA">A</button><button class="sideB" data-id="sideB">B</button></div>
    <div class="row"><label>Cam</label><button class="mode" data-id="setup">Setup</button><button class="mode" data-id="replay">Replay</button></div>
    <div class="row" data-id="viewrow"><button data-id="viewprev" style="flex:0 0 34px">\u25C0</button><span data-id="viewlabel" style="text-align:center"></span><button data-id="viewnext" style="flex:0 0 34px">\u25B6</button></div>
    <div class="row"><select data-id="kind"></select><button data-id="spawn" style="flex:0 0 64px">Spawn</button></div>
    <div class="row"><button data-id="squad">Spawn squad</button><button data-id="clear">Clear units</button></div>
    <div class="row"><button data-id="battle" class="battle">Battle!</button></div>
    <div class="status" data-id="status"></div>`;
  root.appendChild(style);
  root.appendChild(el);

  const q = <T extends HTMLElement>(id: string): T => el.querySelector(`[data-id="${id}"]`) as T;
  const seedInput = q<HTMLInputElement>('seed');
  const kindSel = q<HTMLSelectElement>('kind');
  for (const k of UNIT_KINDS) {
    const o = document.createElement('option');
    o.value = k;
    o.textContent = k[0]!.toUpperCase() + k.slice(1);
    kindSel.appendChild(o);
  }
  const status = q<HTMLElement>('status');

  const parseSeed = (): number => {
    const n = Math.trunc(Number(seedInput.value));
    return Number.isFinite(n) ? n : 1;
  };
  const toggle = (b: HTMLElement, on: boolean): void => {
    b.classList.toggle('on', on);
    b.classList.toggle('off', !on);
  };

  const listeners: Array<[HTMLElement, string, EventListener]> = [];
  const on = (t: HTMLElement, type: string, fn: EventListener): void => {
    t.addEventListener(type, fn);
    listeners.push([t, type, fn]);
  };
  on(q('regen'), 'click', () => callbacks.onSeed(parseSeed()));
  on(seedInput, 'keydown', ((e: KeyboardEvent) => {
    e.stopPropagation();
    if (e.key === 'Enter') callbacks.onSeed(parseSeed());
  }) as EventListener);
  on(q('rand'), 'click', () => callbacks.onSeed(Math.floor(Math.random() * 100000) + 1));
  on(q('sideA'), 'click', () => callbacks.onSide('A'));
  on(q('sideB'), 'click', () => callbacks.onSide('B'));
  on(q('setup'), 'click', () => callbacks.onCameraMode('setup'));
  on(q('replay'), 'click', () => callbacks.onCameraMode('replay'));
  on(q('viewprev'), 'click', () => callbacks.onReplayViewStep(-1));
  on(q('viewnext'), 'click', () => callbacks.onReplayViewStep(1));
  on(q('spawn'), 'click', () => callbacks.onSpawn(kindSel.value as UnitKind));
  on(q('squad'), 'click', () => callbacks.onSpawnSquad());
  on(q('clear'), 'click', () => callbacks.onClearUnits());
  on(q('battle'), 'click', () => callbacks.onBattle());
  // Keep pointer events on the panel from reaching the camera's canvas handlers.
  on(el, 'pointerdown', ((e: Event) => e.stopPropagation()) as EventListener);
  on(el, 'wheel', ((e: Event) => e.stopPropagation()) as EventListener);

  const setState = (s: DebugState): void => {
    if (document.activeElement !== seedInput) seedInput.value = String(s.seed);
    toggle(q('sideA'), s.side === 'A');
    toggle(q('sideB'), s.side === 'B');
    toggle(q('setup'), s.cameraMode === 'setup');
    toggle(q('replay'), s.cameraMode === 'replay');
    q('viewrow').style.display = s.cameraMode === 'replay' ? '' : 'none';
    q('viewlabel').textContent = s.replayViewLabel ?? '';
    q('battle').textContent = s.battle ? 'Stop battle' : 'Battle!';
    for (const id of ['spawn', 'squad', 'clear']) (q(id) as HTMLButtonElement).disabled = s.battle;
  };
  setState(initial);
  seedInput.value = String(initial.seed);

  return {
    setStatus(text) {
      status.textContent = text;
    },
    setState,
    dispose() {
      for (const [t, type, fn] of listeners) t.removeEventListener(type, fn);
      el.remove();
      style.remove();
    },
  };
}
