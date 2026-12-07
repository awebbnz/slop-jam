// Checks on everything that arrives from the other device. Pure, no DOM.
// INTERFACE (director). Implementation: sub-agent task N2.
import { deserializeMatch } from '../game/match';
import { buyUpgrade, discardUnit, emptyDraft, placeUnit, recruitAndPlace, setStance } from '../game/rules';
import type { SetupContext } from '../game/rules';
import type { MatchState, Placement, Purchase, SetupDraft, UnitRecord, UpgradeOffer } from '../game/types';
import type { EffectRef, HeightMap, Side, Stance, UnitKind, Winner } from '../sim/types';
import { UNIT_KINDS } from '../sim/types';
import { canonicalJson } from './canonical';
import { HASH_LENGTH, NAME_MAX, NONCE_LENGTH } from './protocol';
import type { NetErrorCode, NetMessage, Stage } from './protocol';

const STANCES: readonly Stance[] = ['aggressive', 'balanced', 'defensive'];
const STAGES: readonly Stage[] = ['setup', 'battle', 'ended'];
const ERROR_CODES: readonly NetErrorCode[] = ['version', 'rules', 'malformed', 'unexpected', 'bad-reveal', 'illegal-draft', 'bad-sync'];
const WINNERS: readonly Winner[] = ['A', 'B', 'draw'];
const MAX_DETAIL = 200;
const MAX_LIST = 64;

type Obj = Record<string, unknown>;

function isObj(v: unknown): v is Obj {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Safe integer >= min. */
function isInt(v: unknown, min = 0): v is number {
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= min;
}

function isStr(v: unknown, maxLen: number): v is string {
  return typeof v === 'string' && v.length <= maxLen;
}

function isHex(v: unknown, len: number): v is string {
  return typeof v === 'string' && v.length === len && /^[0-9a-f]+$/.test(v);
}

function isStance(v: unknown): v is Stance {
  return typeof v === 'string' && (STANCES as readonly string[]).includes(v);
}

function isSide(v: unknown): v is Side {
  return v === 'A' || v === 'B';
}

function parsePlacement(raw: unknown): Placement | null {
  if (!isObj(raw)) return null;
  const { unitId, x, y, stance } = raw;
  if (!isInt(unitId) || !isInt(x) || !isInt(y) || !isStance(stance)) return null;
  return { unitId, x, y, stance };
}

function parseEffect(raw: unknown): EffectRef | null {
  if (!isObj(raw)) return null;
  const { id, stacks } = raw;
  if (!isStr(id, 40) || !isInt(stacks, 1)) return null;
  return { id, stacks };
}

function parseOffer(raw: unknown): UpgradeOffer | null | undefined {
  if (raw === null) return null;
  if (!isObj(raw)) return undefined;
  const { level, ids } = raw;
  if (!isInt(level, 1) || !Array.isArray(ids) || ids.length > 8) return undefined;
  const out: string[] = [];
  for (const id of ids) {
    if (!isStr(id, 40)) return undefined;
    out.push(id);
  }
  return { level, ids: out };
}

function parseRecruit(raw: unknown): UnitRecord | null {
  if (!isObj(raw)) return null;
  const { id, kind, name, level, xp, wrecked, stance, kills, battles, upgrades, offer } = raw;
  if (!isInt(id, 1)) return null;
  if (typeof kind !== 'string' || !(UNIT_KINDS as readonly string[]).includes(kind)) return null;
  if (!isStr(name, 24)) return null;
  if (!isInt(level) || !isInt(xp) || !isInt(kills) || !isInt(battles)) return null;
  if (typeof wrecked !== 'boolean' || !isStance(stance)) return null;
  if (!Array.isArray(upgrades) || upgrades.length > MAX_LIST) return null;
  const ups: EffectRef[] = [];
  for (const u of upgrades) {
    const e = parseEffect(u);
    if (e === null) return null;
    ups.push(e);
  }
  const parsedOffer = parseOffer(offer);
  if (parsedOffer === undefined) return null;
  return { id, kind: kind as UnitKind, name, level, xp, wrecked, stance, kills, battles, upgrades: ups, offer: parsedOffer };
}

function parseList<T>(raw: unknown, one: (item: unknown) => T | null): T[] | null {
  if (!Array.isArray(raw) || raw.length > MAX_LIST) return null;
  const out: T[] = [];
  for (const item of raw) {
    const v = one(item);
    if (v === null) return null;
    out.push(v);
  }
  return out;
}

function parsePurchase(raw: unknown): Purchase | null {
  if (!isObj(raw)) return null;
  const { unitId, upgradeId } = raw;
  if (!isInt(unitId, 1) || !isStr(upgradeId, 40)) return null;
  return { unitId, upgradeId };
}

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
  if (!isObj(raw)) return null;
  const t = raw.t;
  switch (t) {
    case 'hello': {
      const { v, rules, name } = raw;
      if (!isInt(v) || !isHex(rules, HASH_LENGTH) || !isStr(name, NAME_MAX)) return null;
      return { t, v, rules, name };
    }
    case 'start': {
      const { matchId, seed, settings, names } = raw;
      if (!isMatchId(matchId) || !isInt(seed)) return null;
      if (!isObj(settings) || !isInt(settings.setupSeconds)) return null;
      if (!isObj(names) || !isStr(names.A, NAME_MAX) || !isStr(names.B, NAME_MAX)) return null;
      return { t, matchId, seed, settings: { setupSeconds: settings.setupSeconds }, names: { A: names.A, B: names.B } };
    }
    case 'sync': {
      const { matchId, stage, base } = raw;
      if (!isMatchId(matchId)) return null;
      if (typeof stage !== 'string' || !(STAGES as readonly string[]).includes(stage)) return null;
      let json: string;
      try {
        json = JSON.stringify(base);
      } catch {
        return null;
      }
      if (typeof json !== 'string') return null;
      const parsed = deserializeMatch(json);
      if (parsed === null) return null;
      return { t, matchId, stage: stage as Stage, base: parsed };
    }
    case 'commit': {
      const { round, hash } = raw;
      if (!isInt(round, 1) || !isHex(hash, HASH_LENGTH)) return null;
      return { t, round, hash };
    }
    case 'reveal': {
      const { round, draft, nonce } = raw;
      if (!isInt(round, 1) || !isHex(nonce, NONCE_LENGTH)) return null;
      const d = parseDraft(draft);
      if (d === null) return null;
      return { t, round, draft: d, nonce };
    }
    case 'result': {
      const { round, finalHash, ticks, winner, checkpoints, stateHash } = raw;
      if (!isInt(round, 1) || !isInt(finalHash) || !isInt(ticks)) return null;
      if (typeof winner !== 'string' || !(WINNERS as readonly string[]).includes(winner)) return null;
      if (!Array.isArray(checkpoints) || checkpoints.length > 1000) return null;
      const cps: number[] = [];
      for (const c of checkpoints) {
        if (!isInt(c)) return null;
        cps.push(c);
      }
      if (!isHex(stateHash, HASH_LENGTH)) return null;
      return { t, round, finalHash, ticks, winner: winner as Winner, checkpoints: cps, stateHash };
    }
    case 'next': {
      const { round } = raw;
      if (!isInt(round, 1)) return null;
      return { t, round };
    }
    case 'rematch':
      return { t };
    case 'leave':
      return { t };
    case 'ping':
    case 'pong': {
      const { n } = raw;
      if (!isInt(n)) return null;
      return { t, n };
    }
    case 'error': {
      const { code, detail } = raw;
      if (typeof code !== 'string' || !(ERROR_CODES as readonly string[]).includes(code)) return null;
      if (typeof detail !== 'string') return null;
      return { t, code: code as NetErrorCode, detail: detail.slice(0, MAX_DETAIL) };
    }
    default:
      return null;
  }
}

function isMatchId(v: unknown): v is string {
  return typeof v === 'string' && /^[A-Za-z0-9-]{1,64}$/.test(v);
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
  if (!isObj(raw)) return null;
  const { side } = raw;
  if (!isSide(side)) return null;
  const placements = parseList(raw.placements, parsePlacement);
  const recruits = parseList(raw.recruits, parseRecruit);
  const discarded = parseList(raw.discarded, (v) => (isInt(v, 1) ? v : null));
  const purchases = parseList(raw.purchases, parsePurchase);
  if (placements === null || recruits === null || discarded === null || purchases === null) return null;
  return { side, placements, recruits, discarded, purchases };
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
  if (draft.side !== side) return `draft is for side ${draft.side}, expected ${side}`;
  const parity = side === 'A' ? 1 : 0;
  const seen = new Set<number>();
  for (const r of draft.recruits) {
    if (r.id < base.nextUnitId) return `recruit id ${r.id} is below nextUnitId ${base.nextUnitId}`;
    if (r.id % 2 !== parity) return `recruit id ${r.id} has the wrong parity for side ${side}`;
    if (seen.has(r.id)) return `duplicate recruit id ${r.id}`;
    seen.add(r.id);
    if (r.level !== 1 || r.xp !== 0 || r.wrecked || r.stance !== 'balanced' || r.kills !== 0 || r.battles !== 0 || r.upgrades.length !== 0 || r.offer !== null) {
      return `recruit ${r.id} is not a fresh recruit`;
    }
    if (!draft.placements.some((p) => p.unitId === r.id)) return `recruit ${r.id} has no placement`;
  }
  const ctx: SetupContext = { map, round: base.round, player: base.players[side] };
  let d: SetupDraft = emptyDraft(side);
  for (const id of draft.discarded) {
    const res = discardUnit(ctx.player, d, id);
    if (!res.ok) return `discard ${id}: ${res.error}`;
    d = res.draft;
  }
  for (const p of draft.purchases) {
    const res = buyUpgrade(ctx, d, p.unitId, p.upgradeId);
    if (!res.ok) return `purchase for unit ${p.unitId}: ${res.error}`;
    d = res.draft;
  }
  for (const p of draft.placements) {
    const recruit = draft.recruits.find((r) => r.id === p.unitId);
    const res = recruit
      ? recruitAndPlace(ctx, d, recruit.kind, recruit.id, recruit.name, p.x, p.y)
      : placeUnit(ctx, d, p.unitId, p.x, p.y);
    if (!res.ok) return `placement of unit ${p.unitId}: ${res.error}`;
    const st = setStance(res.draft, p.unitId, p.stance);
    if (!st.ok) return `stance of unit ${p.unitId}: ${st.error}`;
    d = st.draft;
  }
  if (canonicalJson(d) !== canonicalJson(draft)) return 'draft does not match the rebuilt draft';
  return null;
}
