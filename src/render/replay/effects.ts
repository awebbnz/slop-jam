// Replay effects layer (S4-C): projectiles, landing markers, bursts, damage numbers, death puffs,
// XP stars and shield bubbles. Everything is a pure function of the frame (t, timeline, units):
// each effect is derived from timeline.shotsAt(t) and timeline.eventsIn(t - window, t), with the
// age (t - event.tick) driving its animation. All objects are pooled; nothing is created per frame
// except cached text textures.
import * as THREE from 'three';
import { UNITS } from '../../data/units';
import type { HeightMap, WeaponKind } from '../../sim/types';
import { TILE_SIZE, groundYAt, milliToTile, tileCenterX, tileCenterZ } from '../layout';
import { unitGroundY } from './pose';
import { shotAimAt } from './types';
import type { ReplayShot, ReplayTimeline, ReplayUnitInfo, ReplayUnitState } from './types';

export interface EffectsFrame {
  /** Playback time in ticks (float). */
  readonly t: number;
  readonly timeline: ReplayTimeline;
  /** timeline.unitsAt(t), ascending id (dead units included, alive = false). */
  readonly units: readonly ReplayUnitState[];
}
export interface EffectsLayer {
  readonly object: THREE.Group;
  /** Draw the effects for time t. cameraYaw is in the layout.ts convention (for billboards if needed). */
  update(frame: EffectsFrame, cameraYaw: number): void;
  dispose(): void;
}

// ---- tuning -------------------------------------------------------------------------------

const NAVY = 0x1d2342;
const TEAM_COLOR = { A: 0xff8a3d, B: 0x2fc4c4 } as const;

const LAND_WINDOW = 12;
const SHIELD_WINDOW = 8;
const DAMAGE_WINDOW = 24;
const DIE_WINDOW = 30;
const XP_WINDOW = 24;
const PROC_WINDOW = 24;
/** Ticks a proc ring takes to reach its full radius. */
const PROC_GROW_TICKS = 10;
/** Ticks a status marker takes to pop in after its `since`. */
const STATUS_POP_TICKS = 3;

const MAX_SHOTS = 64;
const TRAIL_DOTS = 4;
const MAX_MARKERS = 32;
const MAX_FX = 256;
const MAX_NUMBERS = 160;
const MAX_XP = 32;
const MAX_CAPS = 16;
const MAX_DOMES = 12;
const MAX_PROC_RINGS = 12;
const MAX_STATUS_FX = 160;
const MAX_GOO = 16;

// ---- pure helpers (exported for tests) -------------------------------------------------------

/** Peak arc height in world units by weapon. */
export function arcHeightFor(weapon: WeaponKind): number {
  switch (weapon) {
    case 'mg':
    case 'melee':
      return 0;
    case 'missile':
      return 0.6;
    case 'bomb':
      return 1.5;
    case 'artillery':
      return 3;
  }
}

/** Flight progress 0..1 of a shot at time t. */
export function shotProgress(t: number, fireTick: number, landTick: number): number {
  const p = (t - fireTick) / Math.max(1, landTick - fireTick);
  return p < 0 ? 0 : p > 1 ? 1 : p;
}

/** Deterministic hash of three integers to [0, 1). */
export function hash01(a: number, b: number, c: number): number {
  let h = Math.imul(a | 0, 0x9e3779b1) ^ Math.imul(b | 0, 0x85ebca6b) ^ Math.imul(c | 0, 0xc2b2ae35);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  h = Math.imul(h, 0x297a2d39);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function easeOut(u: number): number {
  const v = 1 - clamp01(u);
  return 1 - v * v * v;
}

/** Opacity that stays 1 until `from` (0..1 of life) then fades to 0 at the end of life. */
export function lifeOpacity(age: number, life: number, from = 0.6): number {
  const u = age / life;
  return u <= from ? 1 : clamp01(1 - (u - from) / (1 - from));
}

/** Radius (tiles) of a proc ring `age` ticks after the proc: ~0.3 growing to radiusTiles with ease-out; 0 for radius 0. */
export function procRingRadius(age: number, radiusTiles: number): number {
  if (!(radiusTiles > 0)) return 0;
  const start = Math.min(0.3, radiusTiles);
  return start + (radiusTiles - start) * easeOut(age / PROC_GROW_TICKS);
}

/** Ring colour (0xRRGGBB) for an upgrade proc; white for unknown ids. */
export function procColor(effectId: string): number {
  switch (effectId) {
    case 'earthquake':
      return 0xc9a46a;
    case 'reactive_armour':
      return 0xff6b3d;
    case 'emergency_repair':
      return 0x7dff8a;
    case 'afterimage':
      return 0xbdeaff;
    default:
      return 0xffffff;
  }
}

/** Point k of n evenly spaced on the unit circle at time t (ticks), turning with t. Written to `out` (x, z). */
export function orbitOffset(t: number, k: number, n: number, out: { x: number; z: number } = { x: 0, z: 0 }): { x: number; z: number } {
  const a = t * 0.3 + (k * Math.PI * 2) / Math.max(1, n);
  out.x = Math.cos(a);
  out.z = Math.sin(a);
  return out;
}

// ---- textures ---------------------------------------------------------------------------------

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function finishTex(c: HTMLCanvasElement): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** White disc with a navy rim (tinted by material colour). */
function makeDotTexture(): THREE.CanvasTexture {
  const [c, g] = makeCanvas(64, 64);
  g.fillStyle = '#1d2342';
  g.beginPath();
  g.arc(32, 32, 30, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#ffffff';
  g.beginPath();
  g.arc(32, 32, 23, 0, Math.PI * 2);
  g.fill();
  return finishTex(c);
}

/** Plain soft white disc, no outline (trails, sparkles). */
function makeSoftTexture(): THREE.CanvasTexture {
  const [c, g] = makeCanvas(64, 64);
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 30);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.5, 'rgba(255,255,255,0.8)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return finishTex(c);
}

/** Five-point star, white fill, navy outline (tinted by material colour). */
function makeStarTexture(): THREE.CanvasTexture {
  const [c, g] = makeCanvas(96, 96);
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? 44 : 20;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const x = 48 + Math.cos(a) * r;
    const y = 50 + Math.sin(a) * r;
    if (i === 0) g.moveTo(x, y);
    else g.lineTo(x, y);
  }
  g.closePath();
  g.lineJoin = 'round';
  g.lineWidth = 9;
  g.strokeStyle = '#1d2342';
  g.stroke();
  g.fillStyle = '#ffffff';
  g.fill();
  return finishTex(c);
}

function makeTextTexture(text: string, fill: string): THREE.CanvasTexture {
  const [c, g] = makeCanvas(128, 64);
  g.font = "bold 46px 'Arial Rounded MT Bold', 'Trebuchet MS', 'Verdana', sans-serif";
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  g.lineWidth = 11;
  g.strokeStyle = '#1d2342';
  g.strokeText(text, 64, 34);
  g.fillStyle = fill;
  g.fillText(text, 64, 34);
  return finishTex(c);
}

// ---- pools ------------------------------------------------------------------------------------

class SpritePool {
  readonly sprites: THREE.Sprite[] = [];
  private used = 0;
  constructor(parent: THREE.Object3D, size: number, tex: THREE.Texture, depthTest: boolean, renderOrder: number) {
    for (let i = 0; i < size; i++) {
      const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, depthTest });
      const s = new THREE.Sprite(mat);
      s.visible = false;
      s.renderOrder = renderOrder;
      s.frustumCulled = false;
      parent.add(s);
      this.sprites.push(s);
    }
  }
  begin(): void {
    this.used = 0;
  }
  /** Next free sprite, shown and ready to be set, or null when the pool is exhausted. */
  take(
    tex: THREE.Texture,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    opacity: number,
    color: number,
    rotation = 0,
  ): THREE.Sprite | null {
    if (this.used >= this.sprites.length) return null;
    const s = this.sprites[this.used++]!;
    const m = s.material;
    m.map = tex;
    m.color.setHex(color);
    m.opacity = opacity;
    m.rotation = rotation;
    s.position.set(x, y, z);
    s.scale.set(w, h, 1);
    s.visible = true;
    return s;
  }
  end(): void {
    for (let i = this.used; i < this.sprites.length; i++) this.sprites[i]!.visible = false;
  }
  dispose(): void {
    for (const s of this.sprites) s.material.dispose();
  }
}

interface MarkerMeshes {
  readonly outline: THREE.Mesh;
  readonly ring: THREE.Mesh;
  readonly disc: THREE.Mesh;
}

const MARKER_Y = 0.03;

// ---- the layer --------------------------------------------------------------------------------

export function createEffectsLayer(map: HeightMap): EffectsLayer {
  const root = new THREE.Group();
  root.name = 'replay-effects';

  const dotTex = makeDotTexture();
  const softTex = makeSoftTexture();
  const starTex = makeStarTexture();
  const textCache = new Map<string, THREE.CanvasTexture>();
  const textTex = (text: string, fill: string): THREE.CanvasTexture => {
    const key = fill + '|' + text;
    let tex = textCache.get(key);
    if (!tex) {
      tex = makeTextTexture(text, fill);
      textCache.set(key, tex);
    }
    return tex;
  };

  // Projectile heads (per-sprite material, depth tested) and trails (one additive Points object).
  const heads = new SpritePool(root, MAX_SHOTS, dotTex, true, 4);
  const trailPos = new Float32Array(MAX_SHOTS * TRAIL_DOTS * 3);
  const trailCol = new Float32Array(MAX_SHOTS * TRAIL_DOTS * 3);
  const trailGeo = new THREE.BufferGeometry();
  trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPos, 3));
  trailGeo.setAttribute('color', new THREE.BufferAttribute(trailCol, 3));
  trailGeo.setDrawRange(0, 0);
  const trailMat = new THREE.PointsMaterial({
    size: 0.09,
    sizeAttenuation: true,
    map: softTex,
    vertexColors: true,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const trails = new THREE.Points(trailGeo, trailMat);
  trails.frustumCulled = false;
  trails.renderOrder = 3;
  root.add(trails);

  // Landing markers: flat rings and discs on the ground.
  const ringOutlineGeo = new THREE.RingGeometry(0.8, 1, 40);
  const ringGeo = new THREE.RingGeometry(0.86, 0.94, 40);
  const discGeo = new THREE.CircleGeometry(1, 32);
  const markerMat = (color: number, opacity: number, order: number): THREE.MeshBasicMaterial =>
    new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2 - order,
      polygonOffsetUnits: -2 - order,
      side: THREE.DoubleSide,
    });
  const markers: MarkerMeshes[] = [];
  for (let i = 0; i < MAX_MARKERS; i++) {
    const mk = (geo: THREE.BufferGeometry, color: number, opacity: number, order: number): THREE.Mesh => {
      const m = new THREE.Mesh(geo, markerMat(color, opacity, order));
      m.rotation.x = -Math.PI / 2;
      m.renderOrder = -1 + order * 0.01;
      m.visible = false;
      m.frustumCulled = false;
      root.add(m);
      return m;
    };
    markers.push({ outline: mk(ringOutlineGeo, NAVY, 0.85, 0), disc: mk(discGeo, 0xffffff, 0.4, 1), ring: mk(ringGeo, 0xffffff, 1, 2) });
  }

  // Generic fx sprites (bursts, sparkles, puffs) and screen-priority sprites (numbers, xp stars).
  const fx = new SpritePool(root, MAX_FX, dotTex, true, 5);
  const numbers = new SpritePool(root, MAX_NUMBERS, dotTex, false, 20);
  const xpStars = new SpritePool(root, MAX_XP, starTex, false, 21);

  // Death caps.
  const capGeo = new THREE.ConeGeometry(0.1, 0.12, 10);
  const capMats = {
    A: new THREE.MeshBasicMaterial({ color: TEAM_COLOR.A, transparent: true, depthWrite: false }),
    B: new THREE.MeshBasicMaterial({ color: TEAM_COLOR.B, transparent: true, depthWrite: false }),
  };
  const caps: THREE.Mesh[] = [];
  for (let i = 0; i < MAX_CAPS; i++) {
    const m = new THREE.Mesh(capGeo, capMats.A);
    m.visible = false;
    m.renderOrder = 6;
    m.frustumCulled = false;
    root.add(m);
    caps.push(m);
  }

  // Shield bubbles.
  const domeGeo = new THREE.SphereGeometry(1, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2);
  const shieldRingGeo = new THREE.RingGeometry(0.94, 1, 48);
  const domeMat = new THREE.MeshBasicMaterial({ color: 0x8fd8ff, transparent: true, opacity: 0.1, depthWrite: false, side: THREE.DoubleSide });
  const shieldRingMat = new THREE.MeshBasicMaterial({
    color: 0xbdeaff,
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const domes: { dome: THREE.Mesh; ring: THREE.Mesh }[] = [];
  for (let i = 0; i < MAX_DOMES; i++) {
    const dome = new THREE.Mesh(domeGeo, domeMat);
    const ring = new THREE.Mesh(shieldRingGeo, shieldRingMat);
    ring.rotation.x = -Math.PI / 2;
    dome.visible = ring.visible = false;
    dome.renderOrder = 2;
    ring.renderOrder = -0.5;
    dome.frustumCulled = ring.frustumCulled = false;
    root.add(dome, ring);
    domes.push({ dome, ring });
  }

  // Proc rings: outline + ring + faint disc on the ground, one set per slot.
  const procRingGeo = new THREE.RingGeometry(0.94, 1, 64);
  const procOutlineGeo = new THREE.RingGeometry(0.92, 1.035, 64);
  const procMeshes: MarkerMeshes[] = [];
  for (let i = 0; i < MAX_PROC_RINGS; i++) {
    const mk = (geo: THREE.BufferGeometry, color: number, opacity: number, order: number): THREE.Mesh => {
      const m = new THREE.Mesh(geo, markerMat(color, opacity, order));
      m.rotation.x = -Math.PI / 2;
      m.renderOrder = -0.8 + order * 0.01;
      m.visible = false;
      m.frustumCulled = false;
      root.add(m);
      return m;
    };
    procMeshes.push({ outline: mk(procOutlineGeo, NAVY, 0.8, 0), disc: mk(discGeo, 0xffffff, 0.2, 1), ring: mk(procRingGeo, 0xffffff, 1, 2) });
  }
  // Status markers: sprites (stars, drips) and flat goo discs under slowed units.
  const statusFx = new SpritePool(root, MAX_STATUS_FX, dotTex, true, 5);
  const gooMeshes: THREE.Mesh[] = [];
  for (let i = 0; i < MAX_GOO; i++) {
    const m = new THREE.Mesh(discGeo, markerMat(0x2fbf8f, 0.5, 1));
    m.rotation.x = -Math.PI / 2;
    m.renderOrder = -0.9;
    m.visible = false;
    m.frustumCulled = false;
    root.add(m);
    gooMeshes.push(m);
  }
  const orbit = { x: 0, z: 0 };

  // Per-timeline lookups (rebuilt only when the timeline object changes).
  let cachedTimeline: ReplayTimeline | null = null;
  const shotById = new Map<number, ReplayShot>();
  const infoById = new Map<number, ReplayUnitInfo>();
  const stateById = new Map<number, ReplayUnitState>();

  function prepare(tl: ReplayTimeline): void {
    if (cachedTimeline === tl) return;
    cachedTimeline = tl;
    shotById.clear();
    infoById.clear();
    for (const s of tl.shots) shotById.set(s.projectileId, s);
    for (const u of tl.units) infoById.set(u.id, u);
  }

  const unitWorld = { x: 0, y: 0, z: 0 };
  function placeUnit(u: ReplayUnitState): void {
    unitWorld.x = tileCenterX(map, u.cx);
    unitWorld.z = tileCenterZ(map, u.cy);
    unitWorld.y = unitGroundY(map, u);
  }

  // Scratch for the shot path.
  const P = { x: 0, y: 0, z: 0 };
  const AIM = { x: 0, y: 0 };
  function shotPoint(
    fx0: number,
    fy0: number,
    fz0: number,
    tx: number,
    ty: number,
    tz: number,
    arc: number,
    p: number,
  ): void {
    P.x = fx0 + (tx - fx0) * p;
    P.z = fz0 + (tz - fz0) * p;
    P.y = fy0 + (ty - fy0) * p + arc * 4 * p * (1 - p);
  }

  function update(frame: EffectsFrame, cameraYaw: number): void {
    const { t, timeline, units } = frame;
    prepare(timeline);
    stateById.clear();
    for (const u of units) stateById.set(u.info.id, u);

    heads.begin();
    fx.begin();
    numbers.begin();
    xpStars.begin();
    statusFx.begin();
    let procCount = 0;

    // ---- shots and markers -----------------------------------------------------------------
    const shots = timeline.shotsAt(t);
    let trailCount = 0;
    let markerCount = 0;
    for (const shot of shots) {
      const flight = shot.landTick - shot.fireTick;
      const p = shotProgress(t, shot.fireTick, shot.landTick);
      const fromX = tileCenterX(map, shot.fromX);
      const fromZ = tileCenterZ(map, shot.fromY);
      const fromY = groundYAt(map, shot.fromX, shot.fromY) + 0.35;
      // The landing point moves while a homing missile is re-aimed ('aim' events).
      shotAimAt(shot, t, AIM);
      const toX = tileCenterX(map, AIM.x);
      const toZ = tileCenterZ(map, AIM.y);
      const toGround = groundYAt(map, AIM.x, AIM.y);
      const arc = arcHeightFor(shot.weapon);
      const tracer = flight <= 1;
      const teamCol = TEAM_COLOR[shot.side];

      // Marker.
      if (shot.weapon !== 'mg' && shot.weapon !== 'melee' && t >= shot.fireTick && t < shot.landTick && markerCount < MAX_MARKERS) {
        const mk = markers[markerCount++]!;
        const radius = (shot.splashRadius > 0 ? shot.splashRadius : 0.4) * TILE_SIZE;
        const pulse = 1 + 0.03 * Math.sin((t - shot.fireTick) * 0.7);
        const fill = clamp01((t - shot.fireTick) / Math.max(1, flight));
        const y = toGround + MARKER_Y;
        for (const m of [mk.outline, mk.ring, mk.disc]) {
          m.visible = true;
          m.position.set(toX, y, toZ);
        }
        mk.outline.scale.setScalar(radius * 1.06 * pulse);
        mk.ring.scale.setScalar(radius * pulse);
        (mk.ring.material as THREE.MeshBasicMaterial).color.setHex(teamCol);
        mk.disc.scale.setScalar(Math.max(0.001, radius * 0.88 * fill * pulse));
        const dm = mk.disc.material as THREE.MeshBasicMaterial;
        dm.color.setHex(teamCol);
        dm.opacity = 0.3 + 0.25 * fill;
      }

      // Head and trail.
      if (shot.weapon === 'melee') continue; // drawn as a swing burst from the 'land' event below
      const headSize = shot.weapon === 'mg' ? 0.15 : shot.weapon === 'missile' ? 0.2 : shot.weapon === 'bomb' ? 0.26 : 0.3;
      const headColor =
        shot.weapon === 'mg' ? 0xfff3a8 : shot.weapon === 'missile' ? 0xffb347 : shot.weapon === 'bomb' ? 0x8a9bd8 : 0xffd23f;
      const ty = toGround + 0.1;
      shotPoint(fromX, fromY, fromZ, toX, ty, toZ, arc, p);
      heads.take(dotTex, P.x, P.y, P.z, headSize, headSize, 1, headColor);
      const step = tracer ? 0.16 : 0.04;
      const smoke = shot.weapon !== 'mg';
      for (let k = 1; k <= TRAIL_DOTS && trailCount < MAX_SHOTS * TRAIL_DOTS; k++) {
        const q = p - k * step;
        if (q < 0) break;
        shotPoint(fromX, fromY, fromZ, toX, ty, toZ, arc, q);
        const o = trailCount * 3;
        trailPos[o] = P.x;
        trailPos[o + 1] = P.y;
        trailPos[o + 2] = P.z;
        const f = 1 - k / (TRAIL_DOTS + 1);
        // Additive blending: darker colour = more transparent.
        const g = smoke ? 0.75 : 1;
        trailCol[o] = f * g;
        trailCol[o + 1] = f * (smoke ? 0.75 : 0.95);
        trailCol[o + 2] = f * (smoke ? 0.72 : 0.55);
        trailCount++;
      }
    }
    for (let i = markerCount; i < MAX_MARKERS; i++) {
      const mk = markers[i]!;
      if (!mk.outline.visible) break; // visible ones are always a prefix
      mk.outline.visible = mk.ring.visible = mk.disc.visible = false;
    }
    heads.end();
    trailGeo.setDrawRange(0, trailCount);
    (trailGeo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (trailGeo.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;

    // ---- landing bursts ----------------------------------------------------------------------
    const lands = timeline.eventsIn(t - LAND_WINDOW, t);
    // ---- everything else reads from the longest window once ----------------------------------
    const recent = timeline.eventsIn(t - Math.max(DAMAGE_WINDOW, DIE_WINDOW, XP_WINDOW, PROC_WINDOW), t);

    for (const e of lands) {
      if (e.type === 'land') {
        const age = t - e.tick;
        const shot = shotById.get(e.projectileId);
        const rt = (shot ? shot.splashRadius : 0) * TILE_SIZE;
        const wx = tileCenterX(map, milliToTile(e.milliX));
        const wz = tileCenterZ(map, milliToTile(e.milliY));
        const wy = groundYAt(map, milliToTile(e.milliX), milliToTile(e.milliY)) + 0.15;
        if (e.weapon === 'melee') {
          // Wrench swing: a warm star bonk with a few flung sparks, ~0.3 s (6 ticks).
          const life = 6;
          if (age < life) {
            const u = age / life;
            const sz = 0.3 + 0.35 * easeOut(u);
            fx.take(starTex, wx, wy + 0.5, wz, sz, sz, 1 - u * u, 0xffc247, age * 0.5);
            const inner = sz * 0.55;
            fx.take(starTex, wx, wy + 0.5, wz, inner, inner, 1 - u, 0xffffff, -age * 0.6);
            const baseAng = hash01(e.projectileId, e.tick, 3) * 6.283;
            for (let k = 0; k < 4; k++) {
              const ang = baseAng + (k * Math.PI) / 2;
              const d = 0.15 + 0.4 * easeOut(u);
              fx.take(dotTex, wx + Math.cos(ang) * d, wy + 0.5 + 0.15 * u, wz + Math.sin(ang) * d, 0.1, 0.1, 1 - u, 0xffa13d);
            }
          }
          continue;
        }
        if (e.weapon === 'mg' || rt <= 0) {
          const life = 5;
          if (age < life) {
            const u = age / life;
            const sz = 0.16 + 0.2 * easeOut(u);
            fx.take(starTex, wx, wy + 0.1, wz, sz, sz, 1 - u * u, 0xfff3a8, age * 0.4);
          }
          continue;
        }
        const u = age / LAND_WINDOW;
        const big = rt * 1.5 * (0.35 + 0.65 * easeOut(u * 1.6));
        fx.take(starTex, wx, wy + rt * 0.3, wz, big, big, 1 - u * u, 0xffe45c, age * 0.12);
        const inner = big * 0.6;
        fx.take(starTex, wx, wy + rt * 0.35, wz, inner, inner, 1 - u, 0xffffff, -age * 0.15);
        const baseAng = hash01(e.projectileId, e.tick, 7) * 6.283;
        for (let k = 0; k < 6; k++) {
          const ang = baseAng + (k * Math.PI) / 3;
          const d = rt * (0.3 + 1.0 * easeOut(u));
          const sz = rt * 0.4 * (1 - u * 0.7);
          const col = k % 3 === 0 ? 0xffffff : k % 3 === 1 ? 0xffb02e : 0xff7a2f;
          fx.take(dotTex, wx + Math.cos(ang) * d, wy + rt * 0.25 + u * rt * 0.4, wz + Math.sin(ang) * d, sz, sz, 1 - u * u, col);
        }
      }
    }

    // ---- recent events: shield sparkle, damage, heal, die, xp -------------------------------------
    let ordinal = 0;
    let lastTick = -1;
    let lastTarget = -1;
    for (const e of recent) {
      const age = t - e.tick;
      if (e.type === 'shield') {
        if (age >= SHIELD_WINDOW) continue;
        const target = stateById.get(e.targetId);
        if (!target) continue;
        placeUnit(target);
        const u = age / SHIELD_WINDOW;
        const sz = 0.3 * (0.5 + easeOut(u));
        fx.take(starTex, unitWorld.x, unitWorld.y + 0.65, unitWorld.z, sz, sz, 1 - u, 0x7fd0ff, age * 0.5);
        for (let k = 0; k < 3; k++) {
          const ang = hash01(e.tick, e.targetId, k) * 6.283;
          const d = 0.15 + 0.35 * easeOut(u);
          fx.take(softTex, unitWorld.x + Math.cos(ang) * d, unitWorld.y + 0.65 + 0.2 * u, unitWorld.z + Math.sin(ang) * d, 0.12, 0.12, 1 - u, 0xbdeaff);
        }
        continue;
      }
      if (e.type === 'damage' || e.type === 'heal') {
        if (age >= DAMAGE_WINDOW) continue;
        const target = stateById.get(e.targetId);
        if (!target) continue;
        // Ordinal among events of the same tick and target keeps the sideways spread stable.
        if (e.tick === lastTick && e.targetId === lastTarget) ordinal++;
        else {
          ordinal = 0;
          lastTick = e.tick;
          lastTarget = e.targetId;
        }
        placeUnit(target);
        const isHeal = e.type === 'heal';
        const splash = e.type === 'damage' && e.splash;
        const text = (isHeal ? '+' : '') + String(e.amount);
        const tex = textTex(text, isHeal ? '#7dff8a' : '#ffffff');
        const rise = 0.6 * easeOut(age / DAMAGE_WINDOW);
        const side = (hash01(e.tick, e.targetId, e.amount + ordinal * 31) - 0.5) * 0.5;
        const scale = (splash ? 0.8 : 1) * (age < 3 ? 0.6 + (0.4 * age) / 3 + 0.15 * Math.sin((age / 3) * Math.PI) : 1);
        const h = 0.3 * scale;
        numbers.take(
          tex,
          unitWorld.x + side + ordinal * 0.08,
          unitWorld.y + 1.05 + rise + ordinal * 0.12,
          unitWorld.z,
          h * 2,
          h,
          lifeOpacity(age, DAMAGE_WINDOW, 0.65),
          0xffffff,
        );
        continue;
      }
      if (e.type === 'die') {
        if (age >= DIE_WINDOW) continue;
        const dead = stateById.get(e.id);
        if (!dead) continue;
        placeUnit(dead);
        const u = age / DIE_WINDOW;
        const op = lifeOpacity(age, DIE_WINDOW, 0.55);
        const eo = easeOut(u * 1.3);
        for (let k = 0; k < 6; k++) {
          const ang = (k / 6) * 6.283 + hash01(e.id, e.tick, k) * 0.6;
          const d = (0.25 + 0.5 * hash01(e.id, k, 3)) * eo * 1.4;
          const sz = 0.22 * (1 - u * 0.5);
          fx.take(starTex, unitWorld.x + Math.cos(ang) * d, unitWorld.y + 0.5 + 0.3 * eo + 0.3 * u, unitWorld.z + Math.sin(ang) * d, sz, sz, op, k % 2 ? 0xffe45c : 0xffffff, age * 0.2 * (k % 2 ? 1 : -1));
        }
        for (let k = 0; k < 5; k++) {
          const ang = (k / 5) * 6.283 + hash01(e.id, e.tick, 20 + k);
          const d = (0.1 + 0.35 * hash01(e.id, k, 9)) * eo;
          const sz = 0.3 + 0.35 * eo;
          fx.take(dotTex, unitWorld.x + Math.cos(ang) * d, unitWorld.y + 0.35 + 0.4 * u + 0.1 * k * 0.3, unitWorld.z + Math.sin(ang) * d, sz, sz, op * 0.85, 0xb8bccc);
        }
        // Cap: pops up and falls back.
        const slot = capSlot++;
        if (slot < MAX_CAPS) {
          const cap = caps[slot]!;
          cap.visible = true;
          cap.material = capMats[dead.info.side];
          const drift = (hash01(e.id, e.tick, 77) - 0.5) * 0.7;
          cap.position.set(unitWorld.x + drift * u, unitWorld.y + 0.45 + 1.1 * 4 * u * (1 - u), unitWorld.z + drift * 0.5 * u);
          cap.rotation.set(age * 0.45, age * 0.3, age * 0.25);
          const s = 1 - clamp01((u - 0.8) / 0.2);
          cap.scale.setScalar(Math.max(0.01, s));
        }
        continue;
      }
      if (e.type === 'proc') {
        if (age >= PROC_WINDOW) continue;
        const carrier = stateById.get(e.id);
        if (!carrier) continue;
        placeUnit(carrier);
        const ux = unitWorld.x;
        const uy = unitWorld.y;
        const uz = unitWorld.z;
        const col = procColor(e.effectId);
        const radiusTiles = e.radiusMilli / 1000;
        const u = age / PROC_WINDOW;
        const fade = lifeOpacity(age, PROC_WINDOW, 0.5);
        if (radiusTiles > 0 && procCount < MAX_PROC_RINGS) {
          const mk = procMeshes[procCount++]!;
          const rw = procRingRadius(age, radiusTiles) * TILE_SIZE;
          const y = uy + 0.04;
          for (const m of [mk.outline, mk.ring, mk.disc]) {
            m.visible = true;
            m.position.set(ux, y, uz);
          }
          mk.outline.scale.setScalar(Math.max(0.001, rw));
          mk.ring.scale.setScalar(Math.max(0.001, rw));
          mk.disc.scale.setScalar(Math.max(0.001, rw * 0.97));
          const rm = mk.ring.material as THREE.MeshBasicMaterial;
          rm.color.setHex(col);
          rm.opacity = fade;
          (mk.outline.material as THREE.MeshBasicMaterial).opacity = 0.8 * fade;
          const dm = mk.disc.material as THREE.MeshBasicMaterial;
          dm.color.setHex(col);
          dm.opacity = 0.22 * fade;
        }
        const rwNow = procRingRadius(age, radiusTiles) * TILE_SIZE;
        switch (e.effectId) {
          case 'earthquake': {
            // Dust puffs kicked up around the edge of the ring.
            for (let k = 0; k < 10; k++) {
              const ang = (k / 10) * 6.283 + hash01(e.id, e.tick, k) * 0.6;
              const d = rwNow * (0.85 + 0.15 * hash01(e.id, k, 5));
              const sz = (0.14 + 0.14 * hash01(e.id, k, 11)) * (0.6 + 0.6 * easeOut(u * 1.5));
              statusFx.take(dotTex, ux + Math.cos(ang) * d, uy + 0.12 + 0.35 * easeOut(u), uz + Math.sin(ang) * d, sz, sz, 0.85 * fade, 0xd8cbb0);
            }
            break;
          }
          case 'reactive_armour': {
            const sz = 0.9 * (0.4 + 0.6 * easeOut(age / 8));
            statusFx.take(starTex, ux, uy + 0.6, uz, sz, sz, lifeOpacity(age, 14, 0.3), 0xff6b3d, age * 0.25);
            if (age < 14) {
              const bu = age / 14;
              for (let k = 0; k < 6; k++) {
                const ang = (k / 6) * 6.283 + hash01(e.id, e.tick, 40 + k);
                const d = 0.2 + 0.7 * easeOut(bu);
                const s2 = 0.2 * (1 - bu * 0.6);
                statusFx.take(starTex, ux + Math.cos(ang) * d, uy + 0.6 + 0.2 * bu, uz + Math.sin(ang) * d, s2, s2, 1 - bu * bu, k % 2 ? 0xffe45c : 0xff8a3d, age * 0.3);
              }
            }
            break;
          }
          case 'emergency_repair': {
            const tex = textTex('+', '#7dff8a');
            for (let k = 0; k < 4; k++) {
              const delay = k * 2;
              const a2 = age - delay;
              if (a2 < 0 || a2 >= 18) continue;
              const ku = a2 / 18;
              const ang = hash01(e.id, e.tick, 60 + k) * 6.283;
              const d = 0.15 + 0.2 * hash01(e.id, k, 8);
              const h = 0.24;
              numbers.take(tex, ux + Math.cos(ang) * d, uy + 0.5 + 0.8 * easeOut(ku), uz + Math.sin(ang) * d, h * 2, h, lifeOpacity(a2, 18, 0.5), 0xffffff);
            }
            break;
          }
          case 'afterimage': {
            if (age < 12) {
              const gu = age / 12;
              for (let k = 0; k < 3; k++) {
                const side = (k - 1) * (0.25 + 0.45 * easeOut(gu));
                const sz = 0.55 * (1 - gu * 0.3);
                const tex = k === 1 ? starTex : dotTex;
                statusFx.take(tex, ux + side, uy + 0.5, uz + side * 0.4, sz, sz, 0.55 * (1 - gu), k === 1 ? 0xffffff : 0xbdeaff, age * 0.2);
              }
            }
            const h = 0.3;
            numbers.take(textTex('MISS', '#bdeaff'), ux, uy + 1.05 + 0.6 * easeOut(age / PROC_WINDOW), uz, h * 2, h, lifeOpacity(age, PROC_WINDOW, 0.65), 0xffffff);
            break;
          }
          default:
            if (radiusTiles <= 0 && age < 10) {
              const bu = age / 10;
              const sz = 0.2 + 0.4 * easeOut(bu);
              statusFx.take(starTex, ux, uy + 0.6, uz, sz, sz, 1 - bu, 0xffffff, age * 0.3);
            }
        }
        continue;
      }
      if (e.type === 'xp' && e.change === 'pending') {
        if (age >= XP_WINDOW) continue;
        const killer = stateById.get(e.id);
        if (!killer) continue;
        // Victim: the matching die event of this tick (n-th xp of this killer in a tick maps to n-th die).
        let nth = 0;
        for (const x of recent) {
          if (x === e) break;
          if (x.type === 'xp' && x.change === 'pending' && x.id === e.id && x.tick === e.tick) nth++;
        }
        let victim: ReplayUnitState | undefined;
        for (const x of recent) {
          if (x.type === 'die' && x.tick === e.tick && x.killerId === e.id) {
            if (nth-- === 0) {
              victim = stateById.get(x.id);
              break;
            }
          }
        }
        placeUnit(victim ?? killer);
        const sx = unitWorld.x;
        const sy = unitWorld.y + 0.6;
        const sz0 = unitWorld.z;
        placeUnit(killer);
        const u = clamp01(age / XP_WINDOW);
        const m = u * u * (3 - 2 * u);
        const x = sx + (unitWorld.x - sx) * m;
        const z = sz0 + (unitWorld.z - sz0) * m;
        const y = sy + (unitWorld.y + 0.9 - sy) * m + 0.9 * 4 * u * (1 - u);
        const size = 0.26 * (0.8 + 0.2 * Math.sin(age * 0.8)) * (u > 0.9 ? 1 - (u - 0.9) * 6 : 1);
        xpStars.take(starTex, x, y, z, size, size, 1, 0xffd23f, age * 0.3);
      }
    }
    for (let i = capSlot; i < MAX_CAPS; i++) {
      const c = caps[i]!;
      if (!c.visible) break;
      c.visible = false;
    }
    capSlot = 0;

    fx.end();
    numbers.end();
    xpStars.end();

    // ---- proc rings: hide unused slots ---------------------------------------------------------
    for (let i = procCount; i < MAX_PROC_RINGS; i++) {
      const mk = procMeshes[i]!;
      if (!mk.outline.visible) break;
      mk.outline.visible = mk.ring.visible = mk.disc.visible = false;
    }

    // ---- status markers (alive units only) -----------------------------------------------------
    let gooCount = 0;
    const rx = -Math.cos(cameraYaw);
    const rz = -Math.sin(cameraYaw);
    for (const u of units) {
      if (!u.alive || u.statuses.length === 0) continue;
      placeUnit(u);
      const ux = unitWorld.x;
      const uy = unitWorld.y;
      const uz = unitWorld.z;
      for (const st of u.statuses) {
        const pop = easeOut((t - st.since) / STATUS_POP_TICKS);
        if (st.id === 'stunned') {
          for (let k = 0; k < 3; k++) {
            orbitOffset(t, k, 3, orbit);
            const bob = 0.04 * Math.sin(t * 0.4 + k * 2.1);
            const sz = 0.2 * pop;
            statusFx.take(starTex, ux + orbit.x * 0.28, uy + 1.0 + bob, uz + orbit.z * 0.28, sz, sz, 1, 0xffe45c, t * 0.2 + k);
          }
        } else if (st.id === 'slowed') {
          if (gooCount < MAX_GOO) {
            const g = gooMeshes[gooCount++]!;
            g.visible = true;
            g.position.set(ux, uy + 0.035, uz);
            g.scale.setScalar(Math.max(0.001, 0.5 * pop * (1 + 0.04 * Math.sin(t * 0.3))));
            (g.material as THREE.MeshBasicMaterial).opacity = 0.5 * pop;
          }
          for (let k = 0; k < 4; k++) {
            const ang = (k * Math.PI) / 2 + hash01(u.info.id, k, 3) * 0.8;
            const drip = 0.5 + 0.5 * Math.sin(t * 0.3 + k * 1.7 + u.info.id);
            const sz = (0.1 + 0.05 * drip) * pop;
            statusFx.take(dotTex, ux + Math.cos(ang) * 0.3, uy + 0.1 + 0.2 * (1 - drip), uz + Math.sin(ang) * 0.3, sz, sz, 0.95, 0x5fe0b0);
          }
        } else if (st.id === 'spree') {
          const n = Math.max(1, Math.min(3, st.stacks));
          for (let k = 0; k < n; k++) {
            const off = (k - (n - 1) / 2) * 0.17;
            const flick = 1 + 0.12 * Math.sin(t * 0.7 + k * 2);
            const sz = 0.19 * flick * pop;
            statusFx.take(starTex, ux + rx * off, uy + 1.0 + 0.02 * Math.sin(t * 0.5 + k), uz + rz * off, sz, sz, 1, k === 2 ? 0xff3d2e : 0xff6a2a, 0);
          }
        }
      }
    }
    for (let i = gooCount; i < MAX_GOO; i++) {
      const g = gooMeshes[i]!;
      if (!g.visible) break;
      g.visible = false;
    }
    statusFx.end();

    // ---- shield bubbles ------------------------------------------------------------------------
    let domeCount = 0;
    for (const u of units) {
      if (!u.alive || u.shield <= 0) continue;
      const r = UNITS[u.info.kind].shieldRadius;
      if (r <= 0 || domeCount >= MAX_DOMES) continue;
      placeUnit(u);
      const d = domes[domeCount++]!;
      const rw = r * TILE_SIZE;
      const pulse = 1 + 0.015 * Math.sin(t * 0.25 + u.info.id);
      d.dome.visible = d.ring.visible = true;
      d.dome.position.set(unitWorld.x, unitWorld.y, unitWorld.z);
      d.dome.scale.set(rw * pulse, rw * 0.55 * pulse, rw * pulse);
      d.ring.position.set(unitWorld.x, unitWorld.y + 0.025, unitWorld.z);
      d.ring.scale.setScalar(rw * pulse);
    }
    for (let i = domeCount; i < MAX_DOMES; i++) {
      const d = domes[i]!;
      if (!d.dome.visible) break;
      d.dome.visible = d.ring.visible = false;
    }
  }

  let capSlot = 0;

  function dispose(): void {
    heads.dispose();
    fx.dispose();
    numbers.dispose();
    xpStars.dispose();
    statusFx.dispose();
    for (const mk of procMeshes) {
      (mk.outline.material as THREE.Material).dispose();
      (mk.ring.material as THREE.Material).dispose();
      (mk.disc.material as THREE.Material).dispose();
    }
    for (const g of gooMeshes) (g.material as THREE.Material).dispose();
    trailGeo.dispose();
    trailMat.dispose();
    ringOutlineGeo.dispose();
    ringGeo.dispose();
    procRingGeo.dispose();
    procOutlineGeo.dispose();
    discGeo.dispose();
    capGeo.dispose();
    capMats.A.dispose();
    capMats.B.dispose();
    domeGeo.dispose();
    shieldRingGeo.dispose();
    domeMat.dispose();
    shieldRingMat.dispose();
    for (const mk of markers) {
      (mk.outline.material as THREE.Material).dispose();
      (mk.ring.material as THREE.Material).dispose();
      (mk.disc.material as THREE.Material).dispose();
    }
    for (const tex of textCache.values()) tex.dispose();
    textCache.clear();
    dotTex.dispose();
    softTex.dispose();
    starTex.dispose();
    root.removeFromParent();
    root.clear();
  }

  return { object: root, update, dispose };
}
