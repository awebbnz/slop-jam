// Units preview: ?seed=N&yaw=DEG&pitch=DEG&dist=N. Fixed camera, all 8 kinds for both sides.
import * as THREE from 'three';
import { generateTerrain } from '../sim/terrain';
import { heightAt, UNIT_KINDS } from '../sim/types';
import type { Facing, Side } from '../sim/types';
import { createBoard } from '../render/board';
import { createUnitLayer } from '../render/units';
import type { UnitSpec } from '../render/units';
import { isV2, setActiveTheme } from '../render/style';
import { createStage, setupRenderer } from '../render/stage';
import type { Stage } from '../render/stage';
import { MODEL_BUILDERS } from '../render/models';
import { modelYaw } from '../render/models/types';
import type { UnitModel } from '../render/models/types';
import { OUTLINE_COLORS, setOutlineColor } from '../render/models/kit';
import { unitScale } from '../render/sprites';
import { THEMES } from '../data/themes';
import type { ThemeDef } from '../data/themes';

const params = new URLSearchParams(location.search);
const seed = Number(params.get('seed') ?? '1') | 0;
const yawDeg = Number(params.get('yaw') ?? '0');
const pitchDeg = Number(params.get('pitch') ?? '50');
const dist = Number(params.get('dist') ?? '22');

const map = generateTerrain(seed);
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(window.devicePixelRatio);
renderer.setSize(window.innerWidth, window.innerHeight);
document.body.appendChild(renderer.domElement);

const v2 = isV2();
const gallery = v2 && params.get('gallery') === '1';
const compare = gallery && params.get('outline') === 'compare';
const themeId = params.get('theme');
const galleryTheme: ThemeDef | null = gallery && (themeId === 'valley' || themeId === 'golden') ? THEMES[themeId] : null;
(window as unknown as { __renderer: THREE.WebGLRenderer }).__renderer = renderer;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x8fd3ff);
let stage: Stage | null = null;
if (v2 && !gallery) {
  setupRenderer(renderer, scene);
  stage = createStage(scene, map, seed);
} else if (!v2) {
  const board = createBoard(map);
  scene.add(board.object);
}

const layer = createUnitLayer(map);
if (!gallery) scene.add(layer.object);

if (!gallery) {

let id = 1;
const used = new Set<string>();
function place(kind: (typeof UNIT_KINDS)[number], side: Side, x: number, y: number, facing: Facing): void {
  used.add(`${x},${y}`);
  const spec: UnitSpec = { id: id++, kind, side, x, y, facing };
  layer.add(spec);
}

const xStep = Math.max(1, Math.floor((map.width - 2) / UNIT_KINDS.length));
const rowA = Math.round(map.height * 0.2);
const rowB = map.height - 1 - rowA;
UNIT_KINDS.forEach((kind, i) => {
  const x = Math.min(map.width - 1, 1 + xStep / 2 + i * xStep) | 0;
  place(kind, 'A', x, rowA, 0);
  place(kind, 'B', x, rowB, 2);
});

// Extra units on high ground (height >= 3 when available), facings 1 and 3, kept apart from each other.
const tiles: Array<{ x: number; y: number; h: number }> = [];
for (let y = 0; y < map.height; y++) for (let x = 0; x < map.width; x++) tiles.push({ x, y, h: heightAt(map, x, y) });
tiles.sort((a, b) => b.h - a.h || a.y - b.y || a.x - b.x);
const placed: Array<{ x: number; y: number }> = [];
const far = (t: { x: number; y: number }): boolean =>
  !used.has(`${t.x},${t.y}`) && [...placed].every((p) => Math.max(Math.abs(p.x - t.x), Math.abs(p.y - t.y)) >= 4) &&
  Math.abs(t.y - rowA) > 2 && Math.abs(t.y - rowB) > 2;
let n = 0;
for (const t of tiles) {
  if (n >= 6) break;
  if (!far(t)) continue;
  placed.push(t);
  place(UNIT_KINDS[(n * 3 + 1) % UNIT_KINDS.length]!, n % 2 === 0 ? 'A' : 'B', t.x, t.y, n % 2 === 0 ? 1 : 3);
  n++;
}
}

const camera = new THREE.PerspectiveCamera(35, window.innerWidth / window.innerHeight, 0.1, 200);
const pitch = (pitchDeg * Math.PI) / 180;
const yaw = (yawDeg * Math.PI) / 180;
camera.position.set(dist * Math.cos(pitch) * Math.sin(yaw), dist * Math.sin(pitch), -dist * Math.cos(pitch) * Math.cos(yaw));
camera.lookAt(0, 0, 0);

window.addEventListener('resize', () => {
  renderer.setSize(window.innerWidth, window.innerHeight);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
});

const t0 = performance.now();
const galleryModels: Array<{ model: UnitModel; moves: boolean }> = [];
let galleryScene: THREE.Scene | null = null;
let galleryCam: THREE.PerspectiveCamera | null = null;

function buildGallery(): void {
  setActiveTheme(galleryTheme ?? THEMES.valley);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const gs = new THREE.Scene();
  gs.background = new THREE.Color(0xc9d3dd);
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(40, 20),
    new THREE.MeshStandardMaterial({ color: 0xd2d4d8, roughness: 1 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  gs.add(ground);
  const th = galleryTheme;
  if (th) {
    gs.add(new THREE.HemisphereLight(th.hemi.sky, th.hemi.ground, th.hemi.intensity));
    const sun = new THREE.DirectionalLight(th.sun.color, th.sun.intensity);
    const el = (th.sun.elevation * Math.PI) / 180;
    const az = (th.sun.azimuth * Math.PI) / 180;
    sun.position.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).multiplyScalar(12);
    sun.castShadow = true;
    gs.add(sun);
    sun.target.position.set(0, 0, 0);
    gs.add(sun.target);
    configureSun(sun);
  } else {
    gs.add(new THREE.HemisphereLight(0xdfefff, 0x6a6a50, 1.6));
    const sun = new THREE.DirectionalLight(0xfff3e0, 2.4);
    sun.position.set(3, 6, 4).multiplyScalar(2);
    sun.castShadow = true;
    gs.add(sun);
    configureSun(sun);
  }
  const rows: Array<{ side: Side; wrecked: boolean; z: number }> = [
    { side: 'A', wrecked: false, z: -1.9 },
    { side: 'B', wrecked: false, z: 0 },
    { side: 'A', wrecked: true, z: 1.9 },
  ];
  const spacing = 1.55;
  for (const row of rows) {
    UNIT_KINDS.forEach((kind, i) => {
      const opts = galleryTheme ? { teamHex: galleryTheme.teamPaint[row.side], emissive: galleryTheme.unitEmissive } : undefined;
      const model = MODEL_BUILDERS[kind](row.side, row.wrecked, opts);
      const holder = new THREE.Group();
      holder.scale.setScalar(unitScale(kind) / model.footprint);
      holder.position.set((i - (UNIT_KINDS.length - 1) / 2) * spacing, 0, row.z);
      holder.rotation.y = modelYaw(Math.PI * 0.75); // three-quarter toward the camera
      holder.add(model.object);
      model.object.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) {
          o.castShadow = true;
          o.receiveShadow = true;
        }
      });
      gs.add(holder);
      galleryModels.push({ model, moves: kind !== 'sparky' && kind !== 'shelly' });
    });
  }
  const label = document.createElement('div');
  label.textContent = UNIT_KINDS.join('   ');
  label.style.cssText = 'position:fixed;left:0;right:0;bottom:6px;text-align:center;font:13px monospace;color:#1d2342;pointer-events:none;word-spacing:1.5em';
  document.body.appendChild(label);
  if (compare) {
    addHalfLabel('Navy #1d2342', 0);
    addHalfLabel('Dark grey #2a2c31', 50);
    label.style.display = 'none';
  }
  galleryScene = gs;
  galleryCam = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
}

function configureSun(sun: THREE.DirectionalLight): void {
  sun.shadow.mapSize.set(2048, 2048);
  const c = sun.shadow.camera;
  c.left = -12;
  c.right = 12;
  c.top = 8;
  c.bottom = -8;
  c.near = 1;
  c.far = 40;
  sun.shadow.bias = -0.0004;
}

function addHalfLabel(text: string, leftPct: number): void {
  const d = document.createElement('div');
  d.textContent = text;
  // Compare mode stacks the two renders: navy on top, dark grey below.
  d.style.cssText = `position:fixed;left:12px;top:calc(${leftPct}% + 8px);font:bold 18px monospace;color:#1d2342;pointer-events:none`;
  document.body.appendChild(d);
}

function renderGallery(t: number): void {
  if (!galleryScene || !galleryCam) return;
  const W = window.innerWidth;
  const H = window.innerHeight;
  const dt = 1 / 60;
  const recoil = Math.max(0, 1 - (t % 2) / 0.35);
  galleryModels.forEach((m, i) => {
    m.model.update(dt, t + i * 0.37, { moving: m.moves, recoil, flash: 0, shieldFrac: 1 });
  });
  // Compare: two full-width renders stacked (viewport y counts from the bottom), navy on top.
  const hTop = Math.floor(H / 2);
  const views = compare
    ? [
        { y: H - hTop, h: hTop, color: OUTLINE_COLORS.navy as number | null },
        { y: 0, h: H - hTop, color: OUTLINE_COLORS.grey as number | null },
      ]
    : [{ y: 0, h: H, color: null as number | null }];
  renderer.setScissorTest(true);
  for (const v of views) {
    if (v.color !== null) setOutlineColor(v.color);
    renderer.setViewport(0, v.y, W, v.h);
    renderer.setScissor(0, v.y, W, v.h);
    galleryCam.aspect = W / v.h;
    // Fit the rows (about 12.5 x 5.5 world units, 1.4 tall) to the view.
    const tanV = Math.tan(THREE.MathUtils.degToRad(galleryCam.fov / 2));
    const d = Math.max(6.8 / (tanV * galleryCam.aspect), 2.9 / tanV);
    const pitch = THREE.MathUtils.degToRad(34);
    galleryCam.position.set(0, d * Math.sin(pitch), d * Math.cos(pitch));
    galleryCam.lookAt(0, 0.45, 0);
    galleryCam.updateProjectionMatrix();
    renderer.render(galleryScene, galleryCam);
  }
  renderer.setScissorTest(false);
}

function frame(): void {
  const t = (performance.now() - t0) / 1000;
  if (gallery) {
    renderGallery(t);
  } else if (v2) {
    stage?.update(t, camera);
    layer.update(t, yaw);
    renderer.render(scene, camera);
  } else {
    layer.update(performance.now() / 1000, yaw);
    renderer.render(scene, camera);
  }
  requestAnimationFrame(frame);
}
if (gallery) buildGallery();
frame();
