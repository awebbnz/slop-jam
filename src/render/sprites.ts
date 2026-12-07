// Procedural placeholder unit sprites drawn on 2D canvas. Render only (DOM canvas, floats fine).
// Each unit is drawn as layered parts (treads/legs, body, head/turret, weapon) in three views.
import * as THREE from 'three';
import type { Side, UnitKind } from '../sim/types';
import { isV2 } from './style';
import { modelPortrait } from './models/portrait';

export type FrameView = 'front' | 'back' | 'side';
/** Side frame is drawn facing screen-right. */
export interface UnitFrames {
  readonly front: THREE.Texture;
  readonly back: THREE.Texture;
  readonly side: THREE.Texture;
}

const EPS = 1e-9;

/** Pure (no DOM): which frame to show. */
export function chooseFrame(headingYaw: number, cameraYaw: number): { view: FrameView; mirror: boolean } {
  const TWO_PI = Math.PI * 2;
  let rel = (((headingYaw - cameraYaw + Math.PI) % TWO_PI) + TWO_PI) % TWO_PI - Math.PI; // [-PI, PI)
  if (rel === -Math.PI) rel = Math.PI;
  const a = Math.abs(rel);
  if (a <= Math.PI / 4 + EPS) return { view: 'back', mirror: false };
  if (a >= (3 * Math.PI) / 4 - EPS) return { view: 'front', mirror: false };
  return { view: 'side', mirror: rel < 0 };
}

const SCALES: Record<UnitKind, number> = {
  zippy: 0.8,
  pip: 0.9,
  patch: 0.95,
  shelly: 1.0,
  sparky: 1.0,
  boomer: 1.05,
  bruno: 1.15,
  stompy: 1.35,
};

/** World-space sprite width per kind in world units (not tiles; independent of TILE_SIZE). */
export function unitScale(kind: UnitKind): number {
  return SCALES[kind];
}

// ---------------------------------------------------------------------------
// Drawing helpers
// ---------------------------------------------------------------------------

const SIZE = 128;
const GROUND = 124;
const NAVY = '#1d2342';

interface Tone {
  readonly b: string;
  readonly s: string;
  readonly h: string;
}
const GREY: Tone = { b: '#b9c0d4', s: '#8f98b6', h: '#e4e8f4' };
const CREAM: Tone = { b: '#f6ecd2', s: '#dccfa8', h: '#fffaf0' };
const DARK: Tone = { b: '#5a617f', s: '#434a66', h: '#7a82a3' };
const TEAM: Record<Side, Tone> = {
  A: { b: '#ff8a3d', s: '#d9622a', h: '#ffb97e' },
  B: { b: '#2fc4c4', s: '#1f9a9e', h: '#7fe6e0' },
};

type Ctx = CanvasRenderingContext2D;

// Drawing state for the frame currently being drawn (the drawers are synchronous).
let WRECK = false;
let VIEW: FrameView = 'front';

interface Rect { t: 'r'; x: number; y: number; w: number; h: number; r: number }
interface Ell { t: 'e'; cx: number; cy: number; rx: number; ry: number }
type Shape = Rect | Ell;

const R = (x: number, y: number, w: number, h: number, r = 6): Rect => ({ t: 'r', x, y, w, h, r });
const E = (cx: number, cy: number, rx: number, ry = rx): Ell => ({ t: 'e', cx, cy, rx, ry });

function path(ctx: Ctx, s: Shape): { x: number; y: number; w: number; h: number } {
  ctx.beginPath();
  if (s.t === 'r') {
    ctx.roundRect(s.x, s.y, s.w, s.h, Math.min(s.r, s.w / 2, s.h / 2));
    return { x: s.x, y: s.y, w: s.w, h: s.h };
  }
  ctx.ellipse(s.cx, s.cy, s.rx, s.ry, 0, 0, Math.PI * 2);
  return { x: s.cx - s.rx, y: s.cy - s.ry, w: s.rx * 2, h: s.ry * 2 };
}

/** One cel-shaded part: base fill, flat shade band, flat highlight blob, navy outline. */
function part(ctx: Ctx, s: Shape, tone: Tone, lw = 2.5): void {
  const b = path(ctx, s);
  ctx.fillStyle = tone.b;
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.fillStyle = tone.s;
  ctx.fillRect(b.x, b.y + b.h * 0.64, b.w, b.h * 0.4);
  ctx.fillStyle = tone.h;
  ctx.beginPath();
  ctx.roundRect(b.x + b.w * 0.14, b.y + b.h * 0.14, Math.max(4, b.w * 0.26), Math.max(3, b.h * 0.13), 3);
  ctx.fill();
  ctx.restore();
  path(ctx, s);
  ctx.lineWidth = lw;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = NAVY;
  ctx.stroke();
}

function poly(ctx: Ctx, pts: Array<[number, number]>, fill: string, lw = 3): void {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = lw;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = NAVY;
  ctx.stroke();
}

function line(ctx: Ctx, x0: number, y0: number, x1: number, y1: number, lw = 3, col = NAVY): void {
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.lineWidth = lw;
  ctx.lineCap = 'round';
  ctx.strokeStyle = col;
  ctx.stroke();
}

/** Angry slanted brow: outer end high, inner end low. dir = +1 when the inner end is to the right. */
function brow(ctx: Ctx, cx: number, cy: number, len: number, dir: 1 | -1): void {
  line(ctx, cx - dir * len, cy - len * 0.55, cx + dir * len, cy + len * 0.35, 4.5);
}

/** Round eye. look: -1 left, 0 centre, 1 right. Wrecked front views get angry brows. */
function eye(ctx: Ctx, cx: number, cy: number, r: number, look = 0): void {
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = NAVY;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx + look * r * 0.32, cy + r * 0.05, r * 0.55, 0, Math.PI * 2);
  ctx.fillStyle = NAVY;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx + look * r * 0.32 - r * 0.18, cy - r * 0.2, r * 0.2, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  if (WRECK && VIEW === 'front') {
    const by = cy - r * 1.05;
    if (Math.abs(cx - 64) < 4) {
      brow(ctx, cx - r * 0.55, by, r * 0.6, 1);
      brow(ctx, cx + r * 0.55, by, r * 0.6, -1);
    } else {
      brow(ctx, cx, by, r * 0.85, cx < 64 ? 1 : -1);
    }
  }
}

/** Little smile (or a frown when wrecked) centred at (cx, cy). */
function mouth(ctx: Ctx, cx: number, cy: number, w: number): void {
  ctx.beginPath();
  if (WRECK) ctx.arc(cx, cy + w * 0.7, w * 0.7, Math.PI * 1.2, Math.PI * 1.8);
  else ctx.arc(cx, cy - w * 0.35, w * 0.8, Math.PI * 0.2, Math.PI * 0.8);
  ctx.lineWidth = 2.5;
  ctx.lineCap = 'round';
  ctx.strokeStyle = NAVY;
  ctx.stroke();
}

/** Rosy cheek blobs either side of a face centred on cx. */
function cheeks(ctx: Ctx, cx: number, cy: number, dx: number, r = 4.5): void {
  ctx.fillStyle = 'rgba(255,107,129,0.55)';
  for (const sx of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(cx + sx * dx, cy, r, r * 0.7, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** Dark visor band with two glowing dots (or one when `solo`). */
function visor(ctx: Ctx, x: number, y: number, w: number, h: number, look = 0, solo = false): void {
  part(ctx, R(x, y, w, h, h / 2), { b: '#2b3260', s: '#222850', h: '#4a5494' });
  ctx.fillStyle = '#9ff3ff';
  const dots = solo ? [x + w / 2 + look * w * 0.18] : [x + w * 0.3 + look * w * 0.1, x + w * 0.7 + look * w * 0.1];
  for (const dx of dots) {
    ctx.beginPath();
    ctx.arc(dx, y + h / 2, Math.max(2, h * 0.22), 0, Math.PI * 2);
    ctx.fill();
  }
  if (WRECK && VIEW === 'front') {
    const len = Math.max(5, w * 0.16);
    brow(ctx, x + w * 0.3, y - 2, len, 1);
    brow(ctx, x + w * 0.7, y - 2, len, -1);
  }
}

/** Antenna with a team pennant. dir: pennant points -1 left, 1 right. Wrecked: bent mast, torn drooping pennant. */
function flag(ctx: Ctx, team: Tone, x: number, yBase: number, yTop: number, dir: 1 | -1): void {
  if (WRECK) {
    const my = yBase + (yTop - yBase) * 0.5;
    const tx = x + dir * 8;
    const ty = yTop + (yBase - yTop) * 0.12;
    line(ctx, x, yBase, x, my, 3);
    line(ctx, x, my, tx, ty, 3);
    poly(ctx, [[tx, ty], [tx + dir * 9, ty + 5], [tx + dir * 18, ty + 15], [tx + dir * 8, ty + 12], [tx + dir * 3, ty + 18], [tx, ty + 12]], team.b, 2.5);
    ctx.beginPath();
    ctx.arc(tx, ty, 3, 0, Math.PI * 2);
    ctx.fillStyle = NAVY;
    ctx.fill();
    return;
  }
  line(ctx, x, yBase, x, yTop, 3);
  poly(ctx, [[x, yTop], [x + dir * 17, yTop + 6], [x, yTop + 12]], team.b, 2.5);
  ctx.beginPath();
  ctx.arc(x, yTop, 3, 0, Math.PI * 2);
  ctx.fillStyle = NAVY;
  ctx.fill();
}

function wheel(ctx: Ctx, cx: number, cy: number, r: number): void {
  part(ctx, E(cx, cy, r), DARK);
  part(ctx, E(cx, cy, r * 0.42), GREY, 2.5);
}

/** Side-on tread with road wheels. */
function tread(ctx: Ctx, x: number, y: number, w: number, h: number): void {
  part(ctx, R(x, y, w, h, h / 2), DARK);
  const n = Math.max(2, Math.round(w / 28));
  for (let i = 0; i < n; i++) {
    const cx = x + h / 2 + ((w - h) * i) / (n - 1);
    part(ctx, E(cx, y + h / 2, h * 0.28), GREY, 2.5);
  }
}

/** Front/back-on tread: a tall rounded slab with chevron marks. */
function treadFront(ctx: Ctx, x: number, y: number, w: number, h: number): void {
  part(ctx, R(x, y, w, h, 10), DARK);
  ctx.strokeStyle = NAVY;
  ctx.lineWidth = 2.5;
  for (let yy = y + 9; yy < y + h - 4; yy += 11) line(ctx, x + 4, yy, x + w - 4, yy, 2.5);
}

function muzzle(ctx: Ctx, cx: number, cy: number, r: number): void {
  part(ctx, E(cx, cy, r), DARK);
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.5, 0, Math.PI * 2);
  ctx.fillStyle = NAVY;
  ctx.fill();
}

function cross(ctx: Ctx, cx: number, cy: number, s: number): void {
  const t = s * 0.36;
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = NAVY;
  ctx.lineWidth = 2.5;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - t, cy - s); ctx.lineTo(cx + t, cy - s); ctx.lineTo(cx + t, cy - t); ctx.lineTo(cx + s, cy - t);
  ctx.lineTo(cx + s, cy + t); ctx.lineTo(cx + t, cy + t); ctx.lineTo(cx + t, cy + s); ctx.lineTo(cx - t, cy + s);
  ctx.lineTo(cx - t, cy + t); ctx.lineTo(cx - s, cy + t); ctx.lineTo(cx - s, cy - t); ctx.lineTo(cx - t, cy - t);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

function wrench(ctx: Ctx, cx: number, cy: number, r: number, angle: number): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);
  part(ctx, E(0, 0, r), CREAM);
  // jaw notch
  ctx.fillStyle = NAVY;
  ctx.fillRect(-r * 0.32, -r * 1.1, r * 0.64, r * 0.85);
  ctx.restore();
}

function rotated(ctx: Ctx, px: number, py: number, angle: number, fn: () => void): void {
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(angle);
  fn();
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Unit drawings. Coordinates in a 128x128 canvas, feet at y = GROUND (124).
// Side views face screen-right.
// ---------------------------------------------------------------------------

type Drawer = (ctx: Ctx, view: FrameView, T: Tone) => void;

const drawZippy: Drawer = (ctx, view, T) => {
  if (view === 'side') {
    flag(ctx, T, 30, 70, 34, -1);
    part(ctx, R(88, 62, 36, 8, 4), DARK);
    part(ctx, R(88, 74, 36, 8, 4), DARK);
    part(ctx, R(24, 64, 80, 34, 14), T);
    part(ctx, E(56, 54, 22, 20), CREAM);
    eye(ctx, 66, 52, 7, 1);
    wheel(ctx, 36, 101, 22);
    wheel(ctx, 92, 101, 22);
  } else {
    const back = view === 'back';
    flag(ctx, T, 92, 66, 30, 1);
    part(ctx, R(8, 66, 24, 56, 11), DARK);
    part(ctx, R(96, 66, 24, 56, 11), DARK);
    part(ctx, R(26, 66, 76, 40, 15), T);
    part(ctx, E(64, 50, 27, 22), CREAM);
    if (back) {
      part(ctx, R(40, 74, 12, 12, 4), DARK);
      part(ctx, R(76, 74, 12, 12, 4), DARK);
      ctx.fillStyle = NAVY;
      ctx.fillRect(56, 38, 16, 4);
    } else {
      cheeks(ctx, 64, 60, 21);
      eye(ctx, 54, 50, 8);
      eye(ctx, 74, 50, 8);
      mouth(ctx, 64, 61, 6);
      muzzle(ctx, 46, 88, 8);
      muzzle(ctx, 82, 88, 8);
    }
  }
};

const drawPip: Drawer = (ctx, view, T) => {
  if (view === 'side') {
    flag(ctx, T, 40, 50, 14, -1);
    part(ctx, R(80, 54, 30, 10, 5), DARK);
    tread(ctx, 16, 96, 96, 28);
    part(ctx, E(64, 88, 40, 20), T);
    part(ctx, E(58, 60, 28, 25), GREY);
    eye(ctx, 70, 58, 9, 1);
  } else {
    const back = view === 'back';
    flag(ctx, T, 92, 50, 14, 1);
    treadFront(ctx, 10, 82, 26, 42);
    treadFront(ctx, 92, 82, 26, 42);
    part(ctx, R(24, 80, 80, 40, 18), T);
    part(ctx, E(64, 58, 31, 27), GREY);
    if (back) {
      part(ctx, E(64, 52, 10, 8), CREAM);
    } else {
      cheeks(ctx, 64, 67, 25);
      eye(ctx, 64, 56, 11);
      muzzle(ctx, 64, 76, 8);
    }
  }
};

const drawPatch: Drawer = (ctx, view, T) => {
  if (view === 'side') {
    flag(ctx, T, 34, 50, 16, -1);
    part(ctx, R(32, 86, 26, 30, 10), GREY);
    part(ctx, R(26, 110, 38, 14, 6), DARK);
    part(ctx, R(30, 48, 70, 46, 18), T);
    cross(ctx, 62, 70, 12);
    part(ctx, R(66, 86, 26, 30, 10), GREY);
    part(ctx, R(60, 110, 38, 14, 6), DARK);
    part(ctx, R(88, 62, 24, 12, 6), GREY);
    wrench(ctx, 114, 66, 11, Math.PI / 2);
    part(ctx, R(38, 12, 54, 38, 16), GREY);
    visor(ctx, 58, 24, 30, 15, 1);
  } else {
    const back = view === 'back';
    flag(ctx, T, 98, 24, 6, 1);
    part(ctx, R(26, 86, 28, 30, 10), GREY);
    part(ctx, R(20, 110, 40, 14, 6), DARK);
    part(ctx, R(74, 86, 28, 30, 10), GREY);
    part(ctx, R(68, 110, 40, 14, 6), DARK);
    part(ctx, R(24, 50, 80, 46, 18), T);
    cross(ctx, 64, 72, 13);
    part(ctx, R(6, 56, 16, 36, 8), GREY);
    part(ctx, R(106, 40, 16, 40, 8), GREY);
    wrench(ctx, 114, 34, 12, 0);
    part(ctx, R(34, 12, 60, 40, 16), GREY);
    if (back) {
      part(ctx, R(50, 22, 28, 18, 6), CREAM);
    } else {
      visor(ctx, 41, 24, 46, 16);
      cheeks(ctx, 64, 45, 25);
      mouth(ctx, 64, 46, 6);
    }
  }
};

const drawShelly: Drawer = (ctx, view, T) => {
  // shield bubble ring behind the tank
  ctx.beginPath();
  ctx.ellipse(64, 106, 58, 88, 0, Math.PI, Math.PI * 2);
  ctx.lineWidth = 9;
  ctx.strokeStyle = NAVY;
  ctx.stroke();
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#a8ecff';
  ctx.stroke();
  if (view === 'side') {
    flag(ctx, T, 28, 72, 40, -1);
    tread(ctx, 12, 96, 104, 28);
    part(ctx, R(18, 66, 92, 38, 15), T);
    part(ctx, E(60, 62, 28, 18), GREY);
    part(ctx, R(80, 56, 28, 9, 4), DARK);
    eye(ctx, 70, 60, 7, 1);
    part(ctx, E(52, 44, 9, 7), CREAM);
  } else {
    const back = view === 'back';
    flag(ctx, T, 98, 72, 40, 1);
    treadFront(ctx, 8, 86, 30, 38);
    treadFront(ctx, 90, 86, 30, 38);
    part(ctx, R(18, 68, 92, 42, 16), T);
    part(ctx, E(64, 62, 30, 18), GREY);
    part(ctx, E(64, 44, 9, 7), CREAM);
    if (!back) {
      cheeks(ctx, 64, 70, 22);
      eye(ctx, 64, 62, 9);
      muzzle(ctx, 64, 80, 7);
    }
  }
};

const drawBruno: Drawer = (ctx, view, T) => {
  if (view === 'side') {
    flag(ctx, T, 18, 62, 32, -1);
    tread(ctx, 6, 94, 116, 30);
    part(ctx, R(12, 60, 104, 42, 14), T);
    // missile box tilted forward-up, with cone noses
    rotated(ctx, 66, 54, -0.28, () => {
      part(ctx, R(-34, -34, 68, 36, 6), GREY);
      for (const yy of [-28, -15]) {
        poly(ctx, [[34, yy], [50, yy + 5], [34, yy + 10]], CREAM.b, 2.5);
      }
      ctx.fillStyle = NAVY;
      for (let xx = -24; xx < 28; xx += 14) ctx.fillRect(xx, -18, 3, 14);
    });
    part(ctx, E(94, 62, 17, 14), CREAM);
    eye(ctx, 100, 62, 8, 1);
  } else {
    const back = view === 'back';
    flag(ctx, T, 108, 56, 22, 1);
    treadFront(ctx, 4, 82, 36, 42);
    treadFront(ctx, 88, 82, 36, 42);
    part(ctx, R(14, 58, 100, 48, 14), T);
    part(ctx, R(26, 18, 76, 46, 8), GREY);
    if (back) {
      ctx.fillStyle = NAVY;
      for (let xx = 36; xx < 96; xx += 12) ctx.fillRect(xx, 26, 4, 30);
    } else {
      for (const [cx, cy] of [[46, 32], [82, 32], [46, 51], [82, 51]]) {
        part(ctx, E(cx!, cy!, 11), CREAM, 2.5);
        ctx.beginPath();
        ctx.arc(cx!, cy!, 4, 0, Math.PI * 2);
        ctx.fillStyle = NAVY;
        ctx.fill();
      }
      part(ctx, E(64, 78, 24, 14), CREAM);
      cheeks(ctx, 64, 85, 19);
      eye(ctx, 64, 78, 9);
    }
  }
};

const drawSparky: Drawer = (ctx, view, T) => {
  const launcher = (px: number, py: number, ang: number, len: number): void => {
    rotated(ctx, px, py, ang, () => {
      part(ctx, R(-11, -len, 22, len + 6, 6), DARK);
      part(ctx, R(-14, -len - 2, 28, 10, 5), GREY);
      // bomb in the mouth
      part(ctx, E(0, -len - 12, 13), DARK);
      line(ctx, 3, -len - 24, 10, -len - 32, 3);
      ctx.beginPath();
      ctx.arc(11, -len - 33, 4, 0, Math.PI * 2);
      ctx.fillStyle = '#ffd24d';
      ctx.fill();
    });
  };
  if (view === 'side') {
    launcher(42, 74, -0.42, 40);
    part(ctx, R(44, 90, 22, 32, 9), GREY);
    part(ctx, R(40, 112, 32, 12, 6), DARK);
    part(ctx, E(66, 74, 34, 28), T);
    part(ctx, R(70, 90, 22, 32, 9), GREY);
    part(ctx, R(66, 112, 32, 12, 6), DARK);
    part(ctx, E(72, 46, 25, 22), GREY);
    visor(ctx, 74, 38, 24, 14, 1);
    part(ctx, R(92, 66, 22, 9, 4), DARK);
  } else {
    const back = view === 'back';
    if (!back) launcher(92, 60, 0.35, 34);
    part(ctx, R(34, 90, 26, 32, 9), GREY);
    part(ctx, R(28, 112, 36, 12, 6), DARK);
    part(ctx, R(68, 90, 26, 32, 9), GREY);
    part(ctx, R(64, 112, 36, 12, 6), DARK);
    part(ctx, E(64, 74, 36, 28), T);
    part(ctx, E(64, 44, 28, 24), GREY);
    if (back) {
      part(ctx, E(64, 74, 16, 14), CREAM);
      launcher(64, 78, -0.2, 40);
    } else {
      visor(ctx, 46, 36, 36, 15);
      cheeks(ctx, 64, 57, 22);
      mouth(ctx, 64, 58, 6);
      flag(ctx, T, 44, 26, 4, -1);
    }
  }
  if (view === 'side') flag(ctx, T, 90, 30, 6, 1);
  if (view === 'back') flag(ctx, T, 96, 40, 8, 1);
};

const drawBoomer: Drawer = (ctx, view, T) => {
  if (view === 'side') {
    flag(ctx, T, 22, 70, 40, -1);
    rotated(ctx, 58, 66, 0.4, () => {
      part(ctx, R(-12, -60, 24, 70, 6), GREY);
      part(ctx, R(-12, -34, 24, 9, 3), T);
      part(ctx, R(-15, -64, 30, 12, 5), DARK);
    });
    tread(ctx, 12, 94, 104, 30);
    part(ctx, R(18, 66, 92, 38, 14), T);
    part(ctx, E(52, 66, 26, 16), CREAM);
    eye(ctx, 62, 66, 7, 1);
  } else {
    const back = view === 'back';
    flag(ctx, T, 100, 70, 40, 1);
    part(ctx, R(50, 10, 28, 66, 6), GREY);
    part(ctx, R(50, 36, 28, 9, 3), T);
    part(ctx, E(64, 12, 18, 8), DARK);
    ctx.beginPath();
    ctx.ellipse(64, 12, 9, 4, 0, 0, Math.PI * 2);
    ctx.fillStyle = NAVY;
    ctx.fill();
    treadFront(ctx, 8, 84, 30, 40);
    treadFront(ctx, 90, 84, 30, 40);
    part(ctx, R(20, 68, 88, 40, 15), T);
    part(ctx, E(64, 70, 26, 16), CREAM);
    if (!back) {
      cheeks(ctx, 64, 77, 19);
      eye(ctx, 64, 70, 8);
      mouth(ctx, 64, 79, 5);
    }
  }
};

const drawStompy: Drawer = (ctx, view, T) => {
  if (view === 'side') {
    flag(ctx, T, 20, 44, 12, -1);
    // far legs (darker), then body, then near legs
    part(ctx, R(38, 76, 20, 46, 8), DARK);
    part(ctx, R(98, 76, 20, 46, 8), DARK);
    part(ctx, R(32, 112, 32, 12, 6), DARK);
    part(ctx, R(92, 112, 32, 12, 6), DARK);
    part(ctx, R(12, 44, 104, 42, 18), T);
    part(ctx, R(14, 76, 20, 46, 8), GREY);
    part(ctx, R(74, 76, 20, 46, 8), GREY);
    part(ctx, R(8, 112, 32, 12, 6), DARK);
    part(ctx, R(68, 112, 32, 12, 6), DARK);
    part(ctx, E(100, 58, 17, 15), CREAM);
    eye(ctx, 106, 56, 8, 1);
    // giant cannon
    part(ctx, R(50, 14, 74, 24, 10), DARK);
    part(ctx, R(112, 8, 12, 36, 5), GREY);
    part(ctx, E(50, 34, 26, 20), GREY);
  } else {
    const back = view === 'back';
    flag(ctx, T, 108, 46, 14, 1);
    part(ctx, R(30, 76, 20, 46, 8), DARK);
    part(ctx, R(78, 76, 20, 46, 8), DARK);
    part(ctx, R(24, 112, 32, 12, 6), DARK);
    part(ctx, R(72, 112, 32, 12, 6), DARK);
    part(ctx, R(14, 46, 100, 44, 18), T);
    part(ctx, R(8, 70, 26, 52, 10), GREY);
    part(ctx, R(94, 70, 26, 52, 10), GREY);
    part(ctx, R(2, 112, 38, 12, 6), DARK);
    part(ctx, R(88, 112, 38, 12, 6), DARK);
    part(ctx, E(64, 66, 26, 16), CREAM);
    if (back) {
      part(ctx, E(64, 32, 24, 22), GREY);
      part(ctx, E(64, 28, 12, 10), DARK);
    } else {
      cheeks(ctx, 64, 73, 19);
      eye(ctx, 64, 66, 9);
      mouth(ctx, 64, 76, 5);
      part(ctx, E(64, 30, 28, 26), GREY);
      muzzle(ctx, 64, 30, 20);
    }
  }
};

const DRAWERS: Record<UnitKind, Drawer> = {
  zippy: drawZippy,
  pip: drawPip,
  patch: drawPatch,
  shelly: drawShelly,
  bruno: drawBruno,
  sparky: drawSparky,
  boomer: drawBoomer,
  stompy: drawStompy,
};

const OUTLINE_PX = 2.2;

function newCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

/** Bounding box of the non-transparent pixels, or null when empty. */
function alphaBounds(ctx: Ctx): { x: number; y: number; w: number; h: number } | null {
  const d = ctx.getImageData(0, 0, SIZE, SIZE).data;
  let x0 = SIZE, y0 = SIZE, x1 = -1, y1 = -1;
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      if (d[(y * SIZE + x) * 4 + 3]! > 128) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/** Battered look, painted over the finished art but clipped to its silhouette. */
function wreckOverlay(ctx: Ctx, kind: UnitKind): void {
  const b = alphaBounds(ctx);
  if (!b) return;
  const px = (f: number): number => b.x + b.w * f;
  const py = (f: number): number => b.y + b.h * f;
  const flip = kind.length % 2 === 0 ? 1 : -1; // vary the layout a little per kind
  ctx.save();
  ctx.globalCompositeOperation = 'source-atop';
  ctx.fillStyle = 'rgba(70,30,50,0.10)';
  ctx.fillRect(0, 0, SIZE, SIZE);
  // soot / scorch smudges
  for (const [fx, fy, r] of [[0.5 - 0.3 * flip, 0.78, 15], [0.5 + 0.3 * flip, 0.5, 12], [0.5, 0.2, 10]] as const) {
    const g = ctx.createRadialGradient(px(fx), py(fy), 1, px(fx), py(fy), r);
    g.addColorStop(0, 'rgba(25,18,35,0.55)');
    g.addColorStop(1, 'rgba(25,18,35,0)');
    ctx.fillStyle = g;
    ctx.fillRect(px(fx) - r, py(fy) - r, r * 2, r * 2);
  }
  // dark dent arcs with a pale rim
  for (const [fx, fy, r, a] of [[0.5 + 0.22 * flip, 0.42, 9, 0.3], [0.5 - 0.26 * flip, 0.62, 7, 3.4]] as const) {
    ctx.lineCap = 'round';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(29,35,66,0.6)';
    ctx.beginPath();
    ctx.arc(px(fx), py(fy), r, a, a + 2.2);
    ctx.stroke();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.beginPath();
    ctx.arc(px(fx) + 1.5, py(fy) + 1.5, r, a + 0.2, a + 1.8);
    ctx.stroke();
  }
  // crack lines
  ctx.lineWidth = 2;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = NAVY;
  for (const pts of [
    [[0.5 + 0.12 * flip, 0.3], [0.5 + 0.17 * flip, 0.4], [0.5 + 0.1 * flip, 0.47], [0.5 + 0.2 * flip, 0.56]],
    [[0.5 - 0.3 * flip, 0.5], [0.5 - 0.22 * flip, 0.56], [0.5 - 0.27 * flip, 0.66]],
  ] as const) {
    ctx.beginPath();
    pts.forEach(([fx, fy], i) => (i === 0 ? ctx.moveTo(px(fx!), py(fy!)) : ctx.lineTo(px(fx!), py(fy!))));
    ctx.stroke();
  }
  ctx.restore();
  // tape / bandage patch
  ctx.save();
  ctx.translate(px(0.27), py(0.7));
  ctx.rotate(-0.4);
  ctx.fillStyle = '#f6ecd2';
  ctx.strokeStyle = NAVY;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(-13, -5.5, 26, 11, 3);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#dccfa8';
  for (const dx of [-7, 0, 7]) ctx.fillRect(dx - 1, -2.5, 2, 5);
  ctx.restore();
  // notches bitten out of the outline (top edge and right edge)
  const d = ctx.getImageData(0, 0, SIZE, SIZE).data;
  const opaque = (x: number, y: number): boolean => d[(y * SIZE + x) * 4 + 3]! > 128;
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  const nx = Math.round(px(0.5 + 0.12 * flip));
  for (let y = 0; y < SIZE; y++) {
    if (opaque(nx, y)) {
      for (const [dx, dy, r] of [[0, 1, 4.5], [5, 2, 3], [-4, 3, 2.5]] as const) {
        ctx.beginPath();
        ctx.arc(nx + dx, y + dy, r, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
  }
  const ny = Math.round(py(0.55));
  for (let x = SIZE - 1; x >= 0; x--) {
    if (opaque(x, ny)) {
      for (const [dx, dy, r] of [[-1, 0, 4.5], [0, 5, 3]] as const) {
        ctx.beginPath();
        ctx.arc(x + dx, ny + dy, r, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
  }
  ctx.restore();
}

/** Draw one finished frame: art, optional wreck damage, thick silhouette outline, optional white flash. */
function renderFrame(kind: UnitKind, side: Side, view: FrameView, wrecked: boolean, flash: boolean): HTMLCanvasElement {
  const art = newCanvas(SIZE, SIZE);
  const actx = art.getContext('2d', { willReadFrequently: true })!;
  WRECK = wrecked;
  VIEW = view;
  try {
    DRAWERS[kind](actx, view, TEAM[side]);
  } finally {
    WRECK = false;
  }
  if (wrecked) wreckOverlay(actx, kind);

  // Silhouette in navy, stamped around the art to give the outer edge a thicker outline.
  const sil = newCanvas(SIZE, SIZE);
  const sctx = sil.getContext('2d')!;
  sctx.drawImage(art, 0, 0);
  sctx.globalCompositeOperation = 'source-in';
  sctx.fillStyle = NAVY;
  sctx.fillRect(0, 0, SIZE, SIZE);

  const out = newCanvas(SIZE, SIZE);
  const ctx = out.getContext('2d')!;
  const N = 16;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    ctx.drawImage(sil, Math.cos(a) * OUTLINE_PX, Math.sin(a) * OUTLINE_PX);
  }
  ctx.drawImage(art, 0, 0);
  if (flash) {
    // Keep only the silhouette (alpha), painted white.
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, SIZE, SIZE);
    ctx.globalCompositeOperation = 'source-over';
  }
  return out;
}

function makeTexture(kind: UnitKind, side: Side, view: FrameView, wrecked: boolean, flash = false): THREE.Texture {
  const tex = new THREE.CanvasTexture(renderFrame(kind, side, view, wrecked, flash));
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

const cache = new Map<string, UnitFrames>();

/** Procedurally drawn on canvas; cached per (kind, side, wrecked). */
export function getUnitFrames(kind: UnitKind, side: Side, wrecked = false): UnitFrames {
  const key = `${kind}:${side}:${wrecked ? 1 : 0}`;
  let f = cache.get(key);
  if (!f) {
    f = {
      front: makeTexture(kind, side, 'front', wrecked),
      back: makeTexture(kind, side, 'back', wrecked),
      side: makeTexture(kind, side, 'side', wrecked),
    };
    cache.set(key, f);
  }
  return f;
}

const flashCache = new Map<string, UnitFrames>();

/** White-silhouette versions of the same three frames (hit flash overlay); cached per (kind, side, wrecked). */
export function getFlashFrames(kind: UnitKind, side: Side, wrecked = false): UnitFrames {
  const key = `${kind}:${side}:${wrecked ? 1 : 0}`;
  let f = flashCache.get(key);
  if (!f) {
    f = {
      front: makeTexture(kind, side, 'front', wrecked, true),
      back: makeTexture(kind, side, 'back', wrecked, true),
      side: makeTexture(kind, side, 'side', wrecked, true),
    };
    flashCache.set(key, f);
  }
  return f;
}

const PORTRAIT_PX = 96;
const portraitCache = new Map<string, string>();

/** PNG data URL of the unit's front view cropped to a 96 x 96 square (transparent background); '' without a DOM. */
export function unitPortrait(kind: UnitKind, side: Side, wrecked = false): string {
  if (typeof document === 'undefined') return '';
  if (isV2()) {
    const m = modelPortrait(kind, side, wrecked);
    if (m !== '') return m;
  }
  const key = `${kind}:${side}:${wrecked ? 1 : 0}`;
  const hit = portraitCache.get(key);
  if (hit !== undefined) return hit;
  let url = '';
  try {
    const frame = renderFrame(kind, side, 'front', wrecked, false);
    const b = alphaBounds(frame.getContext('2d')!) ?? { x: 0, y: 0, w: SIZE, h: SIZE };
    const out = newCanvas(PORTRAIT_PX, PORTRAIT_PX);
    const ctx = out.getContext('2d')!;
    const pad = 4;
    const k = (PORTRAIT_PX - pad * 2) / Math.max(b.w, b.h);
    const dw = b.w * k;
    const dh = b.h * k;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(frame, b.x, b.y, b.w, b.h, (PORTRAIT_PX - dw) / 2, (PORTRAIT_PX - dh) / 2, dw, dh);
    url = out.toDataURL('image/png');
  } catch {
    url = '';
  }
  portraitCache.set(key, url);
  return url;
}

/** Pure: width of a bar's fill for a 0..1 fraction (clamped, NaN counts as 0). */
export function barFillWidth(frac: number, fullWidth: number): number {
  if (!(frac > 0)) return 0;
  return Math.min(1, frac) * fullWidth;
}

/** Canvas row of the feet, as a fraction up from the bottom of the texture (for anchoring). */
export const FRAME_FOOT_ANCHOR = (SIZE - GROUND) / SIZE;
