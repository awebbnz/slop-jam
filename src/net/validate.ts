// Checks on everything that arrives from the other device. Pure, no DOM.
// INTERFACE (director). Implementation: sub-agent task N2.
import type { MatchState, SetupDraft } from '../game/types';
import type { HeightMap, Side } from '../sim/types';
import type { NetMessage } from './protocol';

/**
 * Parse one wire message. `raw` is the result of JSON.parse (anything). Returns a NetMessage
 * rebuilt from the known fields only (unknown keys are dropped), or null if it is not a valid
 * message. Checks by field:
 *  - t: one of the NetMessage tags;
 *  - integers (v, seed, round, n, finalHash, ticks, checkpoints[], settings.setupSeconds, all
 *    draft numbers): Number.isSafeInteger and >= 0 (round >= 1); checkpoints at most 1000 entries;
 *  - strings: typeof string; name and names.A/B at most NAME_MAX chars; rules, hash and stateHash
 *    exactly HASH_LENGTH lower-case hex chars; nonce exactly NONCE_LENGTH lower-case hex chars;
 *    matchId 1..64 chars of [A-Za-z0-9-]; error.detail at most 200 chars (longer is cut, not refused);
 *    error.code one of NetErrorCode; winner 'A' | 'B' | 'draw'; stage one of Stage;
 *  - reveal.draft: parseDraft below;
 *  - sync.base: must pass deserializeMatch(JSON.stringify(base)) from src/game/match.ts (its result is used).
 */
export function parseMessage(raw: unknown): NetMessage | null {
  void raw;
  throw new Error('not implemented');
}

/**
 * Shape check of a SetupDraft from the wire; returns a clean copy (known fields only, in the
 * key order of emptyDraft / recruitAndPlace) or null.
 *  - side 'A' | 'B';
 *  - placements: at most 64 of { unitId, x, y: safe integers >= 0, stance: a Stance };
 *  - recruits: at most 64 UnitRecord objects: id safe integer >= 1, kind in UNIT_KINDS, name a
 *    string of at most 24 chars, level/xp/kills/battles safe integers >= 0, wrecked boolean,
 *    stance a Stance, upgrades an array (at most 64) of { id: string up to 40 chars, stacks: safe integer >= 1 },
 *    offer null or { level: safe integer >= 1, ids: at most 8 strings up to 40 chars };
 *  - discarded: at most 64 safe integers >= 1;
 *  - purchases: at most 64 of { unitId: safe integer >= 1, upgradeId: string up to 40 chars }.
 */
export function parseDraft(raw: unknown): SetupDraft | null {
  void raw;
  throw new Error('not implemented');
}

/**
 * Is `draft` a setup that `side` could legally have built from the round-start state `base`
 * (stage setup: base.phase 'handover')? Returns null if legal, else a short reason.
 * `map` must be generateTerrain(base.seed).
 *
 * Method: rebuild the draft with the hot-seat rules (src/game/rules.ts), so the two modes can
 * never disagree about what is legal:
 *  1. draft.side === side.
 *  2. Recruit ids (two-device rule): every recruit id is >= base.nextUnitId, odd for side A and
 *     even for side B, and distinct. Every recruit record equals a fresh recruit (level 1, xp 0,
 *     wrecked false, stance 'balanced', kills 0, battles 0, upgrades [], offer null), and has a placement.
 *  3. Start from emptyDraft(side). In the order of the received arrays:
 *     discardUnit for each discarded id; buyUpgrade for each purchase; then for each placement:
 *     recruitAndPlace (with the recruit's kind, id and name) if unitId is a recruit, else
 *     placeUnit; then setStance to the placement's stance. Any `ok: false` is illegal (the
 *     reason names the step and the SetupError).
 *  4. The rebuilt draft must equal the received one: canonicalJson of both.
 * An empty draft (no placements) is legal: the setup timer can commit one.
 */
export function validateDraft(base: MatchState, map: HeightMap, side: Side, draft: SetupDraft): string | null {
  void base;
  void map;
  void side;
  void draft;
  throw new Error('not implemented');
}
