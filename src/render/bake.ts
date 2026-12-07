// Baked lighting for the visual v2 low quality tier (render only).
// Static, flat-shaded surfaces (board, water) and the unit models is drawn with unlit MeshBasicMaterial whose
// colours already include the theme's light, so a software renderer shades every pixel as cheaply as
// the classic board. The formula is three.js's diffuse term for MeshStandardMaterial (physically
// based light units, metalness 0, specular ignored), in linear colour space (THREE.Color is linear):
//   lit = albedo * (max(0, n.L) * sunColor * sunIntensity + mix(hemiGround, hemiSky, 0.5 n.y + 0.5) * hemiIntensity) / PI
// The low tier also turns the renderer's tone mapping off, so every baked colour is passed through the
// same ACES Filmic curve here (acesFilmic) and drawn with toneMapped: false: the low tier keeps the
// high tier's colours without a per-pixel tone mapping pass. Shadows are not baked.
import * as THREE from 'three';
import type { ThemeDef } from '../data/themes';
import { sunDirection } from './environment';

interface Light {
  sx: number; sy: number; sz: number;
  sun: THREE.Color;
  sky: THREE.Color;
  ground: THREE.Color;
}
const cache = new WeakMap<ThemeDef, Light>();

function lightFor(theme: ThemeDef): Light {
  let l = cache.get(theme);
  if (!l) {
    const d = sunDirection(theme);
    l = {
      sx: d.x, sy: d.y, sz: d.z,
      sun: new THREE.Color(theme.sun.color).multiplyScalar(theme.sun.intensity),
      sky: new THREE.Color(theme.hemi.sky).multiplyScalar(theme.hemi.intensity),
      ground: new THREE.Color(theme.hemi.ground).multiplyScalar(theme.hemi.intensity),
    };
    cache.set(theme, l);
  }
  return l;
}

/** Pure: the lit colour for a linear albedo (r, g, b) and a unit face normal (nx, ny, nz). */
export function bakedColor(
  theme: ThemeDef,
  r: number,
  g: number,
  b: number,
  nx: number,
  ny: number,
  nz: number,
): [number, number, number] {
  const l = lightFor(theme);
  const dot = Math.max(0, nx * l.sx + ny * l.sy + nz * l.sz);
  const w = 0.5 * ny + 0.5;
  const ir = dot * l.sun.r + l.ground.r + (l.sky.r - l.ground.r) * w;
  const ig = dot * l.sun.g + l.ground.g + (l.sky.g - l.ground.g) * w;
  const ib = dot * l.sun.b + l.ground.b + (l.sky.b - l.ground.b) * w;
  return [(r * ir) / Math.PI, (g * ig) / Math.PI, (b * ib) / Math.PI];
}

/**
 * Multiply a non-indexed geometry's `color` attribute in place by the theme's light, using each
 * triangle's face normal. Adds a `color` attribute of white (1, 1, 1) first if there is none.
 * An indexed geometry is converted with toNonIndexed() first, so use the returned geometry.
 */
export function bakeGeometryLighting(geometry: THREE.BufferGeometry, theme: ThemeDef): THREE.BufferGeometry {
  const geo = geometry.index ? geometry.toNonIndexed() : geometry;
  const pos = geo.getAttribute('position');
  let col = geo.getAttribute('color') as THREE.BufferAttribute | undefined;
  if (!col) {
    col = new THREE.Float32BufferAttribute(new Float32Array(pos.count * 3).fill(1), 3);
    geo.setAttribute('color', col);
  }
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const n = new THREE.Vector3(), e = new THREE.Vector3();
  for (let i = 0; i + 2 < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i);
    b.fromBufferAttribute(pos, i + 1);
    c.fromBufferAttribute(pos, i + 2);
    n.subVectors(c, b).cross(e.subVectors(a, b));
    if (n.lengthSq() > 0) n.normalize();
    else n.set(0, 1, 0);
    for (let k = i; k < i + 3; k++) {
      const [r, g, bl] = bakedColor(theme, col.getX(k), col.getY(k), col.getZ(k), n.x, n.y, n.z);
      col.setXYZ(k, r, g, bl);
    }
  }
  col.needsUpdate = true;
  return geo;
}

/** RRT + ODT fit, as in three.js tonemapping_pars_fragment. */
function rrtOdt(v: number): number {
  return (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.432951) + 0.238081);
}

/** Pure: three.js ACESFilmicToneMapping of a linear colour (exposure 1), clamped to 0..1, still linear. */
export function acesFilmic(r: number, g: number, b: number): [number, number, number] {
  const k = 1 / 0.6;
  r *= k;
  g *= k;
  b *= k;
  // ACESInputMat (GLSL mat3 is column-major: these are its rows written out).
  const ir = 0.59719 * r + 0.35458 * g + 0.04823 * b;
  const ig = 0.076 * r + 0.90834 * g + 0.01566 * b;
  const ib = 0.0284 * r + 0.13383 * g + 0.83777 * b;
  const fr = rrtOdt(ir), fg = rrtOdt(ig), fb = rrtOdt(ib);
  const clamp = (v: number): number => Math.min(1, Math.max(0, v));
  return [
    clamp(1.60475 * fr - 0.53108 * fg - 0.07367 * fb),
    clamp(-0.10208 * fr + 1.10813 * fg - 0.00605 * fb),
    clamp(-0.00327 * fr - 0.07276 * fg + 1.07602 * fb),
  ];
}

/** Apply acesFilmic to a geometry's `color` attribute in place (after bakeGeometryLighting). */
export function toneMapGeometryColors(geometry: THREE.BufferGeometry): void {
  const col = geometry.getAttribute('color') as THREE.BufferAttribute;
  for (let k = 0; k < col.count; k++) {
    const [r, g, b] = acesFilmic(col.getX(k), col.getY(k), col.getZ(k));
    col.setXYZ(k, r, g, b);
  }
  col.needsUpdate = true;
}

const AZIMUTH_SAMPLES = 32;

/**
 * Unit models turn, so their light cannot be fixed to a face. This bakes a rotation-invariant
 * version: the sun term averaged over every heading (the hemisphere term only depends on n.y),
 * plus the self-light (albedo x selfLight), then tone mapped. Non-indexed result, face normals.
 */
export function bakeTurningGeometry(
  geometry: THREE.BufferGeometry,
  theme: ThemeDef,
  selfLight: number,
): THREE.BufferGeometry {
  const geo = geometry.index ? geometry.toNonIndexed() : geometry.clone();
  const l = lightFor(theme);
  const lh = Math.hypot(l.sx, l.sz);
  const pos = geo.getAttribute('position');
  const col = geo.getAttribute('color') as THREE.BufferAttribute;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const n = new THREE.Vector3(), e = new THREE.Vector3();
  for (let i = 0; i + 2 < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i);
    b.fromBufferAttribute(pos, i + 1);
    c.fromBufferAttribute(pos, i + 2);
    n.subVectors(c, b).cross(e.subVectors(a, b));
    if (n.lengthSq() > 0) n.normalize();
    else n.set(0, 1, 0);
    const nh = Math.hypot(n.x, n.z);
    let dot = 0;
    for (let k = 0; k < AZIMUTH_SAMPLES; k++) {
      dot += Math.max(0, n.y * l.sy + nh * lh * Math.cos((k / AZIMUTH_SAMPLES) * Math.PI * 2));
    }
    dot /= AZIMUTH_SAMPLES;
    const w = 0.5 * n.y + 0.5;
    const ir = (dot * l.sun.r + l.ground.r + (l.sky.r - l.ground.r) * w) / Math.PI + selfLight;
    const ig = (dot * l.sun.g + l.ground.g + (l.sky.g - l.ground.g) * w) / Math.PI + selfLight;
    const ib = (dot * l.sun.b + l.ground.b + (l.sky.b - l.ground.b) * w) / Math.PI + selfLight;
    for (let k = i; k < i + 3; k++) {
      const [r, g, bl] = acesFilmic(col.getX(k) * ir, col.getY(k) * ig, col.getZ(k) * ib);
      col.setXYZ(k, r, g, bl);
    }
  }
  col.needsUpdate = true;
  return geo;
}
