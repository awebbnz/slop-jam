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
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Side } from '../../sim/types';
import { activeTheme, getQuality, outlineParam, outlinesEnabled } from '../style';
import { bakeTurningGeometry } from '../bake';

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
export function paletteFor(side: Side, wrecked: boolean, teamHex?: number): Palette {
  const hex = teamHex ?? TEAM_HEX[side];
  const wreck = (c: THREE.Color, k: number): THREE.Color => {
    if (!wrecked) return c;
    const hsl = { h: 0, s: 0, l: 0 };
    c.getHSL(hsl);
    c.setHSL(hsl.h, hsl.s * 0.55, hsl.l);
    return c.multiplyScalar(k);
  };
  const team = wreck(new THREE.Color().setHex(hex), 0.6);
  const teamDk = wreck(new THREE.Color().setHex(hex).multiplyScalar(TEAM_SHADE), 0.6);
  return {
    team,
    teamDk,
    metal: new THREE.Color().setHex(GUNMETAL).multiplyScalar(wrecked ? 0.8 : 1),
    dark: new THREE.Color().setHex(DARK),
    light: new THREE.Color().setHex(LIGHT),
    glow: new THREE.Color().setHex(ACCENT.glow),
    eye: new THREE.Color().setHex(ACCENT.eye),
    heal: new THREE.Color().setHex(ACCENT.heal),
    visor: new THREE.Color().setHex(ACCENT.visor),
  };
}

// ---- geometry helpers (mock-up `bbox`, `cyl`, `cylX`, `cylZ`); results are cached and shared ----

/** Chamfered box centred on the origin: ExtrudeGeometry with a one-segment bevel b (clamped to a third of each side). */
export function chamferBox(w: number, h: number, d: number, b = 0.05): THREE.BufferGeometry {
  return cached(`box:${w}:${h}:${d}:${b}`, () => {
    const bb = Math.min(b, w / 3, h / 3, d / 3);
    const sh = new THREE.Shape();
    sh.moveTo(-w / 2 + bb, -h / 2 + bb);
    sh.lineTo(w / 2 - bb, -h / 2 + bb);
    sh.lineTo(w / 2 - bb, h / 2 - bb);
    sh.lineTo(-w / 2 + bb, h / 2 - bb);
    const g = new THREE.ExtrudeGeometry(sh, {
      depth: d - 2 * bb,
      bevelEnabled: true,
      bevelSize: bb,
      bevelThickness: bb,
      bevelSegments: 1,
      steps: 1,
    });
    g.center();
    return g;
  });
}
/** Cylinder along y; r = bottom radius, r2 = top radius (default r). */
export function cyl(r: number, h: number, seg = 8, r2: number = r): THREE.BufferGeometry {
  return cached(`cyl:${r}:${h}:${seg}:${r2}`, () => new THREE.CylinderGeometry(r2, r, h, seg));
}
/** Cylinder along x (mock-up cylX). */
export function cylX(r: number, h: number, seg = 8, r2: number = r): THREE.BufferGeometry {
  return cached(`cylX:${r}:${h}:${seg}:${r2}`, () => new THREE.CylinderGeometry(r2, r, h, seg).rotateZ(-Math.PI / 2));
}
/** Cylinder along z (mock-up cylZ). */
export function cylZ(r: number, h: number, seg = 8): THREE.BufferGeometry {
  return cached(`cylZ:${r}:${h}:${seg}`, () => new THREE.CylinderGeometry(r, r, h, seg).rotateX(Math.PI / 2));
}
/** Low-poly icosahedron (detail 0 or 1). */
export function ico(r: number, detail = 0): THREE.BufferGeometry {
  return cached(`ico:${r}:${detail}`, () => new THREE.IcosahedronGeometry(r, detail));
}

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
export function bakeRig(key: string, palette: Palette, describe: (rig: Rig) => void, emissive = 0): Baked {
  // Low tier: the template's lit colours are pre-lit for the active theme, so the key includes both.
  const low = getQuality() === 'low';
  const theme = activeTheme();
  const fullKey = low ? `${key}|low:${theme.id}:${emissive}` : key;
  let tpl = templates.get(fullKey);
  if (!tpl) {
    tpl = bakeTemplate(palette, describe);
    if (low) {
      // Lit and glow are both unlit vertex colours in the low tier: one mesh per group (fewer draw calls).
      for (const g of tpl.groups) {
        const parts: THREE.BufferGeometry[] = [];
        if (g.lit) {
          parts.push(positionAndColor(bakeTurningGeometry(g.lit, theme, emissive)));
          g.lit.dispose();
        }
        if (g.glow) {
          parts.push(positionAndColor(g.glow));
          g.glow.dispose();
        }
        g.lit = parts.length === 0 ? null : parts.length === 1 ? parts[0]! : mergeGeometries(parts, false);
        if (parts.length > 1) for (const q of parts) q.dispose();
        g.glow = null;
      }
    }
    templates.set(fullKey, tpl);
  }
  return instantiate(tpl, emissive, low);
}

/** Cache key helper: `${kind}:${side}:${wrecked ? 1 : 0}:${teamHex hex}`. */
export function rigKey(kind: string, side: Side, wrecked: boolean, teamHex?: number): string {
  return `${kind}:${side}:${wrecked ? 1 : 0}:${(teamHex ?? TEAM_HEX[side]).toString(16)}`;
}

/** Shared outline material colour (preview comparison only: the game uses OUTLINE_COLOR or ?outline=). */
export function setOutlineColor(hex: number): void {
  outlineMaterial().color.setHex(hex);
}

/** Free every cached geometry and shared material (tests, page teardown). */
export function disposeKitCache(): void {
  for (const t of templates.values()) {
    for (const g of t.groups) {
      g.lit?.dispose();
      g.glow?.dispose();
      g.outline?.dispose();
    }
  }
  templates.clear();
  for (const g of geoCache.values()) g.dispose();
  geoCache.clear();
  shared.lit?.dispose();
  shared.glow?.dispose();
  shared.outline?.dispose();
  shared.muzzle?.dispose();
  shared.lit = shared.glow = shared.outline = shared.muzzle = null;
}

// ---------------------------------------------------------------------------------------------
// Implementation (private)
// ---------------------------------------------------------------------------------------------

const geoCache = new Map<string, THREE.BufferGeometry>();
function cached(key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry {
  let g = geoCache.get(key);
  if (!g) {
    g = make();
    geoCache.set(key, g);
  }
  return g;
}

const shared: {
  lit: THREE.MeshStandardMaterial | null;
  glow: THREE.MeshBasicMaterial | null;
  outline: THREE.MeshBasicMaterial | null;
  muzzle: THREE.MeshBasicMaterial | null;
} = { lit: null, glow: null, outline: null, muzzle: null };

function litBase(): THREE.MeshStandardMaterial {
  return (shared.lit ??= new THREE.MeshStandardMaterial({
    vertexColors: true,
    flatShading: true,
    roughness: 0.62,
    metalness: 0.08,
  }));
}
function glowMaterial(): THREE.MeshBasicMaterial {
  return (shared.glow ??= new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }));
}
function outlineMaterial(): THREE.MeshBasicMaterial {
  if (!shared.outline) {
    const choice = outlineParam();
    const hex = choice ? OUTLINE_COLORS[choice] : OUTLINE_COLOR;
    shared.outline = new THREE.MeshBasicMaterial({ side: THREE.BackSide, color: hex });
  }
  return shared.outline;
}
function muzzleMaterial(): THREE.MeshBasicMaterial {
  return (shared.muzzle ??= new THREE.MeshBasicMaterial({
    color: 0xfff1a8,
    transparent: true,
    opacity: 0.95,
    toneMapped: false,
  }));
}

/** Per-instance lit material: a clone of the shared one with a self-light uniform (one shared program). */
function makeLitMaterial(emissive: number): { mat: THREE.MeshStandardMaterial } {
  const mat = litBase().clone();
  const uniform = { value: emissive };
  mat.onBeforeCompile = (shader): void => {
    shader.uniforms['uSelfLight'] = uniform;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uSelfLight;')
      .replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vColor.rgb * uSelfLight;',
      );
  };
  mat.customProgramCacheKey = (): string => 'kit-lit-selflight';
  return { mat };
}

/**
 * Low tier (style.ts): unlit, colours pre-lit and tone mapped by bakeTurningGeometry, with a white
 * hit flash uniform (0..1) mixed in. One shared program; per-instance clone for the flash.
 */
function makeBakedMaterial(): { mat: THREE.MeshBasicMaterial; flash: { value: number } } {
  const mat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  const flash = { value: 0 };
  mat.onBeforeCompile = (shader): void => {
    shader.uniforms['uFlash'] = flash;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uFlash;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0), uFlash);');
  };
  mat.customProgramCacheKey = (): string => 'kit-baked-flash';
  return { mat, flash };
}

// ---- recording ----

interface PartRec {
  readonly geo: THREE.BufferGeometry;
  readonly slot: Slot;
  readonly matrix: THREE.Matrix4;
  /** Matrix of the inverted hull, or null when the part has no outline. */
  readonly outlineMatrix: THREE.Matrix4 | null;
}

interface GroupRec {
  readonly name: string;
  readonly parent: string | null;
  readonly pos: readonly [number, number, number];
  readonly rot: readonly [number, number, number];
  readonly parts: PartRec[];
  lit: THREE.BufferGeometry | null;
  glow: THREE.BufferGeometry | null;
  outline: THREE.BufferGeometry | null;
}

interface MuzzleRec {
  readonly group: string;
  readonly pos: readonly [number, number, number];
}

interface Template {
  readonly groups: GroupRec[];
  readonly muzzles: MuzzleRec[];
  readonly treadSpacing: number;
}

const templates = new Map<string, Template>();

const TREAD_SPACING = 0.14;
const TREADS = '__treads';
const IDENT_Q = new THREE.Quaternion();
const ONE = new THREE.Vector3(1, 1, 1);

class Recorder {
  readonly groups: GroupRec[] = [];
  readonly muzzles: MuzzleRec[] = [];
  readonly byName = new Map<string, GroupRec>();
  treadsOwner: string | null = null;

  add(
    name: string,
    parent: string | null,
    pos: readonly [number, number, number],
    rot: readonly [number, number, number],
  ): GroupRec {
    if (this.byName.has(name)) throw new Error(`rig: duplicate group name "${name}"`);
    const g: GroupRec = { name, parent, pos, rot, parts: [], lit: null, glow: null, outline: null };
    this.groups.push(g);
    this.byName.set(name, g);
    return g;
  }
}

class GroupApi implements RigGroup {
  constructor(
    private readonly rec: Recorder,
    private readonly g: GroupRec,
  ) {}

  get name(): string {
    return this.g.name;
  }

  part(geo: THREE.BufferGeometry, slot: Slot, x = 0, y = 0, z = 0, opts?: PartOptions): RigGroup {
    addPart(this.g, geo, slot, x, y, z, opts);
    return this;
  }

  limb(ax: number, ay: number, bx: number, by: number, t: number, slot: Slot, z = 0): RigGroup {
    const len = Math.hypot(bx - ax, by - ay);
    return this.part(chamferBox(len + t * 0.6, t, t, t * 0.25), slot, (ax + bx) / 2, (ay + by) / 2, z, {
      rot: [0, 0, Math.atan2(by - ay, bx - ax)],
    });
  }

  tracks(len: number, w: number, h: number, z: number): RigGroup {
    this.part(chamferBox(len, h, w, h * 0.35), 'dark', 0, h / 2, z);
    const n = Math.max(3, Math.round(len / 0.28));
    for (let i = 0; i < n; i++) {
      const x = -len / 2 + h * 0.4 + (i * (len - h * 0.8)) / (n - 1);
      this.part(cylZ(h * 0.3, w + 0.04, 8), 'metal', x, h * 0.45, z, { outline: false });
    }
    this.part(chamferBox(len * 1.02, 0.06, w + 0.06, 0.02), 'teamDk', 0, h + 0.02, z);
    // Tread lugs along the top and bottom run, in one rig-wide group under the first caller.
    if (this.rec.treadsOwner === null) {
      this.rec.treadsOwner = this.g.name;
      this.rec.add(TREADS, this.g.name, [0, 0, 0], [0, 0, 0]);
    }
    if (this.rec.treadsOwner === this.g.name) {
      const tg = this.rec.byName.get(TREADS);
      if (tg) {
        const lug = lugGeo(w + 0.02);
        const x0 = -len / 2 + 0.05;
        const x1 = len / 2 - 0.05 - TREAD_SPACING;
        for (let x = x0; x <= x1 + 1e-6; x += TREAD_SPACING) {
          addPart(tg, lug, 'dark', x, h - 0.015, z, { outline: false });
          addPart(tg, lug, 'dark', x, 0.015, z, { outline: false });
        }
      }
    }
    return this;
  }

  muzzle(x: number, y: number, z: number): RigGroup {
    this.rec.muzzles.push({ group: this.g.name, pos: [x, y, z] });
    return this;
  }

  group(name: string, x = 0, y = 0, z = 0, rot: readonly [number, number, number] = [0, 0, 0]): RigGroup {
    return new GroupApi(this.rec, this.rec.add(name, this.g.name, [x, y, z], rot));
  }
}

function lugGeo(w: number): THREE.BufferGeometry {
  return cached(`lug:${w}`, () => new THREE.BoxGeometry(0.05, 0.03, w));
}

function addPart(
  g: GroupRec,
  geo: THREE.BufferGeometry,
  slot: Slot,
  x: number,
  y: number,
  z: number,
  opts?: PartOptions,
): void {
  const rot = opts?.rot ?? [0, 0, 0];
  const sc = opts?.scale ?? [1, 1, 1];
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0], rot[1], rot[2], 'XYZ'));
  const pos = new THREE.Vector3(x, y, z);
  const matrix = new THREE.Matrix4().compose(pos, q, new THREE.Vector3(sc[0], sc[1], sc[2]));
  let outlineMatrix: THREE.Matrix4 | null = null;
  if (opts?.outline !== false) {
    // Mock-up `P`: grow each axis by 2t about the part's own bounding-box centre (before rotation).
    if (!geo.boundingBox) geo.computeBoundingBox();
    const bb = geo.boundingBox ?? new THREE.Box3();
    const size = bb.getSize(new THREE.Vector3());
    const c = bb.getCenter(new THREE.Vector3());
    const t = OUTLINE_THICKNESS;
    const k = new THREE.Vector3(
      (((size.x * sc[0]) + 2 * t) / Math.max(size.x * sc[0], 1e-3)) * sc[0],
      (((size.y * sc[1]) + 2 * t) / Math.max(size.y * sc[1], 1e-3)) * sc[1],
      (((size.z * sc[2]) + 2 * t) / Math.max(size.z * sc[2], 1e-3)) * sc[2],
    );
    const local = new THREE.Matrix4().compose(
      new THREE.Vector3(c.x * (sc[0] - k.x), c.y * (sc[1] - k.y), c.z * (sc[2] - k.z)),
      IDENT_Q,
      k,
    );
    const outer = new THREE.Matrix4().compose(pos, q, ONE);
    outlineMatrix = outer.multiply(local);
  }
  g.parts.push({ geo, slot, matrix, outlineMatrix });
}

function prepare(part: PartRec, matrix: THREE.Matrix4, color: THREE.Color | null, normals: boolean): THREE.BufferGeometry {
  let g = part.geo.clone();
  if (g.index) g = g.toNonIndexed();
  g.deleteAttribute('uv');
  g.deleteAttribute('uv1');
  g.deleteAttribute('uv2');
  g.deleteAttribute('uv3');
  if (!normals) g.deleteAttribute('normal');
  g.clearGroups();
  g.applyMatrix4(matrix);
  if (color) {
    const n = g.getAttribute('position').count;
    const arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      arr[i * 3] = color.r;
      arr[i * 3 + 1] = color.g;
      arr[i * 3 + 2] = color.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  }
  return g;
}

/** A non-indexed copy with only position and color (for merging the low tier's lit and glow meshes). */
function positionAndColor(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'color') g.deleteAttribute(name);
  return g;
}

function mergeAll(list: THREE.BufferGeometry[]): THREE.BufferGeometry | null {
  if (list.length === 0) return null;
  if (list.length === 1) return list[0] ?? null;
  const m = mergeGeometries(list, false);
  for (const g of list) g.dispose();
  return m;
}

function bakeTemplate(palette: Palette, describe: (rig: Rig) => void): Template {
  const rec = new Recorder();
  const root = new GroupApi(rec, rec.add('', null, [0, 0, 0], [0, 0, 0]));
  describe({ root });
  for (const g of rec.groups) {
    const lit: THREE.BufferGeometry[] = [];
    const glow: THREE.BufferGeometry[] = [];
    const outline: THREE.BufferGeometry[] = [];
    for (const p of g.parts) {
      const isGlow = GLOW_SLOTS.includes(p.slot);
      (isGlow ? glow : lit).push(prepare(p, p.matrix, palette[p.slot], !isGlow));
      if (p.outlineMatrix) outline.push(prepare(p, p.outlineMatrix, null, false));
    }
    g.lit = mergeAll(lit);
    g.glow = mergeAll(glow);
    g.outline = mergeAll(outline);
  }
  return { groups: rec.groups, muzzles: rec.muzzles, treadSpacing: TREAD_SPACING };
}

function instantiate(tpl: Template, emissive: number, low: boolean): Baked {
  const baked = low ? makeBakedMaterial() : null;
  const litMat: THREE.MeshStandardMaterial | THREE.MeshBasicMaterial = baked ? baked.mat : makeLitMaterial(emissive).mat;
  const groups = new Map<string, THREE.Group>();
  const rest = new Map<string, { readonly position: THREE.Vector3; readonly rotation: THREE.Euler }>();
  for (const g of tpl.groups) {
    const obj = new THREE.Group();
    obj.name = g.name;
    obj.position.set(g.pos[0], g.pos[1], g.pos[2]);
    obj.rotation.set(g.rot[0], g.rot[1], g.rot[2]);
    rest.set(g.name, { position: obj.position.clone(), rotation: obj.rotation.clone() });
    if (g.parent !== null) groups.get(g.parent)?.add(obj);
    groups.set(g.name, obj);
    if (g.lit) {
      const m = new THREE.Mesh(g.lit, litMat);
      m.castShadow = !low;
      m.receiveShadow = !low;
      obj.add(m);
    }
    if (g.glow) obj.add(new THREE.Mesh(g.glow, glowMaterial()));
    if (g.outline && outlinesEnabled()) {
      const m = new THREE.Mesh(g.outline, outlineMaterial());
      m.castShadow = false;
      obj.add(m);
    }
  }
  const object = groups.get('') ?? new THREE.Group();

  const muzzles: THREE.Mesh[] = [];
  for (const mz of tpl.muzzles) {
    const m = new THREE.Mesh(ico(0.12, 0), muzzleMaterial());
    m.position.set(mz.pos[0], mz.pos[1], mz.pos[2]);
    m.visible = false;
    groups.get(mz.group)?.add(m);
    muzzles.push(m);
  }

  const treads = groups.get(TREADS);
  let travelled = 0;

  return {
    object,
    groups,
    rest,
    muzzles,
    setFlash(f: number): void {
      if (baked) baked.flash.value = Math.min(1, f * 0.9);
      else (litMat as THREE.MeshStandardMaterial).emissive.setScalar(f * 0.9);
    },
    setMuzzles(r: number): void {
      const on = r > 0.05;
      for (const m of muzzles) {
        m.visible = on;
        if (on) m.scale.setScalar(0.4 + r * 1.6);
      }
    },
    scrollTreads(d: number): void {
      if (!treads) return;
      travelled = (travelled + d) % tpl.treadSpacing;
      treads.position.x = -travelled;
    },
    dispose(): void {
      litMat.dispose();
      for (const m of muzzles) m.removeFromParent();
      muzzles.length = 0;
    },
  };
}
