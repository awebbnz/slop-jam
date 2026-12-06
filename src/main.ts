import * as THREE from 'three';
import { generateTerrain } from './sim/terrain';
import { UNIT_KINDS } from './sim/types';
import type { Facing, HeightMap, Side, UnitKind } from './sim/types';
import { createBoard } from './render/board';
import type { BoardView } from './render/board';
import { createUnitLayer } from './render/units';
import type { UnitLayer, UnitSpec } from './render/units';
import { REPLAY_VIEWS, createCameraController } from './render/camera';
import { createDebugPanel } from './ui/debug';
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
const camera = new THREE.PerspectiveCamera(35, window.innerWidth / window.innerHeight, 0.1, 200);
const controller = createCameraController(camera, renderer.domElement);

const seedParam = Number(new URLSearchParams(location.search).get('seed') ?? '1');
let seed = Number.isFinite(seedParam) ? Math.trunc(seedParam) : 1;
let side: Side = 'A';
let cameraMode: CameraModeKind = 'setup';

let map: HeightMap;
let board: BoardView;
let layer: UnitLayer;
let units: UnitSpec[] = [];
let nextId = 1;
let note = '';
let shownViewIndex = -1;

function build(): void {
  if (board) {
    scene.remove(board.object);
    board.dispose();
  }
  if (layer) {
    scene.remove(layer.object);
    layer.dispose();
  }
  map = generateTerrain(seed);
  board = createBoard(map);
  layer = createUnitLayer(map);
  scene.add(board.object);
  scene.add(layer.object);
  units = [];
  const url = new URL(location.href);
  url.searchParams.set('seed', String(seed));
  history.replaceState(null, '', url);
}

function refresh(): void {
  shownViewIndex = controller.getReplayViewIndex();
  panel.setState({ seed, side, cameraMode, replayViewLabel: REPLAY_VIEWS[shownViewIndex]?.label });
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
  { seed, side, cameraMode, replayViewLabel: REPLAY_VIEWS[controller.getReplayViewIndex()]?.label },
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
  if (cameraMode === 'replay' && controller.getReplayViewIndex() !== shownViewIndex) refresh();
  layer.update(now / 1000, controller.getYaw());
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
