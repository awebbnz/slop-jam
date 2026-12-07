// Toy-diorama board renderer: stepped tile columns merged into one vertex-coloured mesh.
// Render only (floats are fine). Receives a HeightMap; never generates terrain itself.
import * as THREE from 'three';
import type { HeightMap } from '../sim/types';
import { heightAt, sideOfRow } from '../sim/types';
import { BOARD_FLOOR_Y, STEP_HEIGHT, TILE_SIZE, tileCenterX, tileCenterZ, tileTopY } from './layout';
import type { ThemeDef } from '../data/themes';
import type { RenderStyle } from './style';
import { ENV_GROUND_Y } from './environment';
import { acesFilmic, bakeGeometryLighting, bakedColor, toneMapGeometryColors } from './bake';
import { getQuality } from './style';

export interface BoardView {
  /** Add this to the scene. Board centred on the origin, per layout.ts. */
  readonly object: THREE.Group;
  /** Per frame (visual v2 only: animated water). t = wall-clock seconds. */
  update?(t: number): void;
  /** Free geometries and materials. */
  dispose(): void;
}

export interface BoardOptions {
  /** 'classic' (default): today's unlit toy board. 'v2': lit, themed board (requires `theme`). */
  readonly style?: RenderStyle;
  readonly theme?: ThemeDef;
}

// ---- Tunable constants ----
const COLOR_MINT = 0xbfe8a6;
const COLOR_CREAM = 0xf3e3b5;
const COLOR_TEAM_A = 0xff8a3d;
const COLOR_TEAM_B = 0x2fc4c4;
const COLOR_WHITE = 0xffffff;
const COLOR_LOW_TINT = 0x8497b8; // muted blue-grey for tiles below 0
const COLOR_RIVER = 0x5bc0eb;
const COLOR_OUTLINE = 0x1d2342;
const COLOR_SLAB_SIDE = 0x2a3160;
const COLOR_SLAB_TOP = 0x3b4586;

const TEAM_TINT = 0.16;
const HEIGHT_UP_TINT = 0.07; // lerp toward white per step above 0
const HEIGHT_DOWN_TINT = 0.16; // lerp toward blue-grey per step below 0
const SIDE_BRIGHTNESS_X = 0.64; // x-facing side faces
const SIDE_BRIGHTNESS_Z_POS = 0.54; // +z facing
const SIDE_BRIGHTNESS_Z_NEG = 0.6; // -z facing
const RIVER_HALF_WIDTH = 0.2 * TILE_SIZE; // each side of the row 7/8 boundary
const RIVER_LIFT = 0.006; // lift of river quads above the top faces
const RIVER_SIDE_BRIGHTNESS = 0.85;
const OUTLINE_LIFT = 0.008;
const SLAB_MARGIN = 0.45 * TILE_SIZE;
const SLAB_DEPTH = 0.7;

type V3 = [number, number, number];

class MeshBuilder {
  readonly pos: number[] = [];
  readonly col: number[] = [];

  /** Add a quad; vertex order is fixed up so the front face points along `normal`. */
  quad(a: V3, b: V3, c: V3, d: V3, normal: V3, color: THREE.Color): void {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const flip = nx * normal[0] + ny * normal[1] + nz * normal[2] < 0;
    const order = flip ? [a, d, c, a, c, b] : [a, b, c, a, c, d];
    for (const p of order) {
      this.pos.push(p[0], p[1], p[2]);
      this.col.push(color.r, color.g, color.b);
    }
  }

  /** Horizontal rectangle at height y, facing up. */
  top(x0: number, x1: number, z0: number, z1: number, y: number, color: THREE.Color): void {
    this.quad([x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1], [0, 1, 0], color);
  }

  /** Vertical rectangle on a plane facing +-x. */
  sideX(x: number, z0: number, z1: number, y0: number, y1: number, dir: 1 | -1, color: THREE.Color): void {
    this.quad([x, y0, z0], [x, y0, z1], [x, y1, z1], [x, y1, z0], [dir, 0, 0], color);
  }

  /** Vertical rectangle on a plane facing +-z. */
  sideZ(z: number, x0: number, x1: number, y0: number, y1: number, dir: 1 | -1, color: THREE.Color): void {
    this.quad([x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z], [0, 0, dir], color);
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    return g;
  }
}

function scaled(c: THREE.Color, k: number): THREE.Color {
  return c.clone().multiplyScalar(k);
}

export function createBoard(map: HeightMap, opts: BoardOptions = {}): BoardView {
  if (opts.style === 'v2' && opts.theme) return createBoardV2(map, opts.theme);
  return createClassicBoard(map);
}

// ---- Visual v2 board ----
const V2_TEAM_A = 0xff8a3d;
const V2_TEAM_B = 0x2fc4c4;
const V2_SIDE_DARKEN = 0.9;
const V2_BORDER_MARGIN = 0.6; // dirt border width beyond the board edge
const V2_BORDER_HEIGHT = 0.25;
const V2_BORDER_FLAT = 0.45; // flat part of the border; the rest slopes down to the ground
const V2_WATER_HALF_WIDTH = 0.3;
const V2_WATER_LIFT = 0.03;
const V2_WATER_SEG_X = 4;
const V2_WATER_SEG_Z = 2;
const V2_WATER_AMPLITUDE = 0.01;
const V2_STONE_EVERY = 6;
const V2_STONE_FIRST = 2;
const V2_STONE_RADIUS = 0.08;
const V2_STONE_HEIGHT = 0.06;
const V2_STONE_SIDES = 7;

/** Integer hash of (x, y, salt) to [0, 1). Same input, same output, no PRNG state. */
function hash01(x: number, y: number, salt: number): number {
  let h = Math.imul(x ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(y + Math.imul(salt, 0x27d4eb2f), 0xc2b2ae35);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  h = Math.imul(h, 0x297a2d39);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

function pushTri(mesh: MeshBuilder, a: V3, b: V3, c: V3, normal: V3, color: THREE.Color): void {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  const order = nx * normal[0] + ny * normal[1] + nz * normal[2] < 0 ? [a, c, b] : [a, b, c];
  for (const p of order) {
    mesh.pos.push(p[0], p[1], p[2]);
    mesh.col.push(color.r, color.g, color.b);
  }
}

function createBoardV2(map: HeightMap, theme: ThemeDef): BoardView {
  const { width, height } = map;
  const mesh = new MeshBuilder();
  const half = TILE_SIZE / 2;
  const mid = height / 2;
  const teamA = new THREE.Color(V2_TEAM_A);
  const teamB = new THREE.Color(V2_TEAM_B);
  const grass = new THREE.Color(theme.grass);
  const high = new THREE.Color(theme.high);
  const sand = new THREE.Color(theme.sand);
  const dirt = new THREE.Color(theme.dirt);
  const rock = new THREE.Color(theme.rock);

  const h = (x: number, y: number): number | null =>
    x < 0 || y < 0 || x >= width || y >= height ? null : heightAt(map, x, y);

  const topColor = (x: number, y: number): THREE.Color => {
    const step = heightAt(map, x, y);
    const c = new THREE.Color();
    if (y === mid - 1 || y === mid) {
      c.copy(sand).offsetHSL(0, 0, (hash01(x, y, 4) - 0.5) * 0.05);
    } else {
      c.copy(step >= 3 ? high : grass).lerp(high, step * 0.08);
      c.offsetHSL((hash01(x, y, 1) - 0.5) * 0.03, (hash01(x, y, 2) - 0.5) * 0.08, (hash01(x, y, 3) - 0.5) * 0.06);
    }
    return c.lerp(sideOfRow(map, y) === 'A' ? teamA : teamB, theme.teamTint);
  };

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const cx = tileCenterX(map, x), cz = tileCenterZ(map, y);
      const x0 = cx - half, x1 = cx + half, z0 = cz - half, z1 = cz + half;
      const top = tileTopY(map, x, y);
      const here = heightAt(map, x, y);
      mesh.top(x0, x1, z0, z1, top, topColor(x, y));

      const sideColor = (here >= theme.rockFrom ? rock : dirt)
        .clone()
        .offsetHSL(0, 0, (hash01(x, y, 5) - 0.5) * 0.05)
        .multiplyScalar(V2_SIDE_DARKEN);
      const sides: Array<[number, number, 'x' | 'z', 1 | -1]> = [
        [x + 1, y, 'x', 1],
        [x - 1, y, 'x', -1],
        [x, y + 1, 'z', 1],
        [x, y - 1, 'z', -1],
      ];
      for (const [nx, ny, axis, dir] of sides) {
        const nh = h(nx, ny);
        if (nh !== null && nh >= here) continue;
        const low = nh === null ? BOARD_FLOOR_Y : Math.min(top, nh * STEP_HEIGHT);
        if (axis === 'x') mesh.sideX(dir === 1 ? x1 : x0, z0, z1, low, top, dir, sideColor);
        else mesh.sideZ(dir === 1 ? z1 : z0, x0, x1, low, top, dir, sideColor);
      }
    }
  }

  // Dirt border: flat shelf then a slope down to the ground plane.
  {
    const ex = (width * TILE_SIZE) / 2, ez = (height * TILE_SIZE) / 2;
    const g = ENV_GROUND_Y, yTop = g + V2_BORDER_HEIGHT;
    const ringColor = dirt.clone().multiplyScalar(0.85);
    const slopeColor = dirt.clone().multiplyScalar(0.72);
    const mx = ex + V2_BORDER_FLAT, mz = ez + V2_BORDER_FLAT;
    const ox = ex + V2_BORDER_MARGIN, oz = ez + V2_BORDER_MARGIN;
    // Each ring is four mitred trapezoids: +z, -z, +x, -x.
    const ring = (ix: number, iz: number, iy: number, jx: number, jz: number, jy: number, color: THREE.Color, up: number): void => {
      mesh.quad([-ix, iy, iz], [ix, iy, iz], [jx, jy, jz], [-jx, jy, jz], [0, up, 1], color);
      mesh.quad([-ix, iy, -iz], [ix, iy, -iz], [jx, jy, -jz], [-jx, jy, -jz], [0, up, -1], color);
      mesh.quad([ix, iy, -iz], [ix, iy, iz], [jx, jy, jz], [jx, jy, -jz], [1, up, 0], color);
      mesh.quad([-ix, iy, -iz], [-ix, iy, iz], [-jx, jy, jz], [-jx, jy, -jz], [-1, up, 0], color);
    };
    ring(ex, ez, yTop, mx, mz, yTop, ringColor, 1);
    ring(mx, mz, yTop, ox, oz, g, slopeColor, 0.6);
  }

  // Water strip and stepping stones along the midline boundary.
  const zb = (tileCenterZ(map, mid - 1) + tileCenterZ(map, mid)) / 2;
  const waterY = (x: number): number => Math.min(tileTopY(map, x, mid - 1), tileTopY(map, x, mid)) + V2_WATER_LIFT;

  const stone = new THREE.Color(theme.stone);
  for (let x = V2_STONE_FIRST; x < width; x += V2_STONE_EVERY) {
    for (const dz of [-0.5, 0.5]) {
      const sy = dz < 0 ? mid - 1 : mid;
      const sx = tileCenterX(map, x), sz = zb + dz * half;
      const y0 = Math.max(waterY(x), tileTopY(map, x, sy));
      const y1 = y0 + V2_STONE_HEIGHT;
      const c = stone.clone().offsetHSL(0, 0, (hash01(x, sy, 6) - 0.5) * 0.05);
      const ring: V3[] = [];
      for (let i = 0; i < V2_STONE_SIDES; i++) {
        const a = (i / V2_STONE_SIDES) * Math.PI * 2;
        ring.push([sx + Math.cos(a) * V2_STONE_RADIUS, 0, sz + Math.sin(a) * V2_STONE_RADIUS]);
      }
      for (let i = 0; i < V2_STONE_SIDES; i++) {
        const p = ring[i]!, q = ring[(i + 1) % V2_STONE_SIDES]!;
        pushTri(mesh, [sx, y1, sz], [p[0], y1, p[2]], [q[0], y1, q[2]], [0, 1, 0], c);
        const nrm: V3 = [(p[0] + q[0]) / 2 - sx, 0, (p[2] + q[2]) / 2 - sz];
        mesh.quad([p[0], y0, p[2]], [q[0], y0, q[2]], [q[0], y1, q[2]], [p[0], y1, p[2]], nrm, c.clone().multiplyScalar(V2_SIDE_DARKEN));
      }
    }
  }

  const low = getQuality() === 'low'; // low tier: light baked into the vertex colours, unlit (bake.ts)
  let geometry = mesh.build();
  geometry.computeVertexNormals(); // non-indexed: face normals, used by the shadow normal bias
  if (low) {
    geometry = bakeGeometryLighting(geometry, theme);
    toneMapGeometryColors(geometry);
  }
  const material = low
    ? new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false })
    : new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.9 });
  const boardMesh = new THREE.Mesh(geometry, material);
  boardMesh.castShadow = true;
  boardMesh.receiveShadow = true;

  // Water: per tile column, SEG_X x SEG_Z cells (non-indexed), animated in place.
  const wpos: number[] = [];
  const animated: Array<{ i: number; base: number; x: number; z: number }> = [];
  const vert = (x: number, y: number, z: number, interior: boolean): void => {
    if (interior) animated.push({ i: wpos.length, base: y, x, z });
    wpos.push(x, y, z);
  };
  for (let x = 0; x < width; x++) {
    const cx = tileCenterX(map, x), y = waterY(x);
    for (let iz = 0; iz < V2_WATER_SEG_Z; iz++) {
      for (let ix = 0; ix < V2_WATER_SEG_X; ix++) {
        const xa = cx - half + (ix / V2_WATER_SEG_X) * TILE_SIZE, xb = cx - half + ((ix + 1) / V2_WATER_SEG_X) * TILE_SIZE;
        const za = zb - V2_WATER_HALF_WIDTH + (iz / V2_WATER_SEG_Z) * 2 * V2_WATER_HALF_WIDTH;
        const zc = zb - V2_WATER_HALF_WIDTH + ((iz + 1) / V2_WATER_SEG_Z) * 2 * V2_WATER_HALF_WIDTH;
        const inner = (xv: number, zv: number): boolean =>
          zv > zb - V2_WATER_HALF_WIDTH + 1e-6 && zv < zb + V2_WATER_HALF_WIDTH - 1e-6 &&
          xv > cx - half + 1e-6 && xv < cx + half - 1e-6;
        // Up-facing winding: (xa,za) -> (xa,zc) -> (xb,za) is counter-clockwise seen from +y.
        const quadV: Array<[number, number]> = [[xa, za], [xa, zc], [xb, zc], [xa, za], [xb, zc], [xb, za]];
        for (const [vx, vz] of quadV) vert(vx, y, vz, inner(vx, vz));
      }
    }
  }
  const waterGeometry = new THREE.BufferGeometry();
  const waterAttr = new THREE.Float32BufferAttribute(wpos, 3);
  waterGeometry.setAttribute('position', waterAttr);
  waterGeometry.computeVertexNormals();
  const water = new THREE.Color(theme.water);
  const waterMaterial = low
    ? new THREE.MeshBasicMaterial({
        color: new THREE.Color(...acesFilmic(...bakedColor(theme, water.r, water.g, water.b, 0, 1, 0))),
        transparent: true, opacity: 0.85, toneMapped: false,
      })
    : new THREE.MeshStandardMaterial({ color: water, transparent: true, opacity: 0.85, roughness: 0.15, flatShading: true });
  const waterMesh = new THREE.Mesh(waterGeometry, waterMaterial);
  waterMesh.receiveShadow = true;
  waterMesh.renderOrder = 1;

  const object = new THREE.Group();
  object.name = 'board';
  object.add(boardMesh, waterMesh);

  return {
    object,
    update(t: number): void {
      const arr = waterAttr.array as Float32Array;
      for (const v of animated) {
        arr[v.i + 1] = v.base + V2_WATER_AMPLITUDE * Math.sin(t * 1.6 + v.x * 4 + v.z * 3);
      }
      waterAttr.needsUpdate = true;
    },
    dispose(): void {
      geometry.dispose();
      material.dispose();
      waterGeometry.dispose();
      waterMaterial.dispose();
    },
  };
}

function createClassicBoard(map: HeightMap): BoardView {
  const { width, height } = map;
  const mesh = new MeshBuilder();
  const lines: number[] = [];
  const outline = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): void => {
    lines.push(x0, y0, z0, x1, y1, z1);
  };

  const mint = new THREE.Color(COLOR_MINT);
  const cream = new THREE.Color(COLOR_CREAM);
  const white = new THREE.Color(COLOR_WHITE);
  const lowTint = new THREE.Color(COLOR_LOW_TINT);
  const teamA = new THREE.Color(COLOR_TEAM_A);
  const teamB = new THREE.Color(COLOR_TEAM_B);
  const river = new THREE.Color(COLOR_RIVER);
  const half = TILE_SIZE / 2;
  const mid = height / 2; // boundary between rows mid-1 and mid

  const h = (x: number, y: number): number | null =>
    x < 0 || y < 0 || x >= width || y >= height ? null : heightAt(map, x, y);

  const topColor = (x: number, y: number): THREE.Color => {
    const c = ((x + y) & 1) === 0 ? mint.clone() : cream.clone();
    c.lerp(sideOfRow(map, y) === 'A' ? teamA : teamB, TEAM_TINT);
    const step = heightAt(map, x, y);
    if (step > 0) c.lerp(white, Math.min(1, step * HEIGHT_UP_TINT));
    else if (step < 0) c.lerp(lowTint, Math.min(1, -step * HEIGHT_DOWN_TINT));
    return c;
  };

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const cx = tileCenterX(map, x), cz = tileCenterZ(map, y);
      const x0 = cx - half, x1 = cx + half, z0 = cz - half, z1 = cz + half;
      const top = tileTopY(map, x, y);
      const tc = topColor(x, y);
      mesh.top(x0, x1, z0, z1, top, tc);

      // Side faces: only where the neighbour is lower or the board ends.
      const sides: Array<[number, number, 'x' | 'z', 1 | -1]> = [
        [x + 1, y, 'x', 1],
        [x - 1, y, 'x', -1],
        [x, y + 1, 'z', 1],
        [x, y - 1, 'z', -1],
      ];
      for (const [nx, ny, axis, dir] of sides) {
        const nh = h(nx, ny);
        const low = nh === null ? BOARD_FLOOR_Y : Math.min(top, nh * STEP_HEIGHT);
        const here = heightAt(map, x, y);
        if (nh !== null && nh >= here) continue;
        const k = axis === 'x' ? SIDE_BRIGHTNESS_X : dir === 1 ? SIDE_BRIGHTNESS_Z_POS : SIDE_BRIGHTNESS_Z_NEG;
        const isRiverFace = axis === 'z' && ((dir === 1 && y === mid - 1) || (dir === -1 && y === mid));
        const sc = isRiverFace ? scaled(river, RIVER_SIDE_BRIGHTNESS) : scaled(tc, k);
        if (axis === 'x') mesh.sideX(dir === 1 ? x1 : x0, z0, z1, low, top, dir, sc);
        else mesh.sideZ(dir === 1 ? z1 : z0, x0, x1, low, top, dir, sc);

        // Outline: top edge of the higher tile where height changes / board perimeter.
        const ty = top + OUTLINE_LIFT;
        if (axis === 'x') {
          const px = dir === 1 ? x1 : x0;
          outline(px, ty, z0, px, ty, z1);
        } else {
          const pz = dir === 1 ? z1 : z0;
          outline(x0, ty, pz, x1, ty, pz);
        }
      }

      // River bands on the top faces beside the row mid-1 / mid boundary.
      if (y === mid - 1) mesh.top(x0, x1, z1 - RIVER_HALF_WIDTH, z1, top + RIVER_LIFT, river);
      if (y === mid) mesh.top(x0, x1, z0, z0 + RIVER_HALF_WIDTH, top + RIVER_LIFT, river);
    }
  }

  // Vertical outlines on cliff corners at the perimeter, to chunk the silhouette.
  // (Kept to the four board corners to stay quiet.)
  for (const [x, y] of [[0, 0], [width - 1, 0], [0, height - 1], [width - 1, height - 1]] as const) {
    const sx = x === 0 ? -1 : 1, sz = y === 0 ? -1 : 1;
    const px = tileCenterX(map, x) + sx * half, pz = tileCenterZ(map, y) + sz * half;
    outline(px, BOARD_FLOOR_Y, pz, px, tileTopY(map, x, y) + OUTLINE_LIFT, pz);
  }

  // Base slab.
  const bx = (width * TILE_SIZE) / 2 + SLAB_MARGIN;
  const bz = (height * TILE_SIZE) / 2 + SLAB_MARGIN;
  const sy1 = BOARD_FLOOR_Y, sy0 = BOARD_FLOOR_Y - SLAB_DEPTH;
  const slabSide = new THREE.Color(COLOR_SLAB_SIDE);
  mesh.top(-bx, bx, -bz, bz, sy1, new THREE.Color(COLOR_SLAB_TOP));
  mesh.sideX(bx, -bz, bz, sy0, sy1, 1, scaled(slabSide, SIDE_BRIGHTNESS_X + 0.3));
  mesh.sideX(-bx, -bz, bz, sy0, sy1, -1, scaled(slabSide, SIDE_BRIGHTNESS_X + 0.3));
  mesh.sideZ(bz, -bx, bx, sy0, sy1, 1, scaled(slabSide, SIDE_BRIGHTNESS_Z_POS + 0.3));
  mesh.sideZ(-bz, -bx, bx, sy0, sy1, -1, scaled(slabSide, SIDE_BRIGHTNESS_Z_NEG + 0.3));
  mesh.quad([-bx, sy0, -bz], [bx, sy0, -bz], [bx, sy0, bz], [-bx, sy0, bz], [0, -1, 0], scaled(slabSide, 0.6));
  // Slab top-edge outline.
  const sl = sy1 + OUTLINE_LIFT;
  outline(-bx, sl, -bz, bx, sl, -bz);
  outline(bx, sl, -bz, bx, sl, bz);
  outline(bx, sl, bz, -bx, sl, bz);
  outline(-bx, sl, bz, -bx, sl, -bz);
  outline(-bx, sy0, -bz, bx, sy0, -bz);
  outline(bx, sy0, -bz, bx, sy0, bz);
  outline(bx, sy0, bz, -bx, sy0, bz);
  outline(-bx, sy0, bz, -bx, sy0, -bz);
  for (const [px, pz] of [[-bx, -bz], [bx, -bz], [bx, bz], [-bx, bz]] as const) outline(px, sy0, pz, px, sy1, pz);

  const geometry = mesh.build();
  const material = new THREE.MeshBasicMaterial({ vertexColors: true });
  const lineGeometry = new THREE.BufferGeometry();
  lineGeometry.setAttribute('position', new THREE.Float32BufferAttribute(lines, 3));
  const lineMaterial = new THREE.LineBasicMaterial({ color: COLOR_OUTLINE });

  const object = new THREE.Group();
  object.name = 'board';
  object.add(new THREE.Mesh(geometry, material));
  object.add(new THREE.LineSegments(lineGeometry, lineMaterial));

  return {
    object,
    dispose(): void {
      geometry.dispose();
      material.dispose();
      lineGeometry.dispose();
      lineMaterial.dispose();
    },
  };
}
