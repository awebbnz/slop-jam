// Board preview: ?seed=N&yaw=DEG. Builds a local deterministic HeightMap (not the real terrain generator).
import * as THREE from 'three';
import type { HeightMap } from '../sim/types';
import { createBoard } from '../render/board';

const params = new URLSearchParams(location.search);
const seed = Number(params.get('seed') ?? '1') | 0;
const yawDeg = Number(params.get('yaw') ?? '0');

function mulberry32(a: number): () => number {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeMap(seed: number): HeightMap {
  const width = 12, height = 16;
  const rnd = mulberry32(seed * 7919 + 13);
  const ri = (n: number): number => Math.floor(rnd() * n);
  // Cones use Chebyshev distance, so 8-neighbour heights differ by at most 1.
  const cones: Array<{ x: number; y: number; peak: number }> = [];
  const peaks = [3, 2, 1 + ri(2), 3 - ri(2)];
  for (const p of peaks) cones.push({ x: ri(width), y: ri(height), peak: p });
  const pits = [-2, -1 - ri(2), -2];
  for (const p of pits) {
    let c = { x: ri(width), y: ri(height), peak: p };
    for (let i = 0; i < 20 && cones.some((o) => o.peak > 0 && Math.max(Math.abs(o.x - c.x), Math.abs(o.y - c.y)) < 4); i++) {
      c = { x: ri(width), y: ri(height), peak: p };
    }
    cones.push(c);
  }
  const heights = new Int8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let v = 0;
      for (const c of cones) if (c.peak > 0) v = Math.max(v, c.peak - Math.max(Math.abs(x - c.x), Math.abs(y - c.y)));
      for (const c of cones) if (c.peak < 0) v = Math.min(v, c.peak + Math.max(Math.abs(x - c.x), Math.abs(y - c.y)));
      heights[y * width + x] = Math.max(-2, Math.min(3, v));
    }
  }
  return { width, height, heights };
}

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(window.devicePixelRatio);
renderer.setSize(window.innerWidth, window.innerHeight);
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x8fd3ff);
const board = createBoard(makeMap(seed));
scene.add(board.object);

const camera = new THREE.PerspectiveCamera(35, window.innerWidth / window.innerHeight, 0.1, 200);
const pitch = (50 * Math.PI) / 180;
const yaw = (yawDeg * Math.PI) / 180;
const dist = 27;
camera.position.set(dist * Math.cos(pitch) * Math.sin(yaw), dist * Math.sin(pitch), -dist * Math.cos(pitch) * Math.cos(yaw));
camera.lookAt(0, 0, 0);

window.addEventListener('resize', () => {
  renderer.setSize(window.innerWidth, window.innerHeight);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
});
renderer.render(scene, camera);
window.addEventListener('resize', () => renderer.render(scene, camera));
