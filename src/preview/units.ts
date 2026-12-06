// Units preview: ?seed=N&yaw=DEG&pitch=DEG&dist=N. Fixed camera, all 8 kinds for both sides.
import * as THREE from 'three';
import { generateTerrain } from '../sim/terrain';
import { heightAt, UNIT_KINDS } from '../sim/types';
import type { Facing, Side } from '../sim/types';
import { createBoard } from '../render/board';
import { createUnitLayer } from '../render/units';
import type { UnitSpec } from '../render/units';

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

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x8fd3ff);
const board = createBoard(map);
scene.add(board.object);

const layer = createUnitLayer(map);
scene.add(layer.object);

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

function frame(): void {
  layer.update(performance.now() / 1000, yaw);
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
frame();
