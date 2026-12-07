// Debug page (open with ?debug=1, or ?seed=N&battle=1 for a scripted battle replay).
import * as THREE from 'three';
import { generateTerrain } from './sim/terrain';
import { UNIT_KINDS } from './sim/types';
import type { Facing, HeightMap, Side, UnitKind } from './sim/types';
import { createStage, setupRenderer } from './render/stage';
import type { Stage } from './render/stage';
import { createUnitLayer } from './render/units';
import type { UnitLayer, UnitSpec } from './render/units';
import { REPLAY_VIEWS, createCameraController } from './render/camera';
import { createDebugPanel } from './ui/debug';
import { scriptedBattle } from './sim/scenario';
import { simulate } from './sim/sim';
import { createReplayPlayer } from './render/replay/player';
import type { ReplayPlayer } from './render/replay/player';
import type { CameraModeKind } from './ui/debug';

const app = document.getElementById('app');
if (!app) throw new Error('Missing #app element');

const MIN_SPACING = 2; // Chebyshev distance between unit tile centres

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
app.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color('#8fd3ff');
setupRenderer(renderer, scene); // visual v2 (?style=v2)
const camera = new THREE.PerspectiveCamera(35, window.innerWidth / window.innerHeight, 0.1, 200);
const controller = createCameraController(camera, renderer.domElement);

const params = new URLSearchParams(location.search);
const seedParam = Number(params.get('seed') ?? '1');
let seed = Number.isFinite(seedParam) ? Math.trunc(seedParam) : 1;
let side: Side = 'A';
let cameraMode: CameraModeKind = 'setup';

let map: HeightMap;
let stage: Stage | undefined;
let layer: UnitLayer;
let units: UnitSpec[] = [];
let nextId = 1;
let note = '';
let shownViewIndex = -1;
let player: ReplayPlayer | null = null;

/** Battle length for the debug battle: the real 90 s cap. */
const DEBUG_BATTLE_TICKS = 1800;

function stopBattle(): void {
  if (!player) return;
  player.dispose();
  player = null;
  layer.object.visible = true;
}

function startBattle(): void {
  stopBattle();
  const t0 = performance.now();
  const result = simulate(scriptedBattle(seed, { maxTicks: DEBUG_BATTLE_TICKS }));
  const ms = Math.round(performance.now() - t0);
  layer.object.visible = false;
  player = createReplayPlayer(scene, map, result.events, app!);
  cameraMode = 'replay';
  applyCamera();
  note = `battle: ${result.winner === 'draw' ? 'draw' : result.winner + ' wins'} (${result.endReason}) at tick ${result.ticks}, sim ${ms} ms`;
  (window as unknown as { __replay?: ReplayPlayer }).__replay = player;
}

function build(): void {
  stopBattle();
  if (stage) stage.dispose();
  if (layer) {
    scene.remove(layer.object);
    layer.dispose();
  }
  map = generateTerrain(seed);
  stage = createStage(scene, map, seed);
  layer = createUnitLayer(map);
  scene.add(layer.object);
  units = [];
  const url = new URL(location.href);
  url.searchParams.set('seed', String(seed));
  history.replaceState(null, '', url);
}

function refresh(): void {
  shownViewIndex = controller.getReplayViewIndex();
  panel.setState({ seed, side, cameraMode, replayViewLabel: REPLAY_VIEWS[shownViewIndex]?.label, battle: player !== null });
  panel.setStatus(`seed ${seed} | side ${side} | cam ${cameraMode} | units ${units.length}${note ? '\n' + note : ''}`);
}

function applyCamera(): void {
  controller.setMode(cameraMode === 'setup' ? { kind: 'setup', side } : { kind: 'replay' });
}

function isFree(x: number, y: number): boolean {
  return units.every((u) => Math.max(Math.abs(u.x - x), Math.abs(u.y - y)) >= MIN_SPACING);
}

function rowRange(s: Side): [number, number] {
  const half = Math.floor(map.height / 2);
  return s === 'A' ? [0, half - 1] : [half, map.height - 1];
}

function addUnit(kind: UnitKind, s: Side, x: number, y: number): void {
  const facing: Facing = s === 'A' ? 0 : 2;
  const spec: UnitSpec = { id: nextId++, kind, side: s, x, y, facing };
  units.push(spec);
  layer.add(spec);
}

/** Try the preferred tile first (if given), then random tiles, then a full scan. */
function spawn(kind: UnitKind, s: Side, pref?: { x: number; y: number }): boolean {
  const [y0, y1] = rowRange(s);
  if (pref && isFree(pref.x, pref.y)) {
    addUnit(kind, s, pref.x, pref.y);
    return true;
  }
  for (let i = 0; i < 60; i++) {
    const x = Math.floor(Math.random() * map.width);
    const y = y0 + Math.floor(Math.random() * (y1 - y0 + 1));
    if (isFree(x, y)) {
      addUnit(kind, s, x, y);
      return true;
    }
  }
  for (let y = y0; y <= y1; y++)
    for (let x = 0; x < map.width; x++)
      if (isFree(x, y)) {
        addUnit(kind, s, x, y);
        return true;
      }
  return false;
}

const panel = createDebugPanel(
  app,
  { seed, side, cameraMode, replayViewLabel: REPLAY_VIEWS[controller.getReplayViewIndex()]?.label, battle: false },
  {
    onSeed(s) {
      seed = s;
      note = '';
      build();
      applyCamera();
      refresh();
    },
    onSide(s) {
      side = s;
      note = '';
      if (cameraMode === 'setup') applyCamera();
      refresh();
    },
    onCameraMode(m) {
      cameraMode = m;
      note = '';
      applyCamera();
      refresh();
    },
    onReplayViewStep(step) {
      controller.swingReplayView(step);
      refresh();
    },
    onSpawn(kind) {
      note = spawn(kind, side) ? '' : `No free space on side ${side}`;
      refresh();
    },
    onSpawnSquad() {
      let failed = 0;
      for (const s of ['A', 'B'] as Side[]) {
        const [y0, y1] = rowRange(s);
        UNIT_KINDS.forEach((kind, i) => {
          const x = Math.floor(((i + 0.5) * map.width) / UNIT_KINDS.length);
          const row = 3 + (i % 2) * 3;
          const y = s === 'A' ? y0 + row : y1 - row;
          if (!spawn(kind, s, { x, y })) failed++;
        });
      }
      note = failed ? `${failed} unit(s) did not fit` : '';
      refresh();
    },
    onBattle() {
      if (player) {
        stopBattle();
        note = '';
      } else startBattle();
      refresh();
    },
    onClearUnits() {
      layer.clear();
      units = [];
      note = '';
      refresh();
    },
  },
);

build();
applyCamera();
if (params.get('battle') === '1') startBattle();
refresh();

window.addEventListener('resize', () => {
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
});

let last = performance.now();
function frame(now: number): void {
  const dt = (now - last) / 1000;
  last = now;
  controller.update(dt);
  stage?.update(now / 1000, camera);
  if (cameraMode === 'replay' && controller.getReplayViewIndex() !== shownViewIndex) refresh();
  layer.update(now / 1000, controller.getYaw());
  player?.update(dt, now / 1000, controller.getYaw());
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
// Script hooks (npm run replay:fps reads renderer.info.render.calls).
(window as unknown as { __renderer?: THREE.WebGLRenderer; __scene?: THREE.Scene }).__renderer = renderer;
(window as unknown as { __scene?: THREE.Scene }).__scene = scene;
requestAnimationFrame(frame);
