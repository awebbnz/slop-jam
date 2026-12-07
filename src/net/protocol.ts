// Two-device mode: the wire protocol and its phase rules (docs/05-networking.md).
// Pure TypeScript: no DOM, no WebRTC, no Three.js. Everything a message carries is JSON.
//
// MODEL
//   The host is side A (orange), the guest is side B (teal). Both devices hold the same
//   MatchState (`base`) and advance it with the hot-seat reducer (src/game/match.ts), so the
//   rules cannot drift between the two modes. Only inputs travel: the match seed and settings,
//   each player's setup (draft) once per round, and "next" presses. Each device simulates the
//   battle itself and the two compare hashes.
//
// STAGES (per match; `base` is the shared state at the start of the stage)
//   setup   base.phase 'handover', activeSide = firstSide, drafts null. Both players set up at
//           the same time, each on their own half of their own screen.
//   battle  base.phase 'battleReady': the round is resolved (resolveNetRound). Each device plays
//           the replay and shows the results at its own pace.
//   ended   base.phase 'matchEnd'.
//
// ROUND, in order (R = base.round):
//   1. commit  { round, hash }   sent when the player presses Ready. hash = commitHash(draft, nonce).
//                                 A commit cannot be withdrawn (Ready is final, as in hot-seat).
//   2. reveal  { round, draft, nonce }  sent only once a device has sent its own commit AND holds
//                                 the peer's commit. The receiver checks the hash against the commit
//                                 and the draft against the rules (validateDraft). Either failing
//                                 is a protocol violation and ends the session.
//   3. Both devices now hold both drafts: base = resolveNetRound(base, drafts); stage = battle.
//   4. result  { round, ... }    each device's battle and state hashes. If stateHash differs the
//                                 devices have desynced: the host sends `sync` with its resolved
//                                 state and the guest adopts it (host-authoritative fallback).
//   5. next    { round }         sent when the player leaves the results. When a device has sent
//                                 and received `next` it applies the hot-seat `nextRound` action:
//                                 stage = setup (round + 1) or ended.
//   ended:  rematch (both must send it); then the host sends a new `start`.
//
// CONNECT AND RECONNECT
//   Every time the data channel opens (first pairing or a fresh pairing after a drop) both
//   devices first clear the unfinished exchange of their current stage (commit, nonce, peer
//   commit, next and rematch flags; a committed draft goes back to being editable) and send
//   `hello`. Then the host decides:
//     - the host has no match: `start` (a new match);
//     - the host has a match: `sync { matchId, stage, base }`; the guest adopts it whatever it held.
//   So after a reconnect both devices are at the start of the host's current stage: a setup is
//   committed again, a results screen is left again. Nothing hidden is lost by this: `base`
//   holds no secrets, the only private data are this round's uncommitted or unrevealed drafts.
//
// VALIDATION
//   A message is accepted only in the stage and round it belongs to; anything else is a
//   protocol violation (`error` is sent, the session stops). Exceptions: `ping`, `pong`
//   (any time, handled outside the session reducer), `leave` and `error` (any time).
import { COMBAT } from '../data/combat';
import { ECONOMY } from '../data/economy';
import { UNIT_NAMES, UNIT_TITLES } from '../data/names';
import { TERRAIN } from '../data/terrain';
import { UNITS, WEAPONS } from '../data/units';
import { EFFECTS } from '../data/effects';
import { UPGRADES } from '../data/upgrades';
import { SAVE_VERSION } from '../game/types';
import type { MatchSettings, MatchState, SetupDraft } from '../game/types';
import type { Side, Winner } from '../sim/types';
import { canonicalJson } from './canonical';
import { sha256Hex } from './sha256';

/** Bumped on any change to the messages or their rules. */
export const PROTOCOL_VERSION = 1;

export type Role = 'host' | 'guest';
export type Stage = 'setup' | 'battle' | 'ended';

export function sideOf(role: Role): Side {
  return role === 'host' ? 'A' : 'B';
}

/** What a device learned from its own run of a round (message `result`). */
export interface ResultInfo {
  /** SimResult.finalHash, ticks and winner of the battle. */
  readonly finalHash: number;
  readonly ticks: number;
  readonly winner: Winner;
  /** SimResult.checkpoints hashes in order (one per HASH_INTERVAL ticks), to locate a desync. */
  readonly checkpoints: readonly number[];
  /** stateHash(base) after the round was resolved: covers the battle input, garages, supply and XP. */
  readonly stateHash: string;
}

export type NetMessage =
  /** Both, first message on every (re)opened channel. `rules` = rulesFingerprint(). */
  | { readonly t: 'hello'; readonly v: number; readonly rules: string; readonly name: string }
  /** Host -> guest: a new match. names.A is the host. */
  | {
      readonly t: 'start';
      readonly matchId: string;
      readonly seed: number;
      readonly settings: MatchSettings;
      readonly names: Readonly<Record<Side, string>>;
    }
  /** Host -> guest: adopt this state. On a (re)connect, or in stage battle after a desync. */
  | { readonly t: 'sync'; readonly matchId: string; readonly stage: Stage; readonly base: MatchState }
  | { readonly t: 'commit'; readonly round: number; readonly hash: string }
  | { readonly t: 'reveal'; readonly round: number; readonly draft: SetupDraft; readonly nonce: string }
  | ({ readonly t: 'result'; readonly round: number } & ResultInfo)
  | { readonly t: 'next'; readonly round: number }
  | { readonly t: 'rematch' }
  | { readonly t: 'leave' }
  | { readonly t: 'ping'; readonly n: number }
  | { readonly t: 'pong'; readonly n: number }
  /** A protocol violation or a version mismatch seen by the sender; the session is over. */
  | { readonly t: 'error'; readonly code: NetErrorCode; readonly detail: string };

export type NetErrorCode =
  /** hello.v differs. */
  | 'version'
  /** hello.rules differs: the devices run different builds of the game. */
  | 'rules'
  /** A message that is not valid JSON of a known shape. */
  | 'malformed'
  /** A known message in the wrong stage, round or order, or from the wrong role. */
  | 'unexpected'
  /** reveal does not hash to the commit. */
  | 'bad-reveal'
  /** The revealed draft breaks the rules. */
  | 'illegal-draft'
  /** A sync that cannot be adopted. */
  | 'bad-sync';

/** Longest nonce and hash strings accepted (hex). */
export const NONCE_LENGTH = 32;
export const HASH_LENGTH = 64;
/** Longest nickname on the wire (newMatch trims to 16 anyway). */
export const NAME_MAX = 16;

/** hash of a commit: sha256Hex(canonicalJson({ draft, nonce })). */
export function commitHash(draft: SetupDraft, nonce: string): string {
  return sha256Hex(canonicalJson({ draft, nonce }));
}

/**
 * Optional MatchState fields that are render only (visual v2: `propsDestroyed`, the landscape
 * props each device derives from its own battle events). They are never hashed and never sent.
 */
export const RENDER_ONLY_MATCH_FIELDS: readonly string[] = ['propsDestroyed'];

/** The state both devices must agree on: the MatchState without its render-only fields. */
export function sharedState(state: MatchState): MatchState {
  if (!RENDER_ONLY_MATCH_FIELDS.some((k) => k in state)) return state;
  const copy: Record<string, unknown> = { ...state };
  for (const k of RENDER_ONLY_MATCH_FIELDS) delete copy[k];
  return copy as unknown as MatchState;
}

/** Hash of the shared part of a MatchState (sha256Hex of the canonical JSON of sharedState). */
export function stateHash(state: MatchState): string {
  return sha256Hex(canonicalJson(sharedState(state)));
}

let fingerprint: string | null = null;
/**
 * Hash of every data table the rules read (functions are skipped by canonicalJson), plus the
 * save and protocol versions. Two devices with different fingerprints would desync, so `hello`
 * refuses them.
 */
export function rulesFingerprint(): string {
  if (fingerprint === null) {
    fingerprint = sha256Hex(
      canonicalJson({ PROTOCOL_VERSION, SAVE_VERSION, COMBAT, ECONOMY, TERRAIN, UNITS, WEAPONS, EFFECTS, UPGRADES, UNIT_NAMES, UNIT_TITLES }),
    );
  }
  return fingerprint;
}
