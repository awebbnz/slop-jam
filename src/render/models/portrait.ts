// Model portraits for the v2 style: an offscreen WebGL render of the unit model, cropped to a 96 x 96 PNG.
// Render only. One lazily created renderer is reused; everything is cached by kind:side:wrecked.
import * as THREE from 'three';
import type { Side, UnitKind } from '../../sim/types';
import { MODEL_BUILDERS } from './index';

const OUT = 96;
const RENDER = 192;
const PAD = 4;

interface Gfx {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
}

let gfx: Gfx | null = null;
let gfxFailed = false;
const cache = new Map<string, string>();

function getGfx(): Gfx | null {
  if (gfx) return gfx;
  if (gfxFailed) return null;
  try {
    const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(1);
    renderer.setSize(RENDER, RENDER, false);
    renderer.setClearColor(0x000000, 0);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xdfefff, 0x6a6a50, 1.6));
    const sun = new THREE.DirectionalLight(0xfff3e0, 2.4);
    sun.position.set(3, 6, 4);
    scene.add(sun);
    gfx = { renderer, scene, camera: new THREE.PerspectiveCamera(30, 1, 0.1, 100) };
    return gfx;
  } catch {
    gfxFailed = true;
    return null;
  }
}

/** PNG data URL (96 x 96, transparent) of the unit model in three-quarter front view; '' without a DOM or WebGL. */
export function modelPortrait(kind: UnitKind, side: Side, wrecked: boolean): string {
  if (typeof document === 'undefined') return '';
  const key = `${kind}:${side}:${wrecked ? 1 : 0}`;
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  let url = '';
  try {
    const g = getGfx();
    if (g) {
      const model = MODEL_BUILDERS[kind](side, wrecked);
      try {
        model.update(0, 0, { moving: false, recoil: 0, flash: 0, shieldFrac: 0 });
        g.scene.add(model.object);
        model.object.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(model.object);
        const centre = box.getCenter(new THREE.Vector3());
        const radius = box.getSize(new THREE.Vector3()).length() / 2 || 1;
        const dir = new THREE.Vector3(1, 0.7, 0.8).normalize();
        const fov = (g.camera.fov * Math.PI) / 180;
        const d = (radius / Math.sin(fov / 2)) * 1.02;
        g.camera.position.copy(centre).addScaledVector(dir, d);
        g.camera.lookAt(centre);
        g.camera.updateMatrixWorld(true);
        g.renderer.render(g.scene, g.camera);
        g.scene.remove(model.object);

        const src = g.renderer.domElement;
        const tmp = document.createElement('canvas');
        tmp.width = RENDER;
        tmp.height = RENDER;
        const tctx = tmp.getContext('2d')!;
        tctx.drawImage(src, 0, 0, RENDER, RENDER);
        const data = tctx.getImageData(0, 0, RENDER, RENDER).data;
        let x0 = RENDER, y0 = RENDER, x1 = -1, y1 = -1;
        for (let y = 0; y < RENDER; y++) {
          for (let x = 0; x < RENDER; x++) {
            if (data[(y * RENDER + x) * 4 + 3]! > 16) {
              if (x < x0) x0 = x;
              if (x > x1) x1 = x;
              if (y < y0) y0 = y;
              if (y > y1) y1 = y;
            }
          }
        }
        const b = x1 < 0 ? { x: 0, y: 0, w: RENDER, h: RENDER } : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
        const out = document.createElement('canvas');
        out.width = OUT;
        out.height = OUT;
        const ctx = out.getContext('2d')!;
        const k = (OUT - PAD * 2) / Math.max(b.w, b.h);
        const dw = b.w * k;
        const dh = b.h * k;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(tmp, b.x, b.y, b.w, b.h, (OUT - dw) / 2, (OUT - dh) / 2, dw, dh);
        url = out.toDataURL('image/png');
      } finally {
        g.scene.remove(model.object);
        model.dispose();
      }
    }
  } catch {
    url = '';
  }
  if (url !== '') cache.set(key, url);
  return url;
}
