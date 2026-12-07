// Visual v2 environment (render only; see docs/10-visual-v2-handover.md, V1).
// Sky dome, hemisphere and sun light (shadow camera fitted to the map), fog, ground plane,
// distant hills, clouds and scenery (trees, rocks) outside the board edge, for one theme.
// Seeded placement uses a render-only PRNG, never the sim PRNG.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { HeightMap } from '../sim/types';
import type { ThemeDef } from '../data/themes';
import { TILE_SIZE } from './layout';
import { getQuality } from './style';

/** World y of the ground plane around the board (the board's tiles sit at y >= 0; its columns reach BOARD_FLOOR_Y). */
export const ENV_GROUND_Y = -0.3;

export interface EnvironmentView {
  /** Add to the scene: sky dome, lights (and the sun's target), ground, hills, scenery, clouds. */
  readonly object: THREE.Group;
  /** Set as scene.fog by the caller. */
  readonly fog: THREE.Fog;
  /** The shadow-casting sun. Its shadow camera covers the whole board (with margin). */
  readonly sun: THREE.DirectionalLight;
  /** Per frame: t = wall-clock seconds (clouds drift); the sky dome follows the camera position. */
  update(t: number, camera: THREE.Camera): void;
  /** Enable or disable the sun's shadow (quality tier). */
  setShadows(on: boolean): void;
  dispose(): void;
}

// Local render-only tuning constants (not theme-specific).
const SKY_RADIUS = 180;
const SUN_DISTANCE = 60;
const SHADOW_MARGIN = 1.5;
const SCENERY_MARGIN = 1.5;
const SCENERY_SPREAD = 28; // world units beyond the keep-out rectangle
const SCENERY_CANDIDATES = 260;
const GROUND_RADIUS = 400;
const HILL_COUNT = 26;
const CLOUD_COUNT = 12;
const CLOUD_SPREAD = 260;
const CLOUD_SPEED = 0.8; // world units per second
const ENV_SEED_CONST = 0x51ab1e;

/** Small render-only PRNG (mulberry32). Returns floats in [0, 1). */
export function renderRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Seed for the environment's scenery, hills and clouds: depends only on the map size. */
export function environmentSeed(map: HeightMap): number {
  return (Math.imul(map.width, 73856093) ^ Math.imul(map.height, 19349663) ^ ENV_SEED_CONST) >>> 0;
}

/** Sun direction (unit vector from the origin toward the sun). */
export function sunDirection(theme: ThemeDef): THREE.Vector3 {
  const e = THREE.MathUtils.degToRad(theme.sun.elevation);
  const a = THREE.MathUtils.degToRad(theme.sun.azimuth);
  return new THREE.Vector3(Math.cos(e) * Math.sin(a), Math.sin(e), Math.cos(e) * Math.cos(a));
}

const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const SKY_FRAG = /* glsl */ `
uniform vec3 topCol;
uniform vec3 horCol;
uniform vec3 botCol;
uniform vec3 fogCol;
uniform vec3 sunDir;
varying vec3 vDir;
void main() {
  vec3 v = normalize(vDir);
  float h = v.y;
  vec3 c;
  if (h > 0.0) {
    c = mix(horCol, topCol, pow(h, 0.55));
    // Blend the lowest band into the fog colour so the ground's fogged edge meets the sky seamlessly.
    c = mix(fogCol, c, smoothstep(0.0, 0.14, h));
  } else {
    c = mix(fogCol, botCol, smoothstep(0.0, 0.6, -h) * 0.5);
  }
  float s = max(dot(v, normalize(sunDir)), 0.0);
  c += vec3(1.0, 0.9, 0.7) * (smoothstep(0.9975, 0.999, s) * 1.2 + pow(s, 60.0) * 0.25);
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

function makeSky(theme: ThemeDef, sunDir: THREE.Vector3): THREE.Mesh {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      topCol: { value: new THREE.Color(theme.sky.top) },
      horCol: { value: new THREE.Color(theme.sky.horizon) },
      botCol: { value: new THREE.Color(theme.sky.below) },
      fogCol: { value: new THREE.Color(theme.fog.color) },
      sunDir: { value: sunDir.clone() },
    },
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(SKY_RADIUS, 32, 16), mat);
  mesh.name = 'sky';
  mesh.renderOrder = -1;
  mesh.frustumCulled = false;
  return mesh;
}

/** Fit the sun's orthographic shadow camera around the board (all heights 0..1 plus a margin). */
function fitShadowCamera(sun: THREE.DirectionalLight, map: HeightMap): void {
  const hx = (map.width * TILE_SIZE) / 2;
  const hz = (map.height * TILE_SIZE) / 2;
  const cam = sun.shadow.camera;
  cam.position.copy(sun.position);
  cam.up.set(0, 1, 0);
  cam.lookAt(sun.target.position);
  cam.updateMatrixWorld(true);
  cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
  const p = new THREE.Vector3();
  for (const sx of [-1, 1])
    for (const sz of [-1, 1])
      for (const y of [-0.8, 1.0]) {
        p.set(sx * hx, y, sz * hz).applyMatrix4(cam.matrixWorldInverse);
        minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
        minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
        minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z);
      }
  cam.left = minX - SHADOW_MARGIN;
  cam.right = maxX + SHADOW_MARGIN;
  cam.bottom = minY - SHADOW_MARGIN;
  cam.top = maxY + SHADOW_MARGIN;
  // View-space z is negative in front of the camera.
  cam.near = Math.max(0.5, -maxZ - SHADOW_MARGIN);
  cam.far = -minZ + SHADOW_MARGIN + 10; // extra depth so tall scenery beyond the board still casts into it
  cam.updateProjectionMatrix();
}

function paintVertices(geo: THREE.BufferGeometry, color: THREE.Color): THREE.BufferGeometry {
  const n = geo.getAttribute('position').count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    arr[i * 3] = color.r;
    arr[i * 3 + 1] = color.g;
    arr[i * 3 + 2] = color.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}

function makeHills(theme: ThemeDef, rnd: () => number): THREE.Mesh {
  const parts: THREE.BufferGeometry[] = [];
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const pos = new THREE.Vector3();
  const axis = new THREE.Vector3(0, 1, 0);
  const col = new THREE.Color();
  for (let i = 0; i < HILL_COUNT; i++) {
    const a = rnd() * Math.PI * 2;
    const d = 110 + rnd() * 70;
    pos.set(Math.cos(a) * d, -2, Math.sin(a) * d);
    s.set(14 + rnd() * 18, 6 + rnd() * 14, 14 + rnd() * 14);
    q.setFromAxisAngle(axis, rnd() * 3);
    m.compose(pos, q, s);
    col.set(theme.hills[i % theme.hills.length]!);
    parts.push(paintVertices(new THREE.IcosahedronGeometry(1, 0).applyMatrix4(m), col));
  }
  const geo = mergeGeometries(parts, false);
  for (const g of parts) g.dispose();
  if (!geo) throw new Error('environment: hill merge failed');
  const mesh = new THREE.Mesh(
    geo,
    new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 1 }),
  );
  mesh.name = 'hills';
  return mesh;
}

function makeClouds(theme: ThemeDef, rnd: () => number): THREE.Mesh {
  const parts: THREE.BufferGeometry[] = [];
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  const euler = new THREE.Euler();
  for (let i = 0; i < CLOUD_COUNT; i++) {
    const cx = (rnd() - 0.5) * CLOUD_SPREAD;
    const cz = (rnd() - 0.5) * CLOUD_SPREAD;
    const cy = 70 + rnd() * 25; // well above the highest replay camera (about 80 x sin(60 deg))
    const size = 1.2 + rnd() * 1.5;
    const k = 3 + Math.floor(rnd() * 3);
    for (let j = 0; j < k; j++) {
      p.set(cx + (j * 1.6 - k * 0.8) * size * 2, cy + rnd() * 0.6 * size, cz + (rnd() - 0.5) * 1.2 * size * 2);
      s.set(1.4 + rnd(), 0.9 + rnd() * 0.5, 1.2 + rnd() * 0.4).multiplyScalar(size * 2);
      q.setFromEuler(euler.set(0, rnd() * 3, 0));
      m.compose(p, q, s);
      parts.push(new THREE.IcosahedronGeometry(1, 0).applyMatrix4(m));
    }
  }
  const geo = mergeGeometries(parts, false);
  for (const g of parts) g.dispose();
  if (!geo) throw new Error('environment: cloud merge failed');
  const mesh = new THREE.Mesh(
    geo,
    new THREE.MeshStandardMaterial({ color: theme.cloud, flatShading: true, roughness: 1 }),
  );
  mesh.name = 'clouds';
  mesh.frustumCulled = false;
  return mesh;
}

function makeScenery(map: HeightMap, theme: ThemeDef, rnd: () => number): THREE.InstancedMesh[] {
  const hx = (map.width * TILE_SIZE) / 2 + SCENERY_MARGIN;
  const hz = (map.height * TILE_SIZE) / 2 + SCENERY_MARGIN;

  const trunkG = new THREE.CylinderGeometry(0.05, 0.08, 0.5, 5).translate(0, 0.25, 0);
  const coneG = new THREE.ConeGeometry(0.4, 0.9, 6).translate(0, 0.45, 0);
  const blobG = new THREE.IcosahedronGeometry(0.5, 0);
  const rockG = new THREE.DodecahedronGeometry(0.3, 0);
  const flat = (): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ flatShading: true, roughness: 1 });
  const trunk = new THREE.InstancedMesh(trunkG, flat(), SCENERY_CANDIDATES);
  (trunk.material as THREE.MeshStandardMaterial).color.set(theme.trunk);
  const cone = new THREE.InstancedMesh(coneG, flat(), SCENERY_CANDIDATES * 2);
  const blob = new THREE.InstancedMesh(blobG, flat(), SCENERY_CANDIDATES);
  const rock = new THREE.InstancedMesh(rockG, flat(), SCENERY_CANDIDATES);
  trunk.name = 'scenery-trunk';
  cone.name = 'scenery-cone';
  blob.name = 'scenery-blob';
  rock.name = 'scenery-rock';
  const meshes = [trunk, cone, blob, rock];
  for (const im of meshes) {
    im.castShadow = true;
    im.receiveShadow = true;
    im.count = 0;
    im.frustumCulled = false;
  }

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  const axis = new THREE.Vector3(0, 1, 0);
  const col = new THREE.Color();
  const push = (im: THREE.InstancedMesh, x: number, y: number, z: number, sc: number, ry: number, c?: number): void => {
    q.setFromAxisAngle(axis, ry);
    s.setScalar(sc);
    p.set(x, y, z);
    m.compose(p, q, s);
    im.setMatrixAt(im.count, m);
    if (c !== undefined) im.setColorAt(im.count, col.set(c));
    im.count++;
  };

  const gy = ENV_GROUND_Y;
  for (let k = 0; k < SCENERY_CANDIDATES; k++) {
    // Rejection sample: denser near the board, nothing inside the keep-out rectangle.
    let x = 0, z = 0, ok = false;
    for (let tries = 0; tries < 30 && !ok; tries++) {
      x = (rnd() * 2 - 1) * (hx + SCENERY_SPREAD);
      z = (rnd() * 2 - 1) * (hz + SCENERY_SPREAD);
      const ox = Math.max(0, Math.abs(x) - hx);
      const oz = Math.max(0, Math.abs(z) - hz);
      const out = Math.max(ox, oz);
      if (out <= 0) continue;
      if (out > SCENERY_SPREAD) continue;
      ok = rnd() < 1 - (out / SCENERY_SPREAD) * 0.85;
    }
    if (!ok) continue;
    const kind = rnd();
    const sc = 1 + rnd() * 0.8;
    const leaf = theme.leaves[Math.floor(rnd() * theme.leaves.length)]!;
    const ry = rnd() * Math.PI * 2;
    if (kind < 0.45) {
      // Pine: trunk + two cones.
      push(trunk, x, gy, z, sc, ry);
      push(cone, x, gy + 0.3 * sc, z, sc, ry, leaf);
      push(cone, x, gy + 0.75 * sc, z, sc * 0.7, ry, leaf);
    } else if (kind < 0.8) {
      // Leafy tree: trunk + blob.
      push(trunk, x, gy, z, sc, ry);
      push(blob, x, gy + 0.85 * sc, z, sc, ry, leaf);
    } else {
      const rc = theme.rocks[Math.floor(rnd() * theme.rocks.length)]!;
      push(rock, x, gy + 0.1 * sc, z, sc * (0.8 + rnd() * 0.8), ry, rc);
    }
  }
  for (const im of meshes) {
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
  }
  return meshes;
}

export function createEnvironment(map: HeightMap, theme: ThemeDef): EnvironmentView {
  const object = new THREE.Group();
  object.name = 'environment';
  const rnd = renderRng(environmentSeed(map));
  const sunDir = sunDirection(theme);

  const sky = makeSky(theme, sunDir);

  const hemi = new THREE.HemisphereLight(theme.hemi.sky, theme.hemi.ground, theme.hemi.intensity);
  const sun = new THREE.DirectionalLight(theme.sun.color, theme.sun.intensity);
  sun.position.copy(sunDir).multiplyScalar(SUN_DISTANCE);
  sun.target.position.set(0, 0, 0);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.02;
  fitShadowCamera(sun, map);

  const fog = new THREE.Fog(theme.fog.color, theme.fog.near, theme.fog.far);

  const ground = new THREE.Mesh(
    new THREE.CircleGeometry(GROUND_RADIUS, 48).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: theme.ground, flatShading: true, roughness: 1 }),
  );
  ground.name = 'ground';
  ground.position.y = ENV_GROUND_Y;
  ground.receiveShadow = true;

  const hills = makeHills(theme, rnd);
  const scenery = makeScenery(map, theme, rnd);
  const clouds = makeClouds(theme, rnd);

  // Low tier (see style.ts): lights only. Sky dome, ground, hills, clouds and scenery are left out
  // (measured on SwiftShader: even a quarter of the scenery costs about 5 fps); the caller sets a
  // plain background colour. They stay built so update() needs no special case.
  if (getQuality() === 'low') {
    object.add(hemi, sun, sun.target);
  } else object.add(sky, hemi, sun, sun.target, ground, hills, ...scenery, clouds);

  return {
    object,
    fog,
    sun,
    update(t: number, camera: THREE.Camera): void {
      sky.position.copy(camera.position);
      // Drift along x, wrapping within one spread so the whole sheet loops.
      const off = (((t * CLOUD_SPEED) % CLOUD_SPREAD) + CLOUD_SPREAD) % CLOUD_SPREAD;
      clouds.position.x = off - CLOUD_SPREAD / 2;
    },
    setShadows(on: boolean): void {
      sun.castShadow = on;
    },
    dispose(): void {
      if (!sky.parent) object.add(sky, ground, hills, ...scenery, clouds); // low tier: free them too
      object.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.geometry.dispose();
          const mat = mesh.material;
          if (Array.isArray(mat)) for (const mm of mat) mm.dispose();
          else mat.dispose();
          if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose();
        }
      });
      hemi.dispose();
      sun.dispose();
      object.clear();
    },
  };
}
