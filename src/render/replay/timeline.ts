// Replay timeline: a pure model (no Three.js, no DOM) that turns SimEvent[] into per-unit state
// at any fractional playback time t. See types.ts for the contract.
//
// Per unit we keep sorted parallel arrays (discrete state: hp, shield, target, hits, fires,
// facing) and a keyframe store for movement. Every query is a binary search per array.
import type { EndReason, Facing, SimEvent, Side, Winner } from '../../sim/types';
import { facingToYaw, milliToTile } from '../layout';
import { MIN_SHOT_TICKS, TURN_TICKS } from './types';
import type { ReplayShot, ReplayStatus, ShotAim, ReplayTimeline, ReplayUnitInfo, ReplayUnitState } from './types';

const NO_STATUSES: readonly ReplayStatus[] = Object.freeze([]);

/** One continuous run of a status on a unit: active for since <= tick < end, with stacks over time. */
interface StatusRun {
  id: string;
  since: number;
  end: number;
  /** Stack changes (refreshes), ascending tick; the first entry is at `since`. */
  st: number[];
  sv: number[];
}

/** A series of (tick, value) pairs, ascending tick. Lookup = last entry with tick <= x. */
interface Series {
  t: number[];
  v: number[];
}

function newSeries(): Series {
  return { t: [], v: [] };
}

/** Index of the last element <= x, or -1. */
function lastLE(arr: readonly number[], x: number): number {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (arr[mid]! <= x) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}

/** Index of the first element > x (arr.length if none). */
function firstGT(arr: readonly number[], x: number): number {
  return lastLE(arr, x) + 1;
}

function valueAt(s: Series, x: number, dflt: number): number {
  const i = lastLE(s.t, x);
  return i < 0 ? dflt : s.v[i]!;
}

/**
 * Movement keyframes. Keyframe i is (kt, kx, ky); the segment i -> i + 1 is linear. If sstep[i]
 * the segment is part of a one-tile step from block (sfx, sfy) to (stx, sty), covering step
 * progress sp0 -> sp1 (0..1) between the two keyframes.
 */
interface UnitData {
  info: ReplayUnitInfo;
  hp: Series;
  shield: Series;
  target: Series;
  hits: number[];
  fires: number[];
  diedAt: number;
  /** Status runs, null for units that never get an effect event. Sorted by id, then since. */
  runs: StatusRun[] | null;
  // facing changes: tick, facing, start yaw, end yaw (unnormalised, end = start + shortest delta)
  ft: number[];
  ff: number[];
  fy0: number[];
  fy1: number[];
  // movement keyframes
  kt: number[];
  kx: number[];
  ky: number[];
  sstep: boolean[];
  sfx: number[];
  sfy: number[];
  stx: number[];
  sty: number[];
  sp0: number[];
  sp1: number[];
  prevMove: { fromX: number; fromY: number; toX: number; toY: number; arrive: number } | null;
}

interface Located {
  x: number;
  y: number;
  /** Index of the keyframe at or before t. */
  i: number;
  moving: boolean;
  /** Step progress 0..1 if inside a step segment. */
  p: number;
}

const TWO_PI = Math.PI * 2;

function normYaw(y: number): number {
  while (y > Math.PI) y -= TWO_PI;
  while (y <= -Math.PI) y += TWO_PI;
  return y;
}

function locate(u: UnitData, t: number, out: Located): void {
  const kt = u.kt;
  let i = lastLE(kt, t);
  if (i < 0) i = 0;
  out.i = i;
  const last = kt.length - 1;
  if (i >= last || t <= kt[i]!) {
    out.x = u.kx[i]!;
    out.y = u.ky[i]!;
    // Exactly on a keyframe: inside a step only on a mid-step keyframe (a step segment on both sides).
    out.moving = i < last && i > 0 && u.sstep[i]! && u.sstep[i - 1]!;
    out.p = u.sstep[i] ? u.sp0[i]! : 0;
    return;
  }
  const t0 = kt[i]!;
  const f = (t - t0) / (kt[i + 1]! - t0);
  out.x = u.kx[i]! + (u.kx[i + 1]! - u.kx[i]!) * f;
  out.y = u.ky[i]! + (u.ky[i + 1]! - u.ky[i]!) * f;
  if (u.sstep[i]) {
    out.moving = true;
    out.p = u.sp0[i]! + (u.sp1[i]! - u.sp0[i]!) * f;
  } else {
    out.moving = false;
    out.p = 0;
  }
}

function pushKey(u: UnitData, tick: number, x: number, y: number): void {
  u.kt.push(tick);
  u.kx.push(x);
  u.ky.push(y);
  u.sstep.push(false);
  u.sfx.push(0);
  u.sfy.push(0);
  u.stx.push(0);
  u.sty.push(0);
  u.sp0.push(0);
  u.sp1.push(0);
}

function setStep(u: UnitData, i: number, fx: number, fy: number, tx: number, ty: number, p0: number, p1: number): void {
  u.sstep[i] = true;
  u.sfx[i] = fx;
  u.sfy[i] = fy;
  u.stx[i] = tx;
  u.sty[i] = ty;
  u.sp0[i] = p0;
  u.sp1[i] = p1;
}

function truncateFrom(u: UnitData, tick: number): void {
  // Drop keyframes with kt >= tick.
  let n = u.kt.length;
  while (n > 0 && u.kt[n - 1]! >= tick) n--;
  truncateTo(u, n);
}

function truncateTo(u: UnitData, n: number): void {
  u.kt.length = n;
  u.kx.length = n;
  u.ky.length = n;
  u.sstep.length = n;
  u.sfx.length = n;
  u.sfy.length = n;
  u.stx.length = n;
  u.sty.length = n;
  u.sp0.length = n;
  u.sp1.length = n;
}

function setFacing(u: UnitData, tick: number, facing: Facing): void {
  const n = u.ft.length;
  const target = facingToYaw(facing);
  if (n === 0) {
    u.ft.push(tick);
    u.ff.push(facing);
    u.fy0.push(target);
    u.fy1.push(target);
    return;
  }
  if (u.ff[n - 1] === facing) return;
  const cur = headingAt(u, tick);
  let delta = target - cur;
  while (delta > Math.PI) delta -= TWO_PI;
  while (delta <= -Math.PI) delta += TWO_PI;
  u.ft.push(tick);
  u.ff.push(facing);
  u.fy0.push(cur);
  u.fy1.push(cur + delta);
}

function headingAt(u: UnitData, t: number): number {
  const i = lastLE(u.ft, t);
  if (i < 0) return 0;
  let f = (t - u.ft[i]!) / TURN_TICKS;
  if (f > 1) f = 1;
  else if (f < 0) f = 0;
  const y0 = u.fy0[i]!;
  return normYaw(y0 + (u.fy1[i]! - y0) * f);
}

function newUnit(info: ReplayUnitInfo, hp: number, facing: Facing): UnitData {
  const u: UnitData = {
    info,
    hp: newSeries(),
    shield: newSeries(),
    target: newSeries(),
    hits: [],
    fires: [],
    diedAt: -1,
    runs: null,
    ft: [],
    ff: [],
    fy0: [],
    fy1: [],
    kt: [],
    kx: [],
    ky: [],
    sstep: [],
    sfx: [],
    sfy: [],
    stx: [],
    sty: [],
    sp0: [],
    sp1: [],
    prevMove: null,
  };
  u.hp.t.push(0);
  u.hp.v.push(hp);
  u.shield.t.push(0);
  u.shield.v.push(info.maxShield);
  setFacing(u, 0, facing);
  pushKey(u, 0, info.x + 0.5, info.y + 0.5);
  return u;
}

function pushSeries(s: Series, tick: number, v: number): void {
  s.t.push(tick);
  s.v.push(v);
}

const NO_AIMS: readonly ShotAim[] = [];

function statusesAt(runs: readonly StatusRun[], ft: number): readonly ReplayStatus[] {
  let out: ReplayStatus[] | null = null;
  for (const r of runs) {
    if (r.since > ft || r.end <= ft) continue;
    const i = lastLE(r.st, ft);
    (out ??= []).push({ id: r.id, stacks: r.sv[i]!, since: r.since });
  }
  return out ?? NO_STATUSES;
}

export function buildTimeline(events: readonly SimEvent[]): ReplayTimeline {
  // Battle end first (needed to clamp arrival ticks).
  let endTick = 0;
  let winner: Winner = 'draw';
  let endReason: EndReason = 'timeout';
  {
    let found = false;
    for (let i = events.length - 1; i >= 0; i--) {
      const e = events[i]!;
      if (e.type === 'end') {
        endTick = e.tick;
        winner = e.winner;
        endReason = e.reason;
        found = true;
        break;
      }
    }
    if (!found && events.length > 0) endTick = events[events.length - 1]!.tick;
  }

  const byId = new Map<number, UnitData>();
  const tmp: Located = { x: 0, y: 0, i: 0, moving: false, p: 0 };

  for (const e of events) {
    switch (e.type) {
      case 'spawn': {
        const info: ReplayUnitInfo = {
          id: e.id,
          side: e.side,
          kind: e.kind,
          stance: e.stance,
          maxHp: e.maxHp,
          maxShield: e.shield,
          x: e.x,
          y: e.y,
        };
        byId.set(e.id, newUnit(info, e.hp, e.facing));
        break;
      }
      case 'move': {
        const u = byId.get(e.id);
        if (!u) break;
        const T = e.tick;
        // A step that starts on the battle's last tick never plays out: the unit stays put
        // (clamping its arrival to the end tick would make it jump a whole tile).
        if (T >= endTick && e.arriveTick > T) {
          setFacing(u, T, e.facing);
          break;
        }
        const A = Math.min(Math.max(e.arriveTick, T), Math.max(endTick, T));
        const p = e.progressBp / 10000;
        const fx = e.fromX + 0.5;
        const fy = e.fromY + 0.5;
        const tx = e.toX + 0.5;
        const ty = e.toY + 0.5;
        const pm = u.prevMove;
        const retime = pm !== null && pm.fromX === e.fromX && pm.fromY === e.fromY && pm.toX === e.toX && pm.toY === e.toY && pm.arrive >= T;
        truncateFrom(u, T);
        if (u.kt.length === 0) pushKey(u, T - 1, fx, fy);
        if (retime) {
          const li = u.kt.length - 1;
          if (u.sstep[li]) u.sp1[li] = p;
        } else if (u.kt[u.kt.length - 1]! < T - 1) {
          pushKey(u, T - 1, fx, fy);
          setStep(u, u.kt.length - 1, e.fromX, e.fromY, e.toX, e.toY, 0, p);
        }
        pushKey(u, T, fx + (tx - fx) * p, fy + (ty - fy) * p);
        setStep(u, u.kt.length - 1, e.fromX, e.fromY, e.toX, e.toY, p, 1);
        pushKey(u, A, tx, ty);
        u.prevMove = { fromX: e.fromX, fromY: e.fromY, toX: e.toX, toY: e.toY, arrive: e.arriveTick };
        setFacing(u, T, e.facing);
        break;
      }
      case 'face': {
        const u = byId.get(e.id);
        if (u) setFacing(u, e.tick, e.facing);
        break;
      }
      case 'target': {
        const u = byId.get(e.id);
        if (u) pushSeries(u.target, e.tick, e.targetId);
        break;
      }
      case 'fire': {
        const u = byId.get(e.ownerId);
        if (u) u.fires.push(e.tick);
        break;
      }
      case 'damage': {
        const u = byId.get(e.targetId);
        if (u) {
          pushSeries(u.hp, e.tick, e.hp);
          u.hits.push(e.tick);
        }
        break;
      }
      case 'heal': {
        const u = byId.get(e.targetId);
        if (u) pushSeries(u.hp, e.tick, e.hp);
        const s = byId.get(e.sourceId);
        if (s) s.fires.push(e.tick);
        break;
      }
      case 'shield': {
        const u = byId.get(e.id);
        if (u) pushSeries(u.shield, e.tick, e.shield);
        break;
      }
      case 'effect': {
        const u = byId.get(e.id);
        if (!u) break;
        const runs = u.runs ?? (u.runs = []);
        let open: StatusRun | undefined;
        for (let k = runs.length - 1; k >= 0; k--) {
          const r = runs[k]!;
          if (r.id === e.effectId && r.end === Infinity) {
            open = r;
            break;
          }
        }
        if (e.change === 'applied') {
          if (open) {
            open.st.push(e.tick);
            open.sv.push(e.stacks);
          } else {
            runs.push({ id: e.effectId, since: e.tick, end: Infinity, st: [e.tick], sv: [e.stacks] });
            runs.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : a.since - b.since));
          }
        } else if (open) {
          open.end = e.tick;
        }
        break;
      }
      case 'die': {
        const u = byId.get(e.id);
        if (!u) break;
        const D = e.tick;
        u.diedAt = D;
        pushSeries(u.target, D, 0);
        // Freeze at the interpolated position at D.
        locate(u, D, tmp);
        const px = tmp.x;
        const py = tmp.y;
        const i = tmp.i;
        if (u.kt[i]! === D) {
          truncateTo(u, i + 1);
          u.sstep[i] = false;
        } else if (i < u.kt.length - 1) {
          if (u.sstep[i]) u.sp1[i] = tmp.p;
          truncateTo(u, i + 1);
          pushKey(u, D, px, py);
        }
        break;
      }
      default:
        break;
    }
  }

  const units: UnitData[] = [...byId.values()].sort((a, b) => a.info.id - b.info.id);

  // Shots.
  const shots: ReplayShot[] = [];
  const aimsById = new Map<number, ShotAim[]>();
  for (const e of events) {
    if (e.type !== 'aim') continue;
    let list = aimsById.get(e.projectileId);
    if (!list) aimsById.set(e.projectileId, (list = []));
    list.push({ tick: e.tick, toX: milliToTile(e.toMilliX), toY: milliToTile(e.toMilliY) });
  }
  for (const e of events) {
    if (e.type !== 'fire') continue;
    const side: Side = byId.get(e.ownerId)?.info.side ?? 'A';
    shots.push({
      projectileId: e.projectileId,
      ownerId: e.ownerId,
      side,
      weapon: e.weapon,
      fromX: milliToTile(e.fromMilliX),
      fromY: milliToTile(e.fromMilliY),
      toX: milliToTile(e.toMilliX),
      toY: milliToTile(e.toMilliY),
      fireTick: e.tick,
      landTick: e.landTick,
      splashRadius: e.splashRadiusMilli / 1000,
      targetId: e.targetId,
      gen: e.gen,
      aims: aimsById.get(e.projectileId) ?? NO_AIMS,
    });
  }
  shots.sort((a, b) => a.fireTick - b.fireTick || a.projectileId - b.projectileId);
  const shotFire = shots.map((s) => s.fireTick);
  let maxDur = 0;
  for (const s of shots) maxDur = Math.max(maxDur, s.landTick - s.fireTick, MIN_SHOT_TICKS);

  const eventTicks = events.map((e) => e.tick);

  const loc: Located = { x: 0, y: 0, i: 0, moving: false, p: 0 };

  return {
    endTick,
    winner,
    endReason,
    units: units.map((u) => u.info),
    shots,
    events,
    unitsAt(tIn: number): ReplayUnitState[] {
      const t = tIn < 0 ? 0 : tIn > endTick ? endTick : tIn;
      const ft = Math.floor(t);
      const out: ReplayUnitState[] = new Array(units.length);
      for (let n = 0; n < units.length; n++) {
        const u = units[n]!;
        locate(u, t, loc);
        let fromX: number;
        let fromY: number;
        let toX: number;
        let toY: number;
        let stepT = 0;
        if (loc.moving) {
          fromX = u.sfx[loc.i]!;
          fromY = u.sfy[loc.i]!;
          toX = u.stx[loc.i]!;
          toY = u.sty[loc.i]!;
          stepT = loc.p;
        } else {
          fromX = toX = Math.round(loc.x - 0.5);
          fromY = toY = Math.round(loc.y - 0.5);
        }
        const fi = lastLE(u.ft, ft);
        const hi = lastLE(u.hits, ft);
        const fri = lastLE(u.fires, ft);
        const dead = u.diedAt >= 0 && u.diedAt <= ft;
        out[n] = {
          info: u.info,
          cx: loc.x,
          cy: loc.y,
          fromX,
          fromY,
          toX,
          toY,
          stepT,
          moving: loc.moving,
          headingYaw: headingAt(u, t),
          facing: (fi < 0 ? 0 : u.ff[fi]!) as Facing,
          hp: valueAt(u.hp, ft, u.info.maxHp),
          shield: valueAt(u.shield, ft, 0),
          alive: !dead,
          diedAt: dead ? u.diedAt : -1,
          lastHitAt: hi < 0 ? -1 : u.hits[hi]!,
          lastFireAt: fri < 0 ? -1 : u.fires[fri]!,
          targetId: valueAt(u.target, ft, 0),
          statuses: u.runs === null ? NO_STATUSES : statusesAt(u.runs, ft),
        };
      }
      return out;
    },
    shotsAt(t: number): ReplayShot[] {
      const out: ReplayShot[] = [];
      let j = lastLE(shotFire, t);
      while (j >= 0 && shotFire[j]! > t - maxDur) j--;
      for (j = j + 1; j < shots.length && shotFire[j]! <= t; j++) {
        const s = shots[j]!;
        if (t < Math.max(s.landTick, s.fireTick + MIN_SHOT_TICKS)) out.push(s);
      }
      return out;
    },
    eventsIn(fromTick: number, toTick: number): readonly SimEvent[] {
      const a = firstGT(eventTicks, fromTick);
      const b = firstGT(eventTicks, toTick);
      return b > a ? events.slice(a, b) : [];
    },
  };
}
