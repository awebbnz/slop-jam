// Board preview: ?seed=N&yaw=DEG&pitch=DEG&dist=N. Classic board by default; ?style=v2 adds the
// visual v2 board and environment (theme from the seed, or ?theme=valley|golden), animated.
import * as THREE from 'three';
import { generateTerrain } from '../sim/terrain';
import { createStage, setupRenderer } from '../render/stage';
import { isV2 } from '../render/style';

const params = new URLSearchParams(location.search);
const seed = Number(params.get('seed') ?? '1') | 0;
const yawDeg = Number(params.get('yaw') ?? '0');
const pitchDeg = Number(params.get('pitch') ?? '50');
const dist = Number(params.get('dist') ?? '27');

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(window.devicePixelRatio);
renderer.setSize(window.innerWidth, window.innerHeight);
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x8fd3ff);
setupRenderer(renderer, scene);
const stage = createStage(scene, generateTerrain(seed), seed);

const camera = new THREE.PerspectiveCamera(35, window.innerWidth / window.innerHeight, 0.1, 200);
const pitch = (pitchDeg * Math.PI) / 180;
const yaw = (yawDeg * Math.PI) / 180;
camera.position.set(dist * Math.cos(pitch) * Math.sin(yaw), dist * Math.sin(pitch), -dist * Math.cos(pitch) * Math.cos(yaw));
camera.lookAt(0, 0, 0);

function draw(): void {
  stage.update(performance.now() / 1000, camera);
  renderer.render(scene, camera);
}
window.addEventListener('resize', () => {
  renderer.setSize(window.innerWidth, window.innerHeight);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  draw();
});
draw();
if (isV2()) {
  const loop = (): void => {
    draw();
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}
(window as unknown as { __renderer?: THREE.WebGLRenderer }).__renderer = renderer;
