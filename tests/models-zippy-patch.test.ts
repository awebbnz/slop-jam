import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { buildPatch } from '../src/render/models/patch';
import type { ModelBuilder, ModelState } from '../src/render/models/types';
import { buildZippy } from '../src/render/models/zippy';

const ON: ModelState = { moving: true, recoil: 1, flash: 1, shieldFrac: 1 };
const OFF: ModelState = { moving: false, recoil: 0, flash: 0, shieldFrac: 0 };

function visibleMeshes(root: THREE.Object3D): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  root.traverse((o) => {
    if (((o as THREE.Mesh).isMesh || (o as THREE.LineSegments).isLineSegments) && o.visible) out.push(o as THREE.Mesh);
  });
  return out;
}
function allMeshes(root: THREE.Object3D): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) out.push(o as THREE.Mesh);
  });
  return out;
}

const cases: { name: string; build: ModelBuilder; budget: number; longerX: boolean; muzzles: boolean }[] = [
  { name: 'zippy', build: buildZippy, budget: 14, longerX: true, muzzles: true },
  { name: 'patch', build: buildPatch, budget: 18, longerX: false, muzzles: false },
];

for (const c of cases) {
  describe(c.name, () => {
    for (const side of ['A', 'B'] as const) {
      for (const wrecked of [false, true]) {
        it(`builds ${side} wrecked=${wrecked}`, () => {
          const m = c.build(side, wrecked);
          expect(m.footprint).toBeGreaterThan(0);
          m.object.updateMatrixWorld(true);
          const box = new THREE.Box3().setFromObject(m.object);
          expect(Math.abs(box.min.y)).toBeLessThan(0.06);
          if (c.longerX) expect(box.max.x - box.min.x).toBeGreaterThan(box.max.z - box.min.z);
          expect(visibleMeshes(m.object).length).toBeLessThanOrEqual(c.budget);
          m.update(0.016, 1, ON);
          const flashOn = allMeshes(m.object).filter((x) => x.geometry.type === 'IcosahedronGeometry');
          if (c.muzzles) {
            expect(flashOn.length).toBeGreaterThan(0);
            expect(flashOn.every((x) => x.visible)).toBe(true);
          }
          m.update(0.016, 1.1, OFF);
          if (c.muzzles) expect(flashOn.every((x) => !x.visible)).toBe(true);
          m.dispose();
        });
      }
    }
    it('shares geometry between instances', () => {
      const a = c.build('A', false);
      const b = c.build('A', false);
      const ga = allMeshes(a.object).map((x) => x.geometry);
      const gb = allMeshes(b.object).map((x) => x.geometry);
      expect(ga.length).toBeGreaterThan(0);
      ga.forEach((g, i) => expect(g).toBe(gb[i]));
      a.dispose();
      b.dispose();
    });
  });
}
