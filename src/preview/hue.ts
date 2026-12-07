// Team paint hue probe (visual v2, D11). For each theme and side: a lit team-paint box built through the
// real unit paint path, lit by the theme's environment. Reads the rendered colour of the top face and the
// sun-facing side face and reports the hue. Result: window.__hue = { valley: { A: { top, side }, B }, golden }.
// ?quality=low probes the low tier instead (baked unlit paint, no tone mapping pass; see style.ts).
import * as THREE from 'three';
import { generateTerrain } from '../sim/terrain';
import type { Side } from '../sim/types';
import { THEMES, THEME_IDS } from '../data/themes';
import { createEnvironment, sunDirection } from '../render/environment';
import { bakeRig, chamferBox, paletteFor, rigKey } from '../render/models/kit';
import { qualityParam, setActiveTheme, setQuality } from '../render/style';

interface Sample {
  hue: number;
  rgb: [number, number, number];
}
type Result = Record<string, Record<string, { top: Sample; side: Sample }>>;

const SIZE = 512;
const map = generateTerrain(1);
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(SIZE, SIZE);
const low = qualityParam() === 'low';
setQuality(low ? 'low' : 'high');
renderer.toneMapping = low ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = !low;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const grid = document.createElement('div');
grid.style.cssText = `display:grid;grid-template-columns:repeat(2,${SIZE}px);gap:8px;padding:8px`;
document.body.appendChild(grid);

function hueOf(r: number, g: number, b: number): number {
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  const d = mx - mn;
  if (d === 0) return 0;
  let h: number;
  if (mx === r) h = ((g - b) / d) % 6;
  else if (mx === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

function sample(ctx: CanvasRenderingContext2D, px: number, py: number): Sample {
  const x = Math.round(px) - 2;
  const y = Math.round(py) - 2;
  const d = ctx.getImageData(x, y, 5, 5).data;
  let r = 0;
  let g = 0;
  let b = 0;
  for (let i = 0; i < d.length; i += 4) {
    r += d[i]!;
    g += d[i + 1]!;
    b += d[i + 2]!;
  }
  const n = d.length / 4;
  const rgb: [number, number, number] = [Math.round(r / n), Math.round(g / n), Math.round(b / n)];
  return { hue: hueOf(rgb[0], rgb[1], rgb[2]), rgb };
}

const result: Result = {};
for (const id of THEME_IDS) {
  const theme = THEMES[id];
  result[id] = {};
  for (const side of ['A', 'B'] as Side[]) {
    const scene = new THREE.Scene();
    setActiveTheme(theme);
    const env = createEnvironment(map, theme);
    scene.add(env.object);
    scene.fog = env.fog;
    const hex = theme.teamPaint[side];
    const baked = bakeRig(rigKey('probe', side, false, hex), paletteFor(side, false, hex), (rig) => {
      rig.root.part(chamferBox(2, 1, 2, 0.08), 'team', 0, 0.5, 0, { outline: false });
    }, theme.unitEmissive);
    scene.add(baked.object);

    const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 200);
    const pitch = (40 * Math.PI) / 180;
    const yaw = Math.PI / 2 + Math.PI / 4;
    const dist = 6;
    camera.position.set(Math.sin(yaw) * Math.cos(pitch) * dist, 0.5 + Math.sin(pitch) * dist, Math.cos(yaw) * Math.cos(pitch) * dist);
    camera.lookAt(0, 0.5, 0);
    camera.updateMatrixWorld();
    env.update(0, camera);
    renderer.render(scene, camera);

    const cv = document.createElement('canvas');
    cv.width = SIZE;
    cv.height = SIZE;
    const ctx = cv.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(renderer.domElement, 0, 0);

    const project = (p: THREE.Vector3): [number, number] => {
      const v = p.clone().project(camera);
      return [((v.x + 1) / 2) * SIZE, ((1 - v.y) / 2) * SIZE];
    };
    // Side faces (box is 2 x 1 x 2, centre (0, 0.5, 0)): pick the camera-facing one the sun hits most.
    const sun = sunDirection(theme);
    const normals = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0, -1)];
    let best = normals[0]!;
    let bestScore = -Infinity;
    for (const n of normals) {
      const toCam = camera.position.clone().sub(n.clone().add(new THREE.Vector3(0, 0.5, 0)));
      if (toCam.dot(n) <= 0) continue; // faces away from the camera
      const score = n.dot(sun);
      if (score > bestScore) {
        bestScore = score;
        best = n;
      }
    }
    const [tx, ty] = project(new THREE.Vector3(0, 1.0, 0));
    const [sx, sy] = project(best.clone().add(new THREE.Vector3(0, 0.5, 0)));
    const top = sample(ctx, tx, ty);
    const sideS = sample(ctx, sx, sy);
    result[id]![side] = { top, side: sideS };

    // Mark the probe points and label.
    ctx.strokeStyle = '#fff';
    for (const [x, y] of [[tx, ty], [sx, sy]] as const) ctx.strokeRect(x - 3, y - 3, 6, 6);
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(0, 0, 330, 22);
    ctx.fillStyle = '#fff';
    ctx.font = '14px sans-serif';
    ctx.fillText(`${id} side ${side}  top ${top.hue.toFixed(0)}  side ${sideS.hue.toFixed(0)}`, 6, 16);
    const wrap = document.createElement('div');
    wrap.appendChild(cv);
    grid.appendChild(wrap);

    baked.dispose();
    scene.remove(env.object);
    env.dispose();
  }
}
renderer.domElement.style.display = 'none';
(window as unknown as { __hue?: Result }).__hue = result;
