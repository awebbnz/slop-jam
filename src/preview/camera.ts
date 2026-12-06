import * as THREE from 'three';
import { REPLAY_VIEWS, createCameraController } from '../render/camera';
import type { CameraMode } from '../render/camera';

const W = 18;
const H = 12;
const canvas = document.getElementById('c') as HTMLCanvasElement;
const readout = document.getElementById('readout') as HTMLElement;

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x1b2230);
const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 200);

scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 1.6));
const sun = new THREE.DirectionalLight(0xffffff, 1.2);
sun.position.set(4, 10, -3);
scene.add(sun);

// Checkerboard: tile (x, y) centre at world (x - 5.5, 0, y - 7.5).
const tileGeo = new THREE.BoxGeometry(1, 0.2, 1);
const matA = new THREE.MeshLambertMaterial({ color: 0xd9e4c8 });
const matB = new THREE.MeshLambertMaterial({ color: 0x9fb58a });
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const m = new THREE.Mesh(tileGeo, (x + y) % 2 === 0 ? matA : matB);
    m.position.set(x - (W - 1) / 2, -0.1, y - (H - 1) / 2);
    scene.add(m);
  }
}
const marker = (color: number, x: number, z: number): void => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.2, 0.5), new THREE.MeshLambertMaterial({ color }));
  m.position.set(x, 0.6, z);
  scene.add(m);
};
marker(0xff8a1f, 0, -H / 2 - 0.4); // side A back edge (negative z): orange
marker(0x14b8a6, 0, H / 2 + 0.4); // side B back edge: teal
const white = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.2, 1.4), new THREE.MeshLambertMaterial({ color: 0xffffff }));
white.position.set(W / 2 + 0.4, 0.6, 0);
scene.add(white);

const controller = createCameraController(camera, canvas);

const modes: Record<string, CameraMode> = {
  'btn-a': { kind: 'setup', side: 'A' },
  'btn-b': { kind: 'setup', side: 'B' },
  'btn-r': { kind: 'replay' },
};
for (const id of Object.keys(modes)) {
  document.getElementById(id)!.addEventListener('click', (e) => {
    controller.setMode(modes[id]!);
    (e.currentTarget as HTMLElement).blur();
  });
}
// The page markup has no swing buttons, so add them next to Reset.
const resetBtn = document.getElementById('btn-reset')!;
for (const [id, text, step] of [['btn-prev', '\u25C0', -1], ['btn-next', '\u25B6', 1]] as const) {
  const b = document.createElement('button');
  b.id = id;
  b.textContent = text;
  b.addEventListener('click', () => {
    controller.swingReplayView(step);
    b.blur();
  });
  resetBtn.after(b);
}
document.getElementById('btn-reset')!.addEventListener('click', (e) => {
  controller.resetView();
  (e.currentTarget as HTMLElement).blur();
});

function resize(): void {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

let last = performance.now();
function frame(now: number): void {
  const dt = (now - last) / 1000;
  last = now;
  controller.update(dt);
  const m = controller.getMode();
  const yawDeg = (controller.getYaw() * 180) / Math.PI;
  const dist = camera.position.length();
  const pitchDeg = (Math.asin(camera.position.y / dist) * 180) / Math.PI;
  readout.textContent =
    `mode: ${m.kind === 'setup' ? 'setup ' + m.side : 'replay: ' + REPLAY_VIEWS[controller.getReplayViewIndex()]!.label}\n` +
    `yaw: ${yawDeg.toFixed(1)} deg\npitch: ${pitchDeg.toFixed(1)} deg\ndist: ${dist.toFixed(2)}`;
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
