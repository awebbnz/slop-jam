// Board placement controller for the setup phase: pointer -> 2x2 block origin, plus ground decals.
// Holds no game rules; the app tells it what to draw. Render only: floats are fine.
import * as THREE from 'three';
import type { HeightMap, Side } from '../sim/types';
import { BOARD_FLOOR_Y, TILE_SIZE, blockTopY, tileCenterX, tileCenterZ, tileTopY } from './layout';

export interface BlockPick {
  /** Block origin (lowest x, lowest y tile of the 2x2 block), clamped so the block is inside the side's half. */
  readonly x: number;
  readonly y: number;
  /** The tile actually under the pointer (unclamped, on the board). */
  readonly tileX: number;
  readonly tileY: number;
}

export type CursorState = 'valid' | 'invalid' | 'hidden';

export interface PlacementCallbacks {
  /** A click (pointer down and up with the primary button within CLICK_SLOP_PX and CLICK_MAX_MS, no shift) on the board. */
  onClick(pick: BlockPick): void;
  /** The pointer moved over the board (pick) or off it (null). */
  onHover(pick: BlockPick | null): void;
  /** Right click without dragging (button 2, within the slop): used to cancel. */
  onCancel(): void;
}

export interface PlacementController {
  /** Add to the scene. */
  readonly object: THREE.Group;
  /** Enable for a side (draw its half highlight, dim the other half slightly, start reporting) or disable (null: draw nothing, report nothing). */
  setSide(side: Side | null): void;
  /** Hover cursor: a 2x2 block outline + translucent fill at the block origin, green for valid, red for invalid. */
  setCursor(x: number, y: number, state: CursorState): void;
  /** Selection ring (yellow) around a placed unit's block, or null to hide. */
  setSelection(block: { x: number; y: number } | null): void;
  /** Per frame (pulse animation of the cursor/selection is optional). */
  update(timeSeconds: number): void;
  dispose(): void;
}

export const CLICK_SLOP_PX = 6;
export const CLICK_MAX_MS = 400;

const COLOR_A = 0xff8a3d;
const COLOR_B = 0x2fc4c4;
const COLOR_DIM = 0x1d2342;
const COLOR_VALID = 0x5bd46a;
const COLOR_INVALID = 0xff5a5a;
const COLOR_SELECT = 0xffd23f;
const LIFT_HALF = 0.012;
const LIFT_DIM = 0.016;
const LIFT_CURSOR = 0.03;
const PICK_NUDGE = 0.01;

/** Pure helper: block origin for a fractional tile-centre position (cx, cy), clamped to the side's half. */
export function blockOriginFor(map: HeightMap, side: Side, cx: number, cy: number): { x: number; y: number } {
  const half = map.height / 2;
  const yLo = side === 'A' ? 0 : half;
  const yHi = side === 'A' ? half - 2 : map.height - 2;
  const x = Math.min(map.width - 2, Math.max(0, Math.round(cx - 0.5)));
  const y = Math.min(yHi, Math.max(yLo, Math.round(cy - 0.5)));
  return { x, y };
}

/** Pure helper: world (x, z) to fractional tile-centre coordinates (inverse of tileCenterX/Z). */
export function worldToTile(map: HeightMap, wx: number, wz: number): { cx: number; cy: number } {
  return {
    cx: wx / TILE_SIZE + (map.width - 1) / 2,
    cy: wz / TILE_SIZE + (map.height - 1) / 2,
  };
}

/** Append a quad (two triangles, CCW seen from above for a flat quad) given 4 corners. */
function pushQuad(out: number[], a: number[], b: number[], c: number[], d: number[]): void {
  out.push(...a, ...b, ...c, ...a, ...c, ...d);
}

/** Pick geometry: tile tops plus side faces down to a lower neighbour (or the floor at the board edge). */
function buildPickGeometry(map: HeightMap): THREE.BufferGeometry {
  const pos: number[] = [];
  const h = TILE_SIZE / 2;
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      const cx = tileCenterX(map, x);
      const cz = tileCenterZ(map, y);
      const top = tileTopY(map, x, y);
      pushQuad(pos, [cx - h, top, cz - h], [cx - h, top, cz + h], [cx + h, top, cz + h], [cx + h, top, cz - h]);
      const lowerTo = (nx: number, ny: number): number | null => {
        if (nx < 0 || ny < 0 || nx >= map.width || ny >= map.height) return BOARD_FLOOR_Y;
        const nt = tileTopY(map, nx, ny);
        return nt < top ? nt : null;
      };
      let b = lowerTo(x - 1, y);
      if (b !== null) pushQuad(pos, [cx - h, top, cz - h], [cx - h, b, cz - h], [cx - h, b, cz + h], [cx - h, top, cz + h]);
      b = lowerTo(x + 1, y);
      if (b !== null) pushQuad(pos, [cx + h, top, cz - h], [cx + h, top, cz + h], [cx + h, b, cz + h], [cx + h, b, cz - h]);
      b = lowerTo(x, y - 1);
      if (b !== null) pushQuad(pos, [cx - h, top, cz - h], [cx + h, top, cz - h], [cx + h, b, cz - h], [cx - h, b, cz - h]);
      b = lowerTo(x, y + 1);
      if (b !== null) pushQuad(pos, [cx - h, top, cz + h], [cx - h, b, cz + h], [cx + h, b, cz + h], [cx + h, top, cz + h]);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return g;
}

/** Flat decal quads on the tops of the tiles in rows [y0, y1). */
function buildRowsGeometry(map: HeightMap, y0: number, y1: number, lift: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const h = TILE_SIZE / 2;
  for (let y = y0; y < y1; y++) {
    for (let x = 0; x < map.width; x++) {
      const cx = tileCenterX(map, x);
      const cz = tileCenterZ(map, y);
      const t = tileTopY(map, x, y) + lift;
      pushQuad(pos, [cx - h, t, cz - h], [cx - h, t, cz + h], [cx + h, t, cz + h], [cx + h, t, cz - h]);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return g;
}

function decalMaterial(color: number, opacity: number): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

export function createPlacementController(
  map: HeightMap,
  camera: THREE.Camera,
  dom: HTMLElement,
  callbacks: PlacementCallbacks,
): PlacementController {
  const object = new THREE.Group();
  object.name = 'placement';

  // ---- Pick mesh (never added to the scene) ----
  const pickGeometry = buildPickGeometry(map);
  const pickMaterial = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const pickMesh = new THREE.Mesh(pickGeometry, pickMaterial);
  pickMesh.updateMatrixWorld(true);
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();

  // ---- Decals ----
  const halfGroup = new THREE.Group();
  object.add(halfGroup);
  const halfMaterials = [decalMaterial(COLOR_A, 0.18), decalMaterial(COLOR_DIM, 0.25)];
  let halfGeometries: THREE.BufferGeometry[] = [];

  // Cursor: 4 quads (one per tile, at its own top) + outline loop at the block top.
  const cursorFillGeo = new THREE.BufferGeometry();
  cursorFillGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(4 * 6 * 3), 3));
  const cursorFillMat = decalMaterial(COLOR_VALID, 0.35);
  const cursorFill = new THREE.Mesh(cursorFillGeo, cursorFillMat);
  cursorFill.renderOrder = 12;
  cursorFill.frustumCulled = false;
  const cursorLineGeo = new THREE.BufferGeometry();
  cursorLineGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(4 * 3), 3));
  const cursorLineMat = new THREE.LineBasicMaterial({ color: COLOR_VALID, transparent: true, depthWrite: false });
  const cursorLine = new THREE.LineLoop(cursorLineGeo, cursorLineMat);
  cursorLine.renderOrder = 13;
  cursorLine.frustumCulled = false;
  const cursorGroup = new THREE.Group();
  cursorGroup.add(cursorFill, cursorLine);
  cursorGroup.visible = false;
  object.add(cursorGroup);

  // Selection: two nested square loops (slightly larger than the block) for a thicker look.
  const selMat = new THREE.LineBasicMaterial({ color: COLOR_SELECT, transparent: true, depthWrite: false });
  const selGeos: THREE.BufferGeometry[] = [];
  const selGroup = new THREE.Group();
  for (const grow of [0.08, 0.14]) {
    const g = new THREE.BufferGeometry();
    const e = TILE_SIZE + grow; // half-extent of a 2x2 block is TILE_SIZE
    g.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([-e, 0, -e, -e, 0, e, e, 0, e, e, 0, -e], 3),
    );
    const loop = new THREE.LineLoop(g, selMat);
    loop.renderOrder = 14;
    loop.frustumCulled = false;
    selGeos.push(g);
    selGroup.add(loop);
  }
  selGroup.visible = false;
  object.add(selGroup);

  let side: Side | null = null;
  let cursorState: CursorState = 'hidden';
  let hasSelection = false;

  function clearHalves(): void {
    for (const m of [...halfGroup.children]) halfGroup.remove(m);
    for (const g of halfGeometries) g.dispose();
    halfGeometries = [];
  }

  function setSide(next: Side | null): void {
    if (next === side) return;
    side = next;
    clearHalves();
    if (side === null) {
      cursorState = 'hidden';
      cursorGroup.visible = false;
      return;
    }
    const mid = map.height / 2;
    halfMaterials[0]!.color.set(side === 'A' ? COLOR_A : COLOR_B);
    const own = side === 'A' ? buildRowsGeometry(map, 0, mid, LIFT_HALF) : buildRowsGeometry(map, mid, map.height, LIFT_HALF);
    const other = side === 'A' ? buildRowsGeometry(map, mid, map.height, LIFT_DIM) : buildRowsGeometry(map, 0, mid, LIFT_DIM);
    halfGeometries.push(own, other);
    const ownMesh = new THREE.Mesh(own, halfMaterials[0]);
    const otherMesh = new THREE.Mesh(other, halfMaterials[1]);
    ownMesh.renderOrder = 10;
    otherMesh.renderOrder = 11;
    halfGroup.add(ownMesh, otherMesh);
  }

  function setCursor(x: number, y: number, state: CursorState): void {
    cursorState = state;
    if (state === 'hidden') {
      cursorGroup.visible = false;
      return;
    }
    const color = state === 'valid' ? COLOR_VALID : COLOR_INVALID;
    cursorFillMat.color.set(color);
    cursorLineMat.color.set(color);
    const h = TILE_SIZE / 2;
    const fill = (cursorFillGeo.getAttribute('position') as THREE.BufferAttribute).array as Float32Array;
    const tmp: number[] = [];
    for (let dy = 0; dy < 2; dy++) {
      for (let dx = 0; dx < 2; dx++) {
        const tx = Math.min(map.width - 1, x + dx);
        const ty = Math.min(map.height - 1, y + dy);
        const cx = tileCenterX(map, tx);
        const cz = tileCenterZ(map, ty);
        const top = tileTopY(map, tx, ty) + LIFT_CURSOR;
        pushQuad(tmp, [cx - h, top, cz - h], [cx - h, top, cz + h], [cx + h, top, cz + h], [cx + h, top, cz - h]);
      }
    }
    fill.set(tmp);
    (cursorFillGeo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    const x0 = tileCenterX(map, x) - h;
    const x1 = tileCenterX(map, x + 1) + h;
    const z0 = tileCenterZ(map, y) - h;
    const z1 = tileCenterZ(map, y + 1) + h;
    const ty = blockTopY(map, x, y) + LIFT_CURSOR;
    const line = (cursorLineGeo.getAttribute('position') as THREE.BufferAttribute).array as Float32Array;
    line.set([x0, ty, z0, x0, ty, z1, x1, ty, z1, x1, ty, z0]);
    (cursorLineGeo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    cursorGroup.visible = side !== null;
  }

  function setSelection(block: { x: number; y: number } | null): void {
    hasSelection = block !== null;
    selGroup.visible = hasSelection;
    if (!block) return;
    selGroup.position.set(
      (tileCenterX(map, block.x) + tileCenterX(map, block.x + 1)) / 2,
      blockTopY(map, block.x, block.y) + LIFT_CURSOR + 0.01,
      (tileCenterZ(map, block.y) + tileCenterZ(map, block.y + 1)) / 2,
    );
  }

  function update(t: number): void {
    if (cursorState !== 'hidden') cursorFillMat.opacity = 0.3 + 0.12 * Math.sin(t * 6);
    if (hasSelection) selMat.opacity = 0.75 + 0.25 * Math.sin(t * 5);
  }

  // ---- Picking ----
  function pickAt(clientX: number, clientY: number): BlockPick | null {
    if (side === null) return null;
    const rect = dom.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -(((clientY - rect.top) / rect.height) * 2 - 1));
    camera.updateMatrixWorld();
    raycaster.setFromCamera(ndc, camera);
    const hit = raycaster.intersectObject(pickMesh, false)[0];
    if (!hit) return null;
    const p = hit.point.clone().addScaledVector(raycaster.ray.direction, PICK_NUDGE);
    const { cx, cy } = worldToTile(map, p.x, p.z);
    const tileX = Math.round(cx);
    const tileY = Math.round(cy);
    if (tileX < 0 || tileY < 0 || tileX >= map.width || tileY >= map.height) return null;
    const o = blockOriginFor(map, side, cx, cy);
    return { x: o.x, y: o.y, tileX, tileY };
  }

  let down: { button: number; x: number; y: number; time: number; shift: boolean } | null = null;

  const onDown = (e: PointerEvent): void => {
    if (side === null || e.target !== dom) {
      down = null;
      return;
    }
    down = { button: e.button, x: e.clientX, y: e.clientY, time: e.timeStamp, shift: e.shiftKey };
  };
  const onUp = (e: PointerEvent): void => {
    const d = down;
    down = null;
    if (!d || side === null || e.button !== d.button) return;
    const dist = Math.hypot(e.clientX - d.x, e.clientY - d.y);
    if (dist > CLICK_SLOP_PX || e.timeStamp - d.time > CLICK_MAX_MS) return;
    if (d.button === 0) {
      if (d.shift || e.shiftKey) return;
      const pick = pickAt(e.clientX, e.clientY);
      if (pick) callbacks.onClick(pick);
    } else if (d.button === 2) {
      callbacks.onCancel();
    }
  };
  const onMove = (e: PointerEvent): void => {
    if (side === null) return;
    callbacks.onHover(e.target === dom ? pickAt(e.clientX, e.clientY) : null);
  };
  const onLeave = (): void => {
    if (side !== null) callbacks.onHover(null);
  };
  const onCancelPointer = (): void => {
    down = null;
  };

  dom.addEventListener('pointerdown', onDown as EventListener, true);
  dom.addEventListener('pointermove', onMove as EventListener);
  dom.addEventListener('pointerleave', onLeave);
  window.addEventListener('pointerup', onUp as EventListener, true);
  window.addEventListener('pointercancel', onCancelPointer);

  return {
    object,
    setSide,
    setCursor,
    setSelection,
    update,
    dispose(): void {
      dom.removeEventListener('pointerdown', onDown as EventListener, true);
      dom.removeEventListener('pointermove', onMove as EventListener);
      dom.removeEventListener('pointerleave', onLeave);
      window.removeEventListener('pointerup', onUp as EventListener, true);
      window.removeEventListener('pointercancel', onCancelPointer);
      clearHalves();
      for (const m of halfMaterials) m.dispose();
      pickGeometry.dispose();
      pickMaterial.dispose();
      cursorFillGeo.dispose();
      cursorFillMat.dispose();
      cursorLineGeo.dispose();
      cursorLineMat.dispose();
      for (const g of selGeos) g.dispose();
      selMat.dispose();
      object.clear();
    },
  };
}
