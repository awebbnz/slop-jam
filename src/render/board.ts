// Toy-diorama board renderer: stepped tile columns merged into one vertex-coloured mesh.
// Render only (floats are fine). Receives a HeightMap; never generates terrain itself.
import * as THREE from 'three';
import type { HeightMap } from '../sim/types';
import { heightAt, sideOfRow } from '../sim/types';
import { BOARD_FLOOR_Y, STEP_HEIGHT, TILE_SIZE, tileCenterX, tileCenterZ, tileTopY } from './layout';
import type { ThemeDef } from '../data/themes';
import type { RenderStyle } from './style';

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

/** STUB (director): visual v2 board. Sub-agent E2 replaces the body. */
function createBoardV2(map: HeightMap, theme: ThemeDef): BoardView {
  void theme;
  return createClassicBoard(map);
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
