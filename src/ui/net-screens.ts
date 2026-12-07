// Two-device mode screens: the pairing wizard, "waiting for the other player" cards, notices
// and the connection chip. Dumb DOM views in the style of src/ui/screens.ts: they render what
// they are given and report through callbacks. No WebRTC here: the app passes functions in.
import type { Role } from '../net/protocol';
import { JOIN_HASH } from '../net/sdp-codec';
import { drawQr, startQrScanner, type QrScanner } from './qr';

export interface PairingOptions {
  readonly role: Role;
  /** Nickname to prefill. */
  readonly name: string;
  /** Guest only: an offer code that came with a join link; the wizard starts at "show the answer". */
  readonly offerCode: string | null;
  /** True when re-pairing a match in progress (changes the heading only). */
  readonly resume: boolean;
  /** `${joinUrlBase}${code}` is the join link the host's QR code holds (ends with JOIN_HASH). */
  readonly joinUrlBase: string;
}

export interface PairingCallbacks {
  /** Host: make the offer code (called once when the wizard opens). */
  createOffer(): Promise<string>;
  /** Host: the guest's answer was scanned or pasted. Rejects with a readable Error if it is bad. */
  acceptAnswer(code: string): Promise<void>;
  /** Guest: the host's offer was scanned, pasted or came with the link. Resolves to the answer code. */
  acceptOffer(code: string): Promise<string>;
  /** The nickname field changed (trimmed, at most 16 chars). */
  onName(name: string): void;
  /** Back button or Esc. */
  onCancel(): void;
}

export interface NoticeButton {
  readonly label: string;
  readonly primary?: boolean;
  onClick(): void;
}

export interface NetScreens {
  /**
   * Full-screen pairing wizard (hides any other net screen).
   * Host: nickname field; step 1 "Show this to the other device": the QR of the join link, the
   *   link in a read-only field with Copy link, the bare code with Copy code; step 2 "Then
   *   scan their answer": Scan with camera, or a paste field with Connect. A status line shows
   *   progress and errors ("Connecting...", the Error message of a rejected acceptAnswer).
   * Guest: nickname field; step 1 (skipped when offerCode is given): Scan with camera, or a
   *   paste field with Join; step 2 "Show this to the host": the QR of the answer code, the code
   *   with Copy code, and the status "Waiting for the host to scan it...".
   * The app calls hide() when the channel opens.
   * Test hooks (data-net attributes): "name" (input), "code" (the read-only field holding this
   * device's bare code), "paste" (the input for the other device's code), "go" (Connect / Join),
   * "scan" (the camera button), "status" (the status line), "cancel".
   */
  showPairing(opts: PairingOptions, cb: PairingCallbacks): void;
  /** A small centred card over the board with a spinner: e.g. "Waiting for Bob", "They are still setting up". */
  showWaiting(title: string, detail?: string): void;
  /** A centred card with a heading, text and buttons (connection lost, opponent left, errors). */
  showNotice(title: string, text: string, buttons: readonly NoticeButton[]): void;
  /** Hide the wizard, waiting card or notice (not the chip). Stops a running camera. */
  hide(): void;
  /**
   * The connection chip, top centre below the top bar area (data-net="chip"): null hides it.
   * state 'ok' green dot, 'weak' yellow dot (no answer for a few seconds), 'down' red dot.
   */
  setChip(chip: { readonly text: string; readonly state: 'ok' | 'weak' | 'down' } | null): void;
  /** True while the wizard, a waiting card or a notice is shown. */
  readonly visible: boolean;
  dispose(): void;
}

const NAVY = '#1d2342';
const CREAM = '#fff6dc';
const YELLOW = '#ffd23f';

/** Longest nickname the wizard accepts. */
export const MAX_NAME_LENGTH = 16;
/** Pixel size the wizard asks drawQr for. */
const QR_PX = 244;

/**
 * Pure: turn pasted or scanned text into a bare code. Trims, drops everything up to and
 * including a join link's "#j=" and removes any whitespace inside (a code wrapped over lines).
 */
export function normalizeCode(text: string): string {
  let t = text.trim();
  const i = t.indexOf(JOIN_HASH);
  if (i >= 0) t = t.slice(i + JOIN_HASH.length);
  return t.replace(/\s+/g, '');
}

/** Pure: a nickname as the wizard reports it: trimmed, at most 16 characters. */
export function clampName(text: string): string {
  return text.trim().slice(0, MAX_NAME_LENGTH);
}

/** Pure: the join link the host's QR holds. */
export function joinLink(joinUrlBase: string, code: string): string {
  return `${joinUrlBase}${code}`;
}

const CSS = `
.nscr{position:absolute;inset:0;z-index:55;pointer-events:auto;display:flex;align-items:center;justify-content:center;box-sizing:border-box;color:${NAVY};
font:700 14px/1.25 ui-rounded,"Arial Rounded MT Bold","Nunito","Trebuchet MS",system-ui,sans-serif;user-select:none;overflow:hidden}
.nscr *{box-sizing:border-box}
.nscr.sky{background:linear-gradient(#8fd3f4,#fff6dc)}
.nscr.dim{background:rgba(29,35,66,.6)}
.nscr .panel{background:${CREAM};border:4px solid ${NAVY};border-radius:18px;box-shadow:0 4px 0 ${NAVY};padding:16px 20px}
.nscr button{border:3px solid ${NAVY};border-bottom-width:6px;border-radius:12px;background:${YELLOW};color:${NAVY};font:inherit;font-size:15px;padding:6px 14px;cursor:pointer;white-space:nowrap}
.nscr button:hover{filter:brightness(1.08)}
.nscr button:active{transform:translateY(2px);border-bottom-width:4px}
.nscr button.alt{background:#fff}
.nscr button.big{font-size:20px;padding:10px 24px}
.nscr button:disabled{opacity:.5;cursor:default;filter:none;transform:none}
.nscr input{font:inherit;font-size:15px;color:${NAVY};border:3px solid ${NAVY};border-radius:10px;padding:5px 9px;background:#fff;min-width:0;user-select:text}
.nscr input[readonly]{font-family:ui-monospace,"SFMono-Regular",Menlo,Consolas,monospace;font-size:12px;font-weight:600;background:#fffdf3;text-overflow:ellipsis}
.nscr .wiz{width:min(760px,calc(100% - 24px));max-height:calc(100% - 16px);display:flex;flex-direction:column;gap:10px}
.nscr .wiz.one{width:min(400px,calc(100% - 24px))}
.nscr .wiz h2{margin:0;font-size:28px;line-height:1.1;text-align:center;text-shadow:0 3px 0 ${YELLOW}}
.nscr .namerow{display:flex;align-items:center;gap:10px;justify-content:center}
.nscr .namerow input{width:220px}
.nscr .steps{display:flex;gap:16px;align-items:stretch}
.nscr .step{flex:1 1 0;min-width:0;display:flex;flex-direction:column;align-items:center;gap:8px;border:3px solid ${NAVY};border-radius:14px;background:#fff;padding:10px 12px}
.nscr .step.dimmed{opacity:.55}
.nscr .step h3{margin:0;font-size:16px;text-align:center}
.nscr .qrbox{width:${QR_PX}px;height:${QR_PX}px;max-width:100%;display:flex;align-items:center;justify-content:center;background:#fff;border:2px solid rgba(29,35,66,.25);border-radius:8px;overflow:hidden;text-align:center;font-size:13px;opacity:.9}
.nscr .qrbox canvas{display:block;max-width:100%;height:auto}
.nscr .fieldrow{display:flex;gap:6px;width:100%;align-items:center}
.nscr .fieldrow input{flex:1 1 auto}
.nscr .fieldrow button{flex:0 0 auto;padding:4px 10px;font-size:13px}
.nscr .lbl{align-self:flex-start;font-size:11px;opacity:.7;margin-bottom:-4px}
.nscr .cam{width:100%;height:180px;border:3px solid ${NAVY};border-radius:12px;overflow:hidden;background:#000;display:none}
.nscr .cam.on{display:block}
.nscr .cam video{width:100%;height:100%;object-fit:cover;display:block}
.nscr .status{min-height:20px;text-align:center;font-size:14px}
.nscr .status.err{color:#c0262d}
.nscr .foot{display:flex;justify-content:center}
.nscr .card{width:min(420px,calc(100% - 24px));display:flex;flex-direction:column;align-items:center;gap:10px;text-align:center;padding:20px 26px}
.nscr .card h2{margin:0;font-size:26px;line-height:1.15}
.nscr .card .text{font-size:15px;font-weight:600;opacity:.85;white-space:pre-line}
.nscr .card .btns{display:flex;gap:12px;flex-wrap:wrap;justify-content:center;margin-top:6px}
.nscr .spin{width:36px;height:36px;border-radius:50%;border:5px solid rgba(29,35,66,.2);border-top-color:${NAVY};animation:nscrspin .9s linear infinite}
@keyframes nscrspin{to{transform:rotate(360deg)}}
.nscr-chip{position:absolute;top:78px;left:50%;transform:translateX(-50%);z-index:61;pointer-events:none;display:flex;align-items:center;gap:8px;
background:${CREAM};border:3px solid ${NAVY};border-radius:999px;padding:3px 14px 3px 10px;color:${NAVY};white-space:nowrap;
font:700 13px/1.25 ui-rounded,"Arial Rounded MT Bold","Nunito","Trebuchet MS",system-ui,sans-serif;box-shadow:0 2px 0 ${NAVY}}
.nscr-chip .dot{width:12px;height:12px;border-radius:50%;border:2px solid ${NAVY};background:#3ecf6a}
.nscr-chip.weak .dot{background:${YELLOW}}
.nscr-chip.down .dot{background:#e0343b}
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

function button(label: string, cls: string | undefined, net?: string): HTMLButtonElement {
  const b = el('button', cls, label);
  b.type = 'button';
  if (net) b.dataset.net = net;
  return b;
}

function isTypingTarget(t: EventTarget | null): boolean {
  const e = t as HTMLElement | null;
  if (!e || typeof e.tagName !== 'string') return false;
  const tag = e.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.isContentEditable === true;
}

function errMessage(e: unknown): string {
  return e instanceof Error && e.message !== '' ? e.message : 'Something went wrong';
}

export function createNetScreens(root: HTMLElement): NetScreens {
  const style = document.createElement('style');
  style.textContent = CSS;
  root.appendChild(style);

  let current: HTMLElement | null = null;
  let chipEl: HTMLElement | null = null;
  let listeners: Array<[EventTarget, string, EventListener]> = [];
  let timers: Array<ReturnType<typeof setTimeout>> = [];
  let scanner: QrScanner | null = null;
  /** Bumped by every hide(), so async work started by an older screen is ignored. */
  let generation = 0;
  let disposed = false;

  const on = (t: EventTarget, type: string, fn: EventListener): void => {
    t.addEventListener(type, fn);
    listeners.push([t, type, fn]);
  };
  const later = (fn: () => void, ms: number): void => {
    const id = setTimeout(() => {
      timers = timers.filter((x) => x !== id);
      fn();
    }, ms);
    timers.push(id);
  };

  const stopScanner = (): void => {
    if (scanner) {
      scanner.stop();
      scanner = null;
    }
  };

  const hide = (): void => {
    generation++;
    stopScanner();
    for (const [t, type, fn] of listeners) t.removeEventListener(type, fn);
    listeners = [];
    for (const id of timers) clearTimeout(id);
    timers = [];
    if (current) {
      current.remove();
      current = null;
    }
  };

  const mount = (cls: string): HTMLElement => {
    hide();
    const e = el('div', `nscr ${cls}`);
    // Keep pointer input from reaching a camera canvas underneath.
    on(e, 'pointerdown', ((ev: Event) => ev.stopPropagation()) as EventListener);
    on(e, 'wheel', ((ev: Event) => ev.stopPropagation()) as EventListener);
    root.appendChild(e);
    current = e;
    return e;
  };

  /** A read-only field showing `value`, selecting everything on click. */
  const codeField = (value: string, net?: string): HTMLInputElement => {
    const input = el('input');
    input.type = 'text';
    input.readOnly = true;
    input.value = value;
    input.spellcheck = false;
    if (net) input.dataset.net = net;
    on(input, 'click', () => input.select());
    on(input, 'focus', () => input.select());
    return input;
  };

  /** A Copy button for `field`: clipboard when available, and "Copied" for a moment. */
  const copyButton = (label: string, field: HTMLInputElement): HTMLButtonElement => {
    const b = button(label, 'alt');
    on(b, 'click', () => {
      field.select();
      const text = field.value;
      if (text === '') return;
      const done = (): void => {
        b.textContent = 'Copied';
        later(() => {
          b.textContent = label;
        }, 1500);
      };
      // The clipboard API needs a secure page; fall back to the old copy command (the field is selected).
      const legacy = (): void => {
        try {
          if (document.execCommand('copy')) done();
        } catch {
          /* the text stays selected for Ctrl+C */
        }
      };
      if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        navigator.clipboard.writeText(text).then(done, legacy);
      } else {
        legacy();
      }
    });
    return b;
  };

  const showPairing = (opts: PairingOptions, cb: PairingCallbacks): void => {
    const e = mount('sky');
    const gen = generation;
    const alive = (): boolean => gen === generation && !disposed;
    const host = opts.role === 'host';
    const skipStep1 = !host && opts.offerCode !== null;

    const wiz = el('div', skipStep1 ? 'panel wiz one' : 'panel wiz');
    wiz.appendChild(
      el('h2', undefined, opts.resume ? 'Reconnect the two devices' : host ? 'Host a game' : 'Join a game'),
    );

    const nameRow = el('div', 'namerow');
    nameRow.appendChild(el('span', undefined, 'Your name'));
    const nameInput = el('input');
    nameInput.type = 'text';
    nameInput.maxLength = MAX_NAME_LENGTH;
    nameInput.value = opts.name;
    nameInput.dataset.net = 'name';
    nameInput.setAttribute('aria-label', 'Your nickname');
    on(nameInput, 'input', () => cb.onName(clampName(nameInput.value)));
    nameRow.appendChild(nameInput);
    wiz.appendChild(nameRow);

    const status = el('div', 'status');
    status.dataset.net = 'status';
    const setStatus = (text: string, isErr = false): void => {
      status.textContent = text;
      status.className = isErr ? 'status err' : 'status';
    };

    // The step that takes the other device's code: camera or paste.
    const scanButtonLabel = 'Scan with camera';
    let scanBtn: HTMLButtonElement | null = null;
    let pasteInput: HTMLInputElement | null = null;
    let goBtn: HTMLButtonElement | null = null;
    let camBox: HTMLElement | null = null;
    let busy = false;
    let accepted = false;
    /** Host: false until its offer exists (an answer cannot be used before that). */
    let ready = !host;

    /** Try one pasted or scanned text. Resolves true when it was accepted. */
    let accept: (code: string) => Promise<boolean> = () => Promise.resolve(false);

    const inputStep = (title: string, goLabel: string): HTMLElement => {
      const step = el('div', 'step');
      step.appendChild(el('h3', undefined, title));
      scanBtn = button(scanButtonLabel, undefined, 'scan');
      camBox = el('div', 'cam');
      pasteInput = el('input');
      pasteInput.type = 'text';
      pasteInput.placeholder = 'Or paste the code here';
      pasteInput.dataset.net = 'paste';
      pasteInput.autocomplete = 'off';
      pasteInput.spellcheck = false;
      pasteInput.style.width = '100%';
      goBtn = button(goLabel, 'big', 'go');
      const row = el('div', 'fieldrow');
      row.append(pasteInput);
      step.append(scanBtn, camBox, row, goBtn);
      return step;
    };

    const tryText = async (text: string, fromScan: boolean): Promise<void> => {
      if (busy || accepted || !ready || !alive()) return;
      const code = normalizeCode(text);
      if (code === '') {
        if (!fromScan) setStatus('Paste the code first', true);
        return;
      }
      busy = true;
      if (goBtn) goBtn.disabled = true;
      try {
        const ok = await accept(code);
        if (!alive()) return;
        if (ok) {
          accepted = true;
          stopScanner();
          camBox?.classList.remove('on');
          if (scanBtn) scanBtn.textContent = scanButtonLabel;
        }
      } finally {
        busy = false;
        if (goBtn && alive()) goBtn.disabled = !ready;
      }
    };

    const wireInputs = (): void => {
      if (!scanBtn || !pasteInput || !goBtn || !camBox) return;
      const sb = scanBtn;
      const pi = pasteInput;
      const gb = goBtn;
      const cam = camBox;
      let starting = false;
      on(gb, 'click', () => void tryText(pi.value, false));
      on(pi, 'keydown', ((ev: KeyboardEvent) => {
        if (ev.key === 'Enter') {
          ev.preventDefault();
          gb.click();
        }
      }) as EventListener);
      on(sb, 'click', () => {
        if (scanner || starting) {
          stopScanner();
          cam.classList.remove('on');
          sb.textContent = scanButtonLabel;
          return;
        }
        starting = true;
        sb.textContent = 'Stop camera';
        cam.classList.add('on');
        const myGen = generation;
        startQrScanner(cam, (text) => void tryText(text, true)).then(
          (s) => {
            starting = false;
            if (myGen !== generation || disposed || accepted) {
              s.stop();
              return;
            }
            scanner = s;
            setStatus('Point the camera at the other device\'s QR code');
          },
          (err: unknown) => {
            starting = false;
            if (myGen !== generation) return;
            cam.classList.remove('on');
            sb.textContent = scanButtonLabel;
            setStatus(errMessage(err), true);
          },
        );
      });
    };

    // The step that shows this device's code.
    let qrBox: HTMLElement | null = null;
    let codeInput: HTMLInputElement | null = null;
    let linkInput: HTMLInputElement | null = null;
    let showStep: HTMLElement | null = null;

    const showCodeStep = (title: string): HTMLElement => {
      const step = el('div', 'step');
      step.appendChild(el('h3', undefined, title));
      qrBox = el('div', 'qrbox', 'Getting ready...');
      step.appendChild(qrBox);
      if (host) {
        linkInput = codeField('');
        linkInput.placeholder = 'Join link';
        const row = el('div', 'fieldrow');
        row.append(linkInput, copyButton('Copy link', linkInput));
        step.append(el('div', 'lbl', 'Join link'), row);
      }
      codeInput = codeField('', 'code');
      codeInput.placeholder = 'Getting ready...';
      const row2 = el('div', 'fieldrow');
      row2.append(codeInput, copyButton('Copy code', codeInput));
      step.append(el('div', 'lbl', 'Code'), row2);
      return step;
    };

    /** Fill the code step once the code exists. */
    const fillCode = async (code: string): Promise<void> => {
      if (!qrBox || !codeInput) return;
      codeInput.value = code;
      if (linkInput) linkInput.value = joinLink(opts.joinUrlBase, code);
      const qrText = host ? joinLink(opts.joinUrlBase, code) : code;
      try {
        const canvas = await drawQr(qrText, QR_PX);
        if (!alive() || !qrBox) return;
        qrBox.textContent = '';
        qrBox.appendChild(canvas);
      } catch {
        if (alive() && qrBox) qrBox.textContent = 'Could not draw the QR code. Use the code below.';
      }
    };

    const steps = el('div', 'steps');
    if (host) {
      const s1 = showCodeStep('1. Show this to the other device');
      const s2 = inputStep('2. Then scan their answer', 'Connect');
      steps.append(s1, s2);
      showStep = s1;
      accept = async (code) => {
        setStatus('Connecting...');
        try {
          await cb.acceptAnswer(code);
          if (alive()) setStatus('Connecting...');
          return true;
        } catch (err) {
          if (alive()) setStatus(errMessage(err), true);
          return false;
        }
      };
      setStatus('Getting ready...');
      cb.createOffer().then(
        (code) => {
          if (!alive()) return;
          ready = true;
          if (goBtn) goBtn.disabled = false;
          if (scanBtn) scanBtn.disabled = false;
          setStatus('Ready: let the other device scan or paste this code');
          void fillCode(code);
        },
        (err: unknown) => {
          if (alive()) setStatus(errMessage(err), true);
        },
      );
    } else {
      let s1: HTMLElement | null = null;
      if (!skipStep1) {
        s1 = inputStep('1. Scan or paste the host\'s code', 'Join');
        steps.appendChild(s1);
      }
      const s2 = showCodeStep(skipStep1 ? 'Show this to the host' : '2. Show this to the host');
      if (!skipStep1) s2.classList.add('dimmed');
      steps.appendChild(s2);
      showStep = s2;
      if (!skipStep1 && qrBox) (qrBox as HTMLElement).textContent = 'Appears after step 1';
      if (!skipStep1 && codeInput) (codeInput as HTMLInputElement).placeholder = '';
      const getAnswer = async (code: string): Promise<boolean> => {
        setStatus('Getting ready...');
        try {
          const answer = await cb.acceptOffer(code);
          if (!alive()) return false;
          showStep?.classList.remove('dimmed');
          void fillCode(answer);
          setStatus('Waiting for the host to scan it...');
          return true;
        } catch (err) {
          if (alive()) setStatus(errMessage(err), true);
          return false;
        }
      };
      accept = getAnswer;
      if (skipStep1 && opts.offerCode !== null) {
        setStatus('Getting ready...');
        void getAnswer(opts.offerCode);
      } else {
        setStatus('Scan or paste the host\'s code');
      }
    }
    wireInputs();
    if (!ready) {
      if (goBtn) (goBtn as HTMLButtonElement).disabled = true;
      if (scanBtn) (scanBtn as HTMLButtonElement).disabled = true;
    }

    wiz.append(steps, status);
    const foot = el('div', 'foot');
    const cancel = button('Back', 'alt', 'cancel');
    on(cancel, 'click', () => cb.onCancel());
    foot.appendChild(cancel);
    wiz.appendChild(foot);
    e.appendChild(wiz);

    on(window, 'keydown', ((ev: KeyboardEvent) => {
      if (ev.key !== 'Escape' || isTypingTarget(ev.target)) return;
      ev.preventDefault();
      cb.onCancel();
    }) as EventListener);
  };

  const showWaiting = (title: string, detail?: string): void => {
    const e = mount('dim');
    const card = el('div', 'panel card');
    card.dataset.net = 'waiting';
    card.append(el('div', 'spin'), el('h2', undefined, title));
    if (detail) card.appendChild(el('div', 'text', detail));
    e.appendChild(card);
  };

  const showNotice = (title: string, text: string, buttons: readonly NoticeButton[]): void => {
    const e = mount('dim');
    const card = el('div', 'panel card');
    card.dataset.net = 'notice';
    card.append(el('h2', undefined, title), el('div', 'text', text));
    const row = el('div', 'btns');
    for (const b of buttons) {
      const btn = button(b.label, b.primary ? 'big' : 'alt');
      on(btn, 'click', () => b.onClick());
      row.appendChild(btn);
    }
    card.appendChild(row);
    e.appendChild(card);
  };

  const setChip = (chip: { readonly text: string; readonly state: 'ok' | 'weak' | 'down' } | null): void => {
    if (disposed) return;
    if (chip === null) {
      chipEl?.remove();
      chipEl = null;
      return;
    }
    if (!chipEl) {
      chipEl = el('div', 'nscr-chip');
      chipEl.dataset.net = 'chip';
      chipEl.append(el('span', 'dot'), el('span', 'txt'));
      root.appendChild(chipEl);
    }
    chipEl.className = `nscr-chip ${chip.state}`;
    const txt = chipEl.querySelector('.txt');
    if (txt) txt.textContent = chip.text;
  };

  return {
    showPairing,
    showWaiting,
    showNotice,
    hide,
    setChip,
    get visible(): boolean {
      return current !== null;
    },
    dispose(): void {
      hide();
      disposed = true;
      chipEl?.remove();
      chipEl = null;
      style.remove();
    },
  };
}
