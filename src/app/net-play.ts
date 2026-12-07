// Two-device play: owns the WebRTC link and the session state machine (src/net/session.ts),
// answers pings, and keeps a snapshot in sessionStorage so a reload or a dropped connection can
// be re-paired. Browser side; the rules live in src/net/.
import type { SetupDraft } from '../game/types';
import type { Side } from '../sim/types';
import { sideOf } from '../net/protocol';
import type { NetMessage, Role } from '../net/protocol';
import { createSession, restoreSession, serializeSession, sessionStep } from '../net/session';
import type { SessionInput, SessionState, StartParams } from '../net/session';
import { createGuestLink, createHostLink } from '../net/transport';
import type { HostLink, Link, LinkHandlers } from '../net/transport';

const SNAPSHOT_KEY = 'tiny-tanks-tactics.net';
/** A ping goes out this often while the link is open. */
const PING_MS = 2000;
/** Nothing heard for this long: the link is shown as weak. */
const WEAK_MS = 7000;

export type Liveness = 'ok' | 'weak';

export interface NetSnapshot {
  readonly session: SessionState;
  /** The setup being edited when the snapshot was taken (not yet committed), or null. */
  readonly draft: SetupDraft | null;
}

export interface NetPlayOptions {
  readonly role: Role;
  readonly name: string;
  /** Host: the first match to start. */
  readonly firstMatch: StartParams | null;
  /** A session restored from loadNetSnapshot (re-pairing a match in progress). */
  readonly restored: SessionState | null;
  /** Called after every change of the session state or the liveness. */
  onChange(): void;
}

export interface NetPlay {
  readonly role: Role;
  readonly side: Side;
  state(): SessionState;
  liveness(): Liveness;
  /** Change my nickname; only before the link opens. */
  setName(name: string): void;
  // Pairing (see src/ui/net-screens.ts PairingCallbacks).
  createOffer(): Promise<string>;
  acceptAnswer(code: string): Promise<void>;
  acceptOffer(code: string): Promise<string>;
  /** Local intents. Each returns null if accepted, else why not. */
  commit(draft: SetupDraft): string | null;
  next(): string | null;
  rematch(seed: number): string | null;
  /** Tell the peer and close. */
  leave(): void;
  /** Save the snapshot (with the setup in progress). */
  save(draft: SetupDraft | null): void;
  dispose(): void;
}

function randomHex(bytes: number): string {
  const a = new Uint8Array(bytes);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function newMatchId(): string {
  return randomHex(8);
}

export function loadNetSnapshot(): NetSnapshot | null {
  try {
    const o = JSON.parse(sessionStorage.getItem(SNAPSHOT_KEY) ?? 'null') as { session?: unknown; draft?: unknown } | null;
    if (!o || typeof o.session !== 'string') return null;
    const session = restoreSession(o.session);
    if (!session || !session.match) return null;
    return { session, draft: (o.draft as SetupDraft | null) ?? null };
  } catch {
    return null;
  }
}

export function clearNetSnapshot(): void {
  try {
    sessionStorage.removeItem(SNAPSHOT_KEY);
  } catch {
    /* ignore */
  }
}

export function createNetPlay(opts: NetPlayOptions): NetPlay {
  let state: SessionState = opts.restored ?? createSession(opts.role, opts.name, opts.firstMatch);
  if (opts.restored) state = { ...state, name: opts.name };
  let link: Link | null = null;
  let hostLink: HostLink | null = null;
  let linkOpen = false;
  let pingTimer: ReturnType<typeof setInterval> | null = null;
  let pingN = 0;
  let lastHeard = 0;
  let live: Liveness = 'ok';
  let disposed = false;

  const sendMsg = (msg: NetMessage): void => {
    if (link && linkOpen) link.send(JSON.stringify(msg));
  };

  const step = (input: SessionInput): string | null => {
    const r = sessionStep(state, input);
    state = r.state;
    for (const m of r.send) sendMsg(m);
    if (!disposed) opts.onChange();
    return r.refused ?? null;
  };

  const stopPings = (): void => {
    if (pingTimer !== null) clearInterval(pingTimer);
    pingTimer = null;
  };

  const dropLink = (): void => {
    stopPings();
    linkOpen = false;
    const l = link;
    link = null;
    hostLink = null;
    l?.close();
  };

  /** Handlers bound to one link: a link that has been replaced can no longer touch the session. */
  const handlersFor = (ref: { link: Link | null }): LinkHandlers => {
    const current = (): boolean => ref.link !== null && ref.link === link;
    return {
      onOpen() {
        if (!current()) return;
        linkOpen = true;
        lastHeard = performance.now();
        live = 'ok';
        stopPings();
        pingTimer = setInterval(() => {
          sendMsg({ t: 'ping', n: pingN++ });
          const now: Liveness = performance.now() - lastHeard > WEAK_MS ? 'weak' : 'ok';
          if (now !== live) {
            live = now;
            opts.onChange();
          }
        }, PING_MS);
        step({ type: 'open' });
      },
      onMessage(text) {
        if (!current()) return;
        lastHeard = performance.now();
        let raw: unknown;
        try {
          raw = JSON.parse(text);
        } catch {
          raw = undefined;
        }
        const t = (raw as { t?: unknown } | null | undefined)?.t;
        if (t === 'ping') {
          const n = (raw as { n?: unknown }).n;
          if (typeof n === 'number' && Number.isSafeInteger(n)) sendMsg({ t: 'pong', n });
          return;
        }
        if (t === 'pong') {
          if (live !== 'ok') {
            live = 'ok';
            opts.onChange();
          }
          return;
        }
        step({ type: 'message', raw });
      },
      onClose() {
        if (!current()) return;
        dropLink();
        step({ type: 'close' });
      },
    };
  };

  return {
    role: opts.role,
    side: sideOf(opts.role),
    state: () => state,
    liveness: () => live,
    setName(name) {
      if (state.link === 'down') state = { ...state, name };
    },
    async createOffer() {
      dropLink();
      if (state.link !== 'down') step({ type: 'close' });
      const ref: { link: Link | null } = { link: null };
      const pending = createHostLink(handlersFor(ref));
      const l = await pending;
      if (disposed) {
        l.close();
        throw new Error('cancelled');
      }
      ref.link = l;
      link = l;
      hostLink = l;
      return l.code;
    },
    async acceptAnswer(code) {
      if (!hostLink) throw new Error('No offer yet');
      await hostLink.acceptAnswer(code);
    },
    async acceptOffer(code) {
      dropLink();
      if (state.link !== 'down') step({ type: 'close' });
      const ref: { link: Link | null } = { link: null };
      // The channel cannot open before the host has the answer, so `ref` is set in time.
      const l = await createGuestLink(code, handlersFor(ref));
      if (disposed) {
        l.close();
        throw new Error('cancelled');
      }
      ref.link = l;
      link = l;
      return l.code;
    },
    commit: (draft) => step({ type: 'commit', draft, nonce: randomHex(16) }),
    next: () => step({ type: 'next' }),
    rematch: (seed) => step({ type: 'rematch', seed, matchId: newMatchId() }),
    leave() {
      step({ type: 'leave' });
      dropLink();
    },
    save(draft) {
      try {
        if (state.match) sessionStorage.setItem(SNAPSHOT_KEY, JSON.stringify({ session: serializeSession(state), draft }));
      } catch {
        /* storage full or disabled: the match still runs */
      }
    },
    dispose() {
      disposed = true;
      dropLink();
    },
  };
}
