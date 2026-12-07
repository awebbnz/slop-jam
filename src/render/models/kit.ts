// Visual v2 model kit (render only). Shared by the eight unit builders in this folder.
//
// HOW A MODEL IS BUILT (draw-call budget, docs/10 V2 task 3):
// A builder describes its model once as a *rig*: a tree of named groups (the parts that move
// relative to each other: body, turret, gun, legs ...), each holding static *parts* (a geometry,
// a paint slot, a position and an optional rotation). `bakeRig` merges every group's parts into
// at most three meshes:
//   - lit:     all non-glow slots, vertex colours, one flat-shaded MeshStandardMaterial,
//   - glow:    the emissive accent slots (glow, eye, heal, visor), unlit vertex colours,
//   - outline: an inverted hull of every part with outline=true (back faces, OUTLINE colour),
// so a model costs about 3 draw calls per moving group (plus muzzle flashes while firing, and any
// special per-instance meshes a builder adds such as Shelly's dome).
// Baked geometry is cached by key (kind, side, wrecked, team paint); every instance shares it and
// owns only its lit material (cloned, for the white hit flash) and its muzzle flash meshes.
//
// Units of the mock-up are kept: the model is authored at mock-up size (forward +x, ground at y=0)
// and units.ts scales it by unitScale(kind) / footprint.
import * as THREE from 'three';
import type { Side } from '../../sim/types';

export type Slot = 'team' | 'teamDk' | 'metal' | 'dark' | 'light' | 'glow' | 'eye' | 'heal' | 'visor';
/** Slots drawn unlit in the glow mesh. */
export const GLOW_SLOTS: readonly Slot[] = ['glow', 'eye', 'heal', 'visor'];

export type Palette = Readonly<Record<Slot, THREE.Color>>;

export const TEAM_HEX: Readonly<Record<Side, number>> = { A: 0xff8a3d, B: 0x2fc4c4 };
export const GUNMETAL = 0x8a93a8;
export const DARK = 0x3a3f52;
export const LIGHT = 0xe8ebf1;
export const ACCENT = { glow: 0xffe27a, eye: 0xff3d9a, heal: 0x7dff9b, visor: 0x5df2ff } as const;
/** Team shade = team paint x this. */
export const TEAM_SHADE = 0.72;

/** Outline colours under comparison (D10). OUTLINE_COLOR is the one constant in use. */
export const OUTLINE_COLORS = { navy: 0x1d2342, grey: 0x2a2c31 } as const;
export const OUTLINE_COLOR: number = OUTLINE_COLORS.grey;
/** Inverted-hull thickness in model units (mock-up: 0.028). */
export const OUTLINE_THICKNESS = 0.028;

/**
 * Paint for one side. Wrecked: team paint darker and desaturated (team shade follows).
 * `teamHex` is the theme's team paint (default TEAM_HEX[side]).
 */
export declare function paletteFor(side: Side, wrecked: boolean, teamHex?: number): Palette;

// ---- geometry helpers (mock-up `bbox`, `cyl`, `cylX`, `cylZ`); results are cached and shared ----

/** Chamfered box centred on the origin: ExtrudeGeometry with a one-segment bevel b (clamped to a third of each side). */
export declare function chamferBox(w: number, h: number, d: number, b?: number): THREE.BufferGeometry;
/** Cylinder along y; r = bottom radius, r2 = top radius (default r). */
export declare function cyl(r: number, h: number, seg?: number, r2?: number): THREE.BufferGeometry;
/** Cylinder along x (mock-up cylX). */
export declare function cylX(r: number, h: number, seg?: number, r2?: number): THREE.BufferGeometry;
/** Cylinder along z (mock-up cylZ). */
export declare function cylZ(r: number, h: number, seg?: number): THREE.BufferGeometry;
/** Low-poly icosahedron (detail 0 or 1). */
export declare function ico(r: number, detail?: number): THREE.BufferGeometry;

export interface PartOptions {
  /** Draw an outline around this part (default true; the mock-up's `ol` flag). */
  readonly outline?: boolean;
  /** Euler rotation (x, y, z radians, order XYZ) applied before the position. */
  readonly rot?: readonly [number, number, number];
  /** Non-uniform scale applied before the rotation. */
  readonly scale?: readonly [number, number, number];
}

export interface RigGroup {
  readonly name: string;
  /** Add a static part to this group at (x, y, z) in group space. */
  part(geo: THREE.BufferGeometry, slot: Slot, x?: number, y?: number, z?: number, opts?: PartOptions): RigGroup;
  /** Mock-up `limb`: a chamfered bar from (ax, ay) to (bx, by) in the group's xy plane at depth z, thickness t. */
  limb(ax: number, ay: number, bx: number, by: number, t: number, slot: Slot, z?: number): RigGroup;
  /**
   * Mock-up `tracks`: a track block along x at depth z (length len, width w, height h): dark track,
   * team-shade fender, road wheels (static, merged). Also adds tread lugs to the shared tread group
   * of the rig (scrolled by `Baked.scrollTreads`), so tracks read as moving.
   */
  tracks(len: number, w: number, h: number, z: number): RigGroup;
  /** Muzzle flash anchor (per instance, hidden unless firing). */
  muzzle(x: number, y: number, z: number): RigGroup;
  /** Child moving group (name unique in the rig). rot = initial Euler rotation. */
  group(name: string, x?: number, y?: number, z?: number, rot?: readonly [number, number, number]): RigGroup;
}

export interface Rig {
  readonly root: RigGroup;
}

/** One built model instance. */
export interface Baked {
  /** Root group (unscaled, forward +x). */
  readonly object: THREE.Group;
  /** Moving groups by name (the root is ''); rest transforms are stored in `rest`. */
  readonly groups: ReadonlyMap<string, THREE.Group>;
  /** Rest position and rotation of each group, for animations that offset from rest. */
  readonly rest: ReadonlyMap<string, { readonly position: THREE.Vector3; readonly rotation: THREE.Euler }>;
  /** Muzzle flash meshes in declaration order. */
  readonly muzzles: readonly THREE.Mesh[];
  /** White hit flash 0..1 on this instance's lit material. */
  setFlash(f: number): void;
  /** Show the muzzle flashes for a recoil 0..1 (visible above about 0.05, scaled up with recoil). */
  setMuzzles(recoil: number): void;
  /** Advance the tread lugs by `distance` model units (0 = still). No-op without tracks. */
  scrollTreads(distance: number): void;
  /** Free per-instance materials and meshes (not the cached geometry). */
  dispose(): void;
}

/**
 * Build (once per key) and instantiate a rig. `key` must identify everything that changes the
 * geometry or colours: for example `pip:A:0:ff8a3d`. `describe` is called only on a cache miss.
 * `emissive` = the theme's unitEmissive (self-light as a fraction of the paint).
 */
export declare function bakeRig(key: string, palette: Palette, describe: (rig: Rig) => void, emissive?: number): Baked;

/** Cache key helper: `${kind}:${side}:${wrecked ? 1 : 0}:${teamHex hex}`. */
export declare function rigKey(kind: string, side: Side, wrecked: boolean, teamHex?: number): string;

/** Shared outline material colour (preview comparison only: the game uses OUTLINE_COLOR or ?outline=). */
export declare function setOutlineColor(hex: number): void;

/** Free every cached geometry and shared material (tests, page teardown). */
export declare function disposeKitCache(): void;
