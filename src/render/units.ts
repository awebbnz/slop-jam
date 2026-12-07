// Unit layer: camera-facing sprites standing on tile tops, with blob shadows and team base markers.
// Render only (floats fine). Placement uses layout.ts conventions.
import * as THREE from 'three';
import type { Facing, HeightMap, Side, UnitKind } from '../sim/types';
import { blockTopY, facingToYaw, tileCenterX, tileCenterZ } from './layout';
import { FRAME_FOOT_ANCHOR, barFillWidth, chooseFrame, getFlashFrames, getUnitFrames, unitScale } from './sprites';
import type { UnitFrames } from './sprites';
import { MODEL_BUILDERS } from './models';
import { modelYaw } from './models/types';
import type { UnitModel } from './models/types';
import { activeTheme, isV2, shadowsEnabled } from './style';

export interface UnitSpec {
  readonly id: number;
  readonly kind: UnitKind;
  readonly side: Side;
  readonly x: number;
  readonly y: number;
  readonly facing: Facing;
  /** Fallen last battle and back as Wrecked: dented, smoking sprite and an angry-face icon (S8). */
  readonly wrecked?: boolean;
}

export interface UnitPose {
  /** Block centre in tile-centre coordinates (floats, see layout.ts). */
  readonly cx: number;
  readonly cy: number;
  /** World y of the ground under the unit. */
  readonly groundY: number;
  /** Heading yaw in the layout.ts convention (smooth, any float). */
  readonly headingYaw: number;
  readonly visible: boolean;
  /** Stepping: use a move animation (tread squash / little stomp hop, quicker than the idle bob) instead of the idle bob. */
  readonly moving: boolean;
  /** 0..1 white hit flash (1 = just hit), drawn as a white silhouette over the sprite. */
  readonly flash: number;
  /** 0..1 fire recoil (1 = just fired): a short squash back along the view, cartoon style. */
  readonly recoil: number;
  /** Health bar fill 0..1 over the unit's head; null hides the bar. */
  readonly hpFrac: number | null;
  /** Optional thin second bar under the health bar (shield pool), 0..1; omit or 0 to hide it. */
  readonly shieldFrac?: number;
}

export interface UnitLayer {
  readonly object: THREE.Group;
  add(spec: UnitSpec): void; // replaces any unit with the same id
  remove(id: number): void;
  clear(): void;
  /** Move and animate one unit (replay). Overrides the spec position and facing until add() is called again. */
  setPose(id: number, pose: UnitPose): void;
  /** Per frame: pick frames from facing vs cameraYaw, idle bob animation. timeSeconds is wall-clock time. */
  update(timeSeconds: number, cameraYaw: number): void;
  dispose(): void;
}

const TEAM_COLOR: Record<Side, number> = { A: 0xff8a3d, B: 0x2fc4c4 };
const NAVY = 0x1d2342;
const SHADOW_LIFT = 0.02;
const MARKER_LIFT = 0.026;
const BOB_LIFT = 0.035; // world units
const BOB_SPEED = 4.2;
const MOVE_SPEED = 13;
const BAR_W = 0.55;
const BAR_H = 0.09;
const BAR_PAD = 0.04;
const SHIELD_H = 0.045;
const BAR_ORDER = 100;
const PIP_SIZE = 0.15;
const ICON_SIZE = 0.24;
const SMOKE_COUNT = 3;
const SMOKE_PERIOD = 2.6; // seconds per puff cycle
/** v2: tuning multiplier on the model size (unitScale / footprint). */
const MODEL_SCALE = 1.0;

/**
 * Pure: state of smoke puff `index` (0..2) at `timeSeconds` for a unit with the given phase.
 * rise: world units above the top of the sprite; scale: puff size in world units;
 * opacity 0..1 (fades in fast, out slowly); drift: sideways screen-space offset in world units.
 */
export function smokePuff(
  timeSeconds: number,
  index: number,
  phase: number,
): { rise: number; scale: number; opacity: number; drift: number } {
  const raw = (timeSeconds + phase) / SMOKE_PERIOD + index / SMOKE_COUNT;
  const t = raw - Math.floor(raw); // 0..1 loop
  return {
    rise: t * 0.5,
    scale: 0.12 + 0.24 * t,
    opacity: 0.55 * Math.min(1, t * 6) * (1 - t),
    drift: Math.sin(t * 3 + index * 2.1 + phase) * 0.05 + (index - 1) * 0.05 * t,
  };
}

function iconTexture(size: number, draw: (ctx: CanvasRenderingContext2D, s: number) => void): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  draw(c.getContext('2d')!, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const NAVY_CSS = '#1d2342';

/** Team shape pip: circle for A, diamond for B, team colour with a navy outline. */
function drawPip(ctx: CanvasRenderingContext2D, s: number, side: Side): void {
  const c = s / 2;
  ctx.beginPath();
  if (side === 'A') ctx.arc(c, c, s * 0.36, 0, Math.PI * 2);
  else {
    const r = s * 0.46;
    ctx.moveTo(c, c - r);
    ctx.lineTo(c + r, c);
    ctx.lineTo(c, c + r);
    ctx.lineTo(c - r, c);
    ctx.closePath();
  }
  ctx.fillStyle = side === 'A' ? '#ff8a3d' : '#2fc4c4';
  ctx.fill();
  ctx.lineWidth = s * 0.1;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = NAVY_CSS;
  ctx.stroke();
}

/** Angry face: round yellow-orange face, navy outline, V brows, eyes and a frown (no emoji glyphs). */
function drawAngry(ctx: CanvasRenderingContext2D, s: number): void {
  const c = s / 2;
  const g = ctx.createRadialGradient(c * 0.85, c * 0.75, s * 0.05, c, c, s * 0.46);
  g.addColorStop(0, '#ffd34d');
  g.addColorStop(1, '#ff9a2e');
  ctx.beginPath();
  ctx.arc(c, c, s * 0.42, 0, Math.PI * 2);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.lineWidth = s * 0.07;
  ctx.strokeStyle = NAVY_CSS;
  ctx.stroke();
  ctx.lineCap = 'round';
  ctx.lineWidth = s * 0.075;
  ctx.beginPath();
  ctx.moveTo(s * 0.22, s * 0.3); ctx.lineTo(s * 0.44, s * 0.42);
  ctx.moveTo(s * 0.78, s * 0.3); ctx.lineTo(s * 0.56, s * 0.42);
  ctx.stroke();
  ctx.fillStyle = NAVY_CSS;
  for (const x of [0.34, 0.66]) {
    ctx.beginPath();
    ctx.arc(s * x, s * 0.5, s * 0.06, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.lineWidth = s * 0.06;
  ctx.beginPath();
  ctx.arc(c, s * 0.8, s * 0.17, Math.PI * 1.15, Math.PI * 1.85);
  ctx.stroke();
}

function drawPuff(ctx: CanvasRenderingContext2D, s: number): void {
  const c = s / 2;
  const g = ctx.createRadialGradient(c, c, 0, c, c, c);
  g.addColorStop(0, 'rgba(150,155,170,0.95)');
  g.addColorStop(0.6, 'rgba(150,155,170,0.6)');
  g.addColorStop(1, 'rgba(150,155,170,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
}

interface Entry {
  readonly spec: UnitSpec;
  readonly group: THREE.Group;
  /** Classic style only (sprites). */
  readonly frames?: UnitFrames;
  readonly sprite?: THREE.Sprite;
  readonly material?: THREE.SpriteMaterial;
  readonly flashFrames?: UnitFrames;
  readonly flashSprite?: THREE.Sprite;
  readonly flashMaterial?: THREE.SpriteMaterial;
  /** v2 style only (3D model). */
  readonly model?: UnitModel;
  readonly holder?: THREE.Group;
  /** v2: model height in world units (scaled), used where classic uses `scale`. */
  readonly height: number;
  readonly hpBar: THREE.Group;
  readonly hpFill: THREE.Sprite;
  readonly shieldBar: THREE.Group;
  readonly shieldFill: THREE.Sprite;
  readonly shadow: THREE.Mesh;
  readonly smoke: ReadonlyArray<{ readonly sprite: THREE.Sprite; readonly material: THREE.SpriteMaterial }>;
  heading: number;
  pose: UnitPose | null;
  readonly scale: number;
  readonly phase: number;
  shown: string;
  lastT: number | null;
}

const heightCache = new Map<string, number>();

export function createUnitLayer(map: HeightMap): UnitLayer {
  const v2 = isV2();
  const object = new THREE.Group();
  const entries = new Map<number, Entry>();

  const circleGeo = new THREE.CircleGeometry(0.5, 24);
  circleGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({ color: 0x0a0e24, transparent: true, opacity: 0.32, depthWrite: false });
  // Marker geometry: circle for A, diamond (4-segment disc) for B. Flat decals: a translucent team-colour
  // disc, a bold team ring and a navy outline ring around it, bigger than the sprite foot so the shape reads.
  const markerGeos: THREE.BufferGeometry[] = [];
  const flat = <T extends THREE.BufferGeometry>(g: T): T => {
    g.rotateX(-Math.PI / 2);
    markerGeos.push(g);
    return g;
  };
  const markerDisc = {
    A: flat(new THREE.CircleGeometry(0.46, 32)),
    B: flat(new THREE.CircleGeometry(0.56, 4)),
  };
  const markerRing = {
    A: flat(new THREE.RingGeometry(0.46, 0.54, 32)),
    B: flat(new THREE.RingGeometry(0.56, 0.66, 4)),
  };
  const markerOutline = {
    A: flat(new THREE.RingGeometry(0.54, 0.62, 32)),
    B: flat(new THREE.RingGeometry(0.66, 0.76, 4)),
  };
  const markerInner = {
    A: flat(new THREE.RingGeometry(0.4, 0.46, 32)),
    B: flat(new THREE.RingGeometry(0.49, 0.56, 4)),
  };
  const outlineMat = new THREE.MeshBasicMaterial({ color: NAVY, depthWrite: false, toneMapped: false, fog: false });
  const markerMats: Record<Side, THREE.MeshBasicMaterial> = {
    A: new THREE.MeshBasicMaterial({ color: TEAM_COLOR.A, depthWrite: false, toneMapped: false, fog: false }),
    B: new THREE.MeshBasicMaterial({ color: TEAM_COLOR.B, depthWrite: false, toneMapped: false, fog: false }),
  };
  const discMats: Record<Side, THREE.MeshBasicMaterial> = {
    A: new THREE.MeshBasicMaterial({ color: TEAM_COLOR.A, transparent: true, opacity: 0.4, depthWrite: false, toneMapped: false, fog: false }),
    B: new THREE.MeshBasicMaterial({ color: TEAM_COLOR.B, transparent: true, opacity: 0.4, depthWrite: false, toneMapped: false, fog: false }),
  };

  // Screen-space icons (shared textures/materials): team pips, angry face, smoke puff.
  const pipTex: Record<Side, THREE.Texture | null> = {
    A: iconTexture(64, (c, sz) => drawPip(c, sz, 'A')),
    B: iconTexture(64, (c, sz) => drawPip(c, sz, 'B')),
  };
  const angryTex = iconTexture(64, drawAngry);
  const puffTex = iconTexture(64, drawPuff);
  const iconMat = (map: THREE.Texture | null): THREE.SpriteMaterial | null =>
    map ? new THREE.SpriteMaterial({ map, depthTest: false, depthWrite: false, transparent: true, toneMapped: false, fog: false }) : null;
  const pipMats: Record<Side, THREE.SpriteMaterial | null> = { A: iconMat(pipTex.A), B: iconMat(pipTex.B) };
  const angryMat = iconMat(angryTex);

  // Shared bar materials (flat colour sprites drawn on top of everything).
  const barMat = (color: number): THREE.SpriteMaterial =>
    new THREE.SpriteMaterial({ color, depthTest: false, depthWrite: false, transparent: true, toneMapped: false, fog: false });
  const barNavyMat = barMat(NAVY);
  const barEmptyMat = barMat(0x3a415f);
  const barFillMats: Record<Side, THREE.SpriteMaterial> = { A: barMat(TEAM_COLOR.A), B: barMat(TEAM_COLOR.B) };
  const shieldMat = barMat(0x9fe6ff);

  /** Left-anchored bar sprite (x from -w/2), local to a bar group. */
  function barPart(parent: THREE.Group, mat: THREE.SpriteMaterial, w: number, h: number, order: number, lift: number): THREE.Sprite {
    // Sprites face the screen, so a position offset would be in world space (sideways offsets
    // turn with the camera, vertical ones shrink with the pitch). Keep every part at the unit's
    // feet and offset it with sprite.center instead, which works in screen space like the unit
    // sprite itself. center.y = 0.5 - lift / h puts the part's middle `lift` above the feet.
    const sp = new THREE.Sprite(mat);
    sp.center.set(0.5, 0.5 - lift / h);
    sp.scale.set(w, h, 1);
    sp.renderOrder = BAR_ORDER + order;
    parent.add(sp);
    return sp;
  }

  /** Fill of width fw whose left edge stays at the bar's left edge (-BAR_W / 2 in screen space). */
  function setFillWidth(fill: THREE.Sprite, fw: number): void {
    const w = Math.max(fw, 1e-4);
    fill.scale.x = w;
    fill.center.x = BAR_W / (2 * w);
  }

  function makeBar(
    w: number,
    h: number,
    fillMat: THREE.SpriteMaterial,
    lift: number,
  ): { group: THREE.Group; fill: THREE.Sprite } {
    const group = new THREE.Group();
    barPart(group, barNavyMat, w + BAR_PAD, h + BAR_PAD, 0, lift);
    barPart(group, barEmptyMat, w, h, 1, lift);
    const fill = barPart(group, fillMat, w, h, 2, lift);
    return { group, fill };
  }

  function disposeEntry(e: Entry): void {
    object.remove(e.group);
    e.material?.dispose();
    e.flashMaterial?.dispose();
    e.model?.dispose();
    for (const p of e.smoke) p.material.dispose();
  }

  function add(spec: UnitSpec): void {
    remove(spec.id);
    const wrecked = spec.wrecked === true;
    const frames = v2 ? undefined : getUnitFrames(spec.kind, spec.side, wrecked);
    const scale = unitScale(spec.kind);
    const group = new THREE.Group();
    const baseY = blockTopY(map, spec.x, spec.y);
    group.position.set(tileCenterX(map, spec.x + 0.5), baseY, tileCenterZ(map, spec.y + 0.5));

    const disc = new THREE.Mesh(markerDisc[spec.side], discMats[spec.side]);
    disc.position.y = MARKER_LIFT;
    disc.renderOrder = 1;
    const outline = new THREE.Mesh(markerOutline[spec.side], outlineMat);
    outline.position.y = MARKER_LIFT + 0.001;
    outline.renderOrder = 2;
    const inner = new THREE.Mesh(markerInner[spec.side], outlineMat);
    inner.position.y = MARKER_LIFT + 0.001;
    inner.renderOrder = 2;
    const marker = new THREE.Mesh(markerRing[spec.side], markerMats[spec.side]);
    marker.position.y = MARKER_LIFT + 0.002;
    marker.renderOrder = 3;
    const shadow = new THREE.Mesh(circleGeo, shadowMat);
    shadow.position.y = SHADOW_LIFT;
    shadow.renderOrder = 0;
    group.add(shadow, disc, inner, outline, marker);

    const heading0 = facingToYaw(spec.facing);
    let material: THREE.SpriteMaterial | undefined;
    let sprite: THREE.Sprite | undefined;
    let flashFrames: UnitFrames | undefined;
    let flashMaterial: THREE.SpriteMaterial | undefined;
    let flashSprite: THREE.Sprite | undefined;
    let model: UnitModel | undefined;
    let holder: THREE.Group | undefined;
    let height = scale;
    if (v2) {
      const th = activeTheme();
      model = MODEL_BUILDERS[spec.kind](spec.side, wrecked, { teamHex: th.teamPaint[spec.side], emissive: th.unitEmissive });
      const k = (unitScale(spec.kind) / model.footprint) * MODEL_SCALE;
      const hkey = `${spec.kind}:${spec.side}:${wrecked ? 1 : 0}`;
      let h = heightCache.get(hkey);
      if (h === undefined) {
        model.object.updateMatrixWorld(true);
        // Visible parts only (Shelly's dome and the muzzle flashes start hidden).
        const box = new THREE.Box3();
        model.object.traverseVisible((o) => {
          if (o instanceof THREE.Mesh) box.expandByObject(o, false);
        });
        h = box.isEmpty() ? model.footprint : box.max.y - box.min.y;
        heightCache.set(hkey, h);
      }
      height = h * k;
      holder = new THREE.Group();
      holder.scale.setScalar(k);
      holder.position.y = 0.0;
      holder.rotation.y = modelYaw(heading0);
      holder.add(model.object);
      group.add(holder);
      // Real shadows replace the blob shadow.
      shadow.visible = !shadowsEnabled();
    } else {
      material = new THREE.SpriteMaterial({
        map: frames!.back,
        transparent: false,
        alphaTest: 0.5,
        depthWrite: true,
        side: THREE.DoubleSide,
      });
      sprite = new THREE.Sprite(material);
      sprite.center.set(0.5, FRAME_FOOT_ANCHOR);
      sprite.scale.set(scale, scale, 1);
      sprite.position.y = 0.03;
      group.add(sprite);

      // Hit flash overlay: white silhouette, same placement; nudged toward the camera to avoid z-fighting.
      flashFrames = getFlashFrames(spec.kind, spec.side, wrecked);
      flashMaterial = new THREE.SpriteMaterial({
        map: flashFrames.back,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
        side: THREE.DoubleSide,
      });
      flashSprite = new THREE.Sprite(flashMaterial);
      flashSprite.center.set(0.5, FRAME_FOOT_ANCHOR);
      flashSprite.scale.set(scale, scale, 1);
      flashSprite.renderOrder = 3;
      flashSprite.visible = false;
      group.add(flashSprite);
    }

    // Bars float above the head, in the group's local space.
    const hpLift = height + 0.14;
    const hp = makeBar(BAR_W, BAR_H, barFillMats[spec.side], hpLift);
    hp.group.visible = false;
    const sh = makeBar(BAR_W, SHIELD_H, shieldMat, hpLift - BAR_H / 2 - SHIELD_H / 2 - BAR_PAD);
    sh.group.visible = false;
    group.add(hp.group, sh.group);
    // Team shape pip at the left end of the health bar (colour-blind aid), hidden with the bar.
    const pm = pipMats[spec.side];
    if (pm) {
      const pip = new THREE.Sprite(pm);
      pip.center.set(0.5 + (BAR_W / 2 + BAR_PAD / 2 + 0.03 + PIP_SIZE / 2) / PIP_SIZE, 0.5 - hpLift / PIP_SIZE);
      pip.scale.set(PIP_SIZE, PIP_SIZE, 1);
      pip.renderOrder = BAR_ORDER + 3;
      hp.group.add(pip);
    }
    // Wrecked: angry-face icon right of the bar position, and smoke puffs over the head.
    const smoke: Array<{ sprite: THREE.Sprite; material: THREE.SpriteMaterial }> = [];
    if (wrecked) {
      if (angryMat) {
        const icon = new THREE.Sprite(angryMat);
        icon.center.set(0.5 - (BAR_W / 2 + BAR_PAD + 0.05 + ICON_SIZE / 2) / ICON_SIZE, 0.5 - (hpLift + 0.02) / ICON_SIZE);
        icon.scale.set(ICON_SIZE, ICON_SIZE, 1);
        icon.renderOrder = BAR_ORDER + 4;
        group.add(icon);
      }
      if (puffTex) {
        for (let i = 0; i < SMOKE_COUNT; i++) {
          const material = new THREE.SpriteMaterial({ map: puffTex, transparent: true, opacity: 0, depthWrite: false, toneMapped: false, fog: false });
          const sp = new THREE.Sprite(material);
          sp.renderOrder = 4;
          group.add(sp);
          smoke.push({ sprite: sp, material });
        }
      }
    }

    object.add(group);
    const e: Entry = {
      spec,
      frames,
      group,
      sprite,
      material,
      flashFrames,
      flashSprite,
      flashMaterial,
      model,
      holder,
      height,
      hpBar: hp.group,
      hpFill: hp.fill,
      shieldBar: sh.group,
      shieldFill: sh.fill,
      pose: null,
      shadow,
      smoke,
      heading: heading0,
      scale,
      phase: spec.id * 1.7,
      shown: '',
      lastT: null,
    };
    shadow.scale.set(scale * 0.8, 1, scale * 0.5);
    entries.set(spec.id, e);
  }

  function remove(id: number): void {
    const e = entries.get(id);
    if (!e) return;
    disposeEntry(e);
    entries.delete(id);
  }

  function clear(): void {
    for (const e of entries.values()) disposeEntry(e);
    entries.clear();
  }

  function setPose(id: number, pose: UnitPose): void {
    const e = entries.get(id);
    if (!e) return;
    e.pose = pose;
    e.heading = pose.headingYaw;
  }

  function update(timeSeconds: number, cameraYaw: number): void {
    for (const e of entries.values()) {
      const pose = e.pose;
      if (pose) {
        e.group.visible = pose.visible;
        if (!pose.visible) continue;
        e.group.position.set(tileCenterX(map, pose.cx), pose.groundY, tileCenterZ(map, pose.cy));
      }
      const moving = pose !== null && pose.moving;
      let spriteY = 0;
      if (e.model && e.holder) {
        const dt = e.lastT === null ? 0 : Math.min(0.1, Math.max(0, timeSeconds - e.lastT));
        e.lastT = timeSeconds;
        e.holder.rotation.y = modelYaw(e.heading);
        e.model.update(dt, timeSeconds + e.phase, {
          moving,
          recoil: pose?.recoil ?? 0,
          flash: pose?.flash ?? 0,
          shieldFrac: pose?.shieldFrac ?? 0,
        });
      } else if (e.sprite && e.material && e.flashMaterial && e.frames && e.flashFrames) {
        const { view, mirror } = chooseFrame(e.heading, cameraYaw);
        const key = `${view}:${mirror}`;
        if (key !== e.shown) {
          e.material.map = e.frames[view];
          e.material.needsUpdate = true;
          e.flashMaterial.map = e.flashFrames[view];
          e.flashMaterial.needsUpdate = true;
          e.shown = key;
        }
        const s = Math.sin(timeSeconds * (moving ? MOVE_SPEED : BOB_SPEED) + e.phase);
        let sy = 1 + (moving ? 0.07 : 0.035) * s;
        let sx = 1 - (moving ? 0.05 : 0.025) * s;
        let lift = moving ? 0.07 * Math.abs(s) : BOB_LIFT * (0.5 + 0.5 * s);
        if (pose && pose.recoil > 0) {
          const r = Math.min(1, pose.recoil);
          sy *= 1 - 0.14 * r;
          sx *= 1 + 0.1 * r;
          lift *= 1 - r;
        }
        const sxm = e.scale * sx * (mirror ? -1 : 1);
        const sym = e.scale * sy;
        e.sprite.scale.set(sxm, sym, 1);
        e.sprite.position.y = 0.03 + lift;
        spriteY = e.sprite.position.y;
        const shr = moving ? 1 - 0.1 * Math.abs(s) : 1 - 0.06 * (0.5 + 0.5 * s);
        e.shadow.scale.set(e.scale * 0.8 * shr, 1, e.scale * 0.5 * shr);
        if (pose && e.flashSprite) {
          const f = pose.flash;
          e.flashSprite.visible = f > 0;
          if (f > 0) {
            e.flashMaterial.opacity = Math.min(1, f);
            e.flashSprite.scale.set(sxm, sym, 1);
            e.flashSprite.position.y = e.sprite.position.y;
          }
        }
      }

      for (let i = 0; i < e.smoke.length; i++) {
        const p = smokePuff(timeSeconds, i, e.phase);
        const sp = e.smoke[i]!;
        sp.material.opacity = p.opacity;
        sp.sprite.scale.set(p.scale, p.scale, 1);
        sp.sprite.center.set(0.5 - p.drift / p.scale, 0.5);
        sp.sprite.position.y = spriteY + e.height * 0.8 + p.rise;
      }

      if (pose) {
        const hp = pose.hpFrac;
        e.hpBar.visible = hp !== null;
        if (hp !== null) {
          const w = barFillWidth(hp, BAR_W);
          e.hpFill.visible = w > 0;
          setFillWidth(e.hpFill, w);
        }
        const sf = pose.shieldFrac ?? 0;
        e.shieldBar.visible = sf > 0;
        if (sf > 0) setFillWidth(e.shieldFill, barFillWidth(sf, BAR_W));
      }
    }
  }

  function dispose(): void {
    clear();
    circleGeo.dispose();
    for (const g of markerGeos) g.dispose();
    for (const m of Object.values(discMats)) m.dispose();
    for (const m of Object.values(pipMats)) m?.dispose();
    for (const t of Object.values(pipTex)) t?.dispose();
    angryMat?.dispose();
    angryTex?.dispose();
    puffTex?.dispose();
    shadowMat.dispose();
    outlineMat.dispose();
    markerMats.A.dispose();
    markerMats.B.dispose();
    barNavyMat.dispose();
    barEmptyMat.dispose();
    barFillMats.A.dispose();
    barFillMats.B.dispose();
    shieldMat.dispose();
  }

  return { object, add, remove, clear, setPose, update, dispose };
}
