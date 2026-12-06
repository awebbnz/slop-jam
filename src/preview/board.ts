// Board preview: ?seed=N&yaw=DEG. Builds a local deterministic HeightMap (not the real terrain generator).
import * as THREE from 'three';
import type { HeightMap } from '../sim/types';
import { createBoard } from '../render/board';
import { generateTerrain } from '../sim/terrain';

const params = new URLSearchParams(location.search);
const seed = Number(params.get('seed') ?? '1') | 0;
const yawDeg = Number(params.get('yaw') ?? '0');

function makeMap(seed: number): HeightMap {
  return generateTerrain(seed);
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
