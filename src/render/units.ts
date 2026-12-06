// Unit layer: camera-facing sprites standing on tile tops, with blob shadows and team base markers.
// Render only (floats fine). Placement uses layout.ts conventions.
import * as THREE from 'three';
import type { Facing, HeightMap, Side, UnitKind } from '../sim/types';
import { facingToYaw, tileCenterX, tileCenterZ, tileTopY } from './layout';
import { FRAME_FOOT_ANCHOR, chooseFrame, getUnitFrames, unitScale } from './sprites';
import type { UnitFrames } from './sprites';

export interface UnitSpec {
  readonly id: number;
  readonly kind: UnitKind;
  readonly side: Side;
  readonly x: number;
  readonly y: number;
  readonly facing: Facing;
}

export interface UnitLayer {
  readonly object: THREE.Group;
  add(spec: UnitSpec): void; // replaces any unit with the same id
  remove(id: number): void;
  clear(): void;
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

interface Entry {
  readonly spec: UnitSpec;
  readonly frames: UnitFrames;
  readonly group: THREE.Group;
  readonly sprite: THREE.Sprite;
  readonly material: THREE.SpriteMaterial;
  readonly shadow: THREE.Mesh;
  readonly heading: number;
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

  function disposeEntry(e: Entry): void {
    object.remove(e.group);
    e.material.dispose();
  }

  function add(spec: UnitSpec): void {
    remove(spec.id);
    const frames = getUnitFrames(spec.kind, spec.side);
    const scale = unitScale(spec.kind);
    const group = new THREE.Group();
    const baseY = tileTopY(map, spec.x, spec.y);
    group.position.set(tileCenterX(map, spec.x), baseY, tileCenterZ(map, spec.y));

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

    object.add(group);
    const e: Entry = {
      spec,
      frames,
      group,
      sprite,
      material,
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

  function update(timeSeconds: number, cameraYaw: number): void {
    for (const e of entries.values()) {
      const { view, mirror } = chooseFrame(e.heading, cameraYaw);
      const key = `${view}:${mirror}`;
      if (key !== e.shown) {
        e.material.map = e.frames[view];
        e.material.needsUpdate = true;
        e.shown = key;
      }
      const s = Math.sin(timeSeconds * BOB_SPEED + e.phase);
      const sy = 1 + 0.035 * s;
      const sx = 1 - 0.025 * s;
      e.sprite.scale.set(e.scale * sx * (mirror ? -1 : 1), e.scale * sy, 1);
      e.sprite.position.y = 0.03 + BOB_LIFT * (0.5 + 0.5 * s);
      const sh = 1 - 0.06 * (0.5 + 0.5 * s);
      e.shadow.scale.set(e.scale * 0.8 * sh, 1, e.scale * 0.5 * sh);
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
  }

  return { object, add, remove, clear, update, dispose };
}
