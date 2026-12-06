// Unit layer: camera-facing sprites standing on tile tops, with blob shadows and team base markers.
// Render only (floats fine). Placement uses layout.ts conventions.
import * as THREE from 'three';
import type { Facing, HeightMap, Side, UnitKind } from '../sim/types';
import { blockTopY, facingToYaw, tileCenterX, tileCenterZ } from './layout';
import { FRAME_FOOT_ANCHOR, barFillWidth, chooseFrame, getFlashFrames, getUnitFrames, unitScale } from './sprites';
import type { UnitFrames } from './sprites';

export interface UnitSpec {
  readonly id: number;
  readonly kind: UnitKind;
  readonly side: Side;
  readonly x: number;
  readonly y: number;
  readonly facing: Facing;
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

interface Entry {
  readonly spec: UnitSpec;
  readonly frames: UnitFrames;
  readonly group: THREE.Group;
  readonly sprite: THREE.Sprite;
  readonly material: THREE.SpriteMaterial;
  readonly flashFrames: UnitFrames;
  readonly flashSprite: THREE.Sprite;
  readonly flashMaterial: THREE.SpriteMaterial;
  readonly hpBar: THREE.Group;
  readonly hpFill: THREE.Sprite;
  readonly shieldBar: THREE.Group;
  readonly shieldFill: THREE.Sprite;
  readonly shadow: THREE.Mesh;
  heading: number;
  pose: UnitPose | null;
  readonly scale: number;
  readonly phase: number;
  shown: string;
}

export function createUnitLayer(map: HeightMap): UnitLayer {
  const object = new THREE.Group();
  const entries = new Map<number, Entry>();

  const circleGeo = new THREE.CircleGeometry(0.5, 24);
  circleGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({ color: 0x0a0e24, transparent: true, opacity: 0.32, depthWrite: false });
  // Marker geometry: circle ring for A, diamond (4-segment ring) for B.
  const ringCircle = new THREE.RingGeometry(0.3, 0.38, 32);
  ringCircle.rotateX(-Math.PI / 2);
  const ringCircleOutline = new THREE.RingGeometry(0.27, 0.41, 32);
  ringCircleOutline.rotateX(-Math.PI / 2);
  const ringDiamond = new THREE.RingGeometry(0.32, 0.4, 4);
  ringDiamond.rotateX(-Math.PI / 2);
  ringDiamond.rotateY(Math.PI / 4);
  const ringDiamondOutline = new THREE.RingGeometry(0.28, 0.45, 4);
  ringDiamondOutline.rotateX(-Math.PI / 2);
  ringDiamondOutline.rotateY(Math.PI / 4);
  const outlineMat = new THREE.MeshBasicMaterial({ color: NAVY, depthWrite: false });
  const markerMats: Record<Side, THREE.MeshBasicMaterial> = {
    A: new THREE.MeshBasicMaterial({ color: TEAM_COLOR.A, depthWrite: false }),
    B: new THREE.MeshBasicMaterial({ color: TEAM_COLOR.B, depthWrite: false }),
  };

  // Shared bar materials (flat colour sprites drawn on top of everything).
  const barMat = (color: number): THREE.SpriteMaterial =>
    new THREE.SpriteMaterial({ color, depthTest: false, depthWrite: false, transparent: true });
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
    e.material.dispose();
    e.flashMaterial.dispose();
  }

  function add(spec: UnitSpec): void {
    remove(spec.id);
    const frames = getUnitFrames(spec.kind, spec.side);
    const scale = unitScale(spec.kind);
    const group = new THREE.Group();
    const baseY = blockTopY(map, spec.x, spec.y);
    group.position.set(tileCenterX(map, spec.x + 0.5), baseY, tileCenterZ(map, spec.y + 0.5));

    const outline = new THREE.Mesh(spec.side === 'A' ? ringCircleOutline : ringDiamondOutline, outlineMat);
    outline.position.y = MARKER_LIFT;
    outline.renderOrder = 1;
    const marker = new THREE.Mesh(spec.side === 'A' ? ringCircle : ringDiamond, markerMats[spec.side]);
    marker.position.y = MARKER_LIFT + 0.002;
    marker.renderOrder = 2;
    const shadow = new THREE.Mesh(circleGeo, shadowMat);
    shadow.position.y = SHADOW_LIFT;
    shadow.renderOrder = 0;
    group.add(shadow, outline, marker);

    const material = new THREE.SpriteMaterial({
      map: frames.back,
      transparent: false,
      alphaTest: 0.5,
      depthWrite: true,
      side: THREE.DoubleSide,
    });
    const sprite = new THREE.Sprite(material);
    sprite.center.set(0.5, FRAME_FOOT_ANCHOR);
    sprite.scale.set(scale, scale, 1);
    sprite.position.y = 0.03;
    group.add(sprite);

    // Hit flash overlay: white silhouette, same placement; nudged toward the camera to avoid z-fighting.
    const flashFrames = getFlashFrames(spec.kind, spec.side);
    const flashMaterial = new THREE.SpriteMaterial({
      map: flashFrames.back,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      side: THREE.DoubleSide,
    });
    const flashSprite = new THREE.Sprite(flashMaterial);
    flashSprite.center.set(0.5, FRAME_FOOT_ANCHOR);
    flashSprite.scale.set(scale, scale, 1);
    flashSprite.renderOrder = 3;
    flashSprite.visible = false;
    group.add(flashSprite);

    // Bars float above the head, in the group's local space.
    const hpLift = scale + 0.14;
    const hp = makeBar(BAR_W, BAR_H, barFillMats[spec.side], hpLift);
    hp.group.visible = false;
    const sh = makeBar(BAR_W, SHIELD_H, shieldMat, hpLift - BAR_H / 2 - SHIELD_H / 2 - BAR_PAD);
    sh.group.visible = false;
    group.add(hp.group, sh.group);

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
      hpBar: hp.group,
      hpFill: hp.fill,
      shieldBar: sh.group,
      shieldFill: sh.fill,
      pose: null,
      shadow,
      heading: facingToYaw(spec.facing),
      scale,
      phase: spec.id * 1.7,
      shown: '',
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
      const { view, mirror } = chooseFrame(e.heading, cameraYaw);
      const key = `${view}:${mirror}`;
      if (key !== e.shown) {
        e.material.map = e.frames[view];
        e.material.needsUpdate = true;
        e.flashMaterial.map = e.flashFrames[view];
        e.flashMaterial.needsUpdate = true;
        e.shown = key;
      }
      const moving = pose !== null && pose.moving;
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
      const shr = moving ? 1 - 0.1 * Math.abs(s) : 1 - 0.06 * (0.5 + 0.5 * s);
      e.shadow.scale.set(e.scale * 0.8 * shr, 1, e.scale * 0.5 * shr);

      if (pose) {
        const f = pose.flash;
        e.flashSprite.visible = f > 0;
        if (f > 0) {
          e.flashMaterial.opacity = Math.min(1, f);
          e.flashSprite.scale.set(sxm, sym, 1);
          e.flashSprite.position.y = e.sprite.position.y;
        }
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
    ringCircle.dispose();
    ringCircleOutline.dispose();
    ringDiamond.dispose();
    ringDiamondOutline.dispose();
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
