import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { buildBoomer } from '../src/render/models/boomer';
import { buildSparky } from '../src/render/models/sparky';
import type { ModelBuilder } from '../src/render/models/types';

function meshes(root: THREE.Object3D, includeHidden = false): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && (includeHidden || o.visible)) out.push(o as THREE.Mesh);
  });
  return out;
}
const ON = { moving: true, recoil: 1, flash: 1, shieldFrac: 1 };
const OFF = { moving: false, recoil: 0, flash: 0, shieldFrac: 0 };

const cases: [string, ModelBuilder, number][] = [
  ['sparky', buildSparky, 18],
  ['boomer', buildBoomer, 18],
];

for (const [name, build, budget] of cases) {
  describe(name, () => {
    for (const side of ['A', 'B'] as const) {
      for (const wrecked of [false, true]) {
        it(`builds ${side} wrecked=${wrecked}`, () => {
          const m = build(side, wrecked);
          expect(m.footprint).toBeGreaterThan(0);
          m.object.updateMatrixWorld(true);
          const box = new THREE.Box3().setFromObject(m.object);
          const size = box.getSize(new THREE.Vector3());
          expect(Math.abs(box.min.y)).toBeLessThan(0.06);
          if (name === 'boomer') expect(size.x).toBeGreaterThan(size.z);
          expect(meshes(m.object).length).toBeLessThanOrEqual(budget);
          m.dispose();
        });
      }
    }

    it('updates and toggles the muzzle flash', () => {
      const m = build('A', false);
      const flashes = meshes(m.object, true).filter((x) => x.geometry.type === 'IcosahedronGeometry' && !x.visible);
      expect(flashes.length).toBeGreaterThan(0);
      m.update(0.016, 1, ON);
      expect(flashes.every((f) => f.visible)).toBe(true);
      m.update(0.016, 1.1, OFF);
      expect(flashes.every((f) => !f.visible)).toBe(true);
      m.dispose();
    });

    it('shares geometry between instances and disposes', () => {
      const a = build('A', false);
      const b = build('A', false);
      const ga = meshes(a.object).map((x) => x.geometry);
      const gb = meshes(b.object).map((x) => x.geometry);
      expect(ga.length).toBeGreaterThan(0);
      ga.forEach((g, i) => expect(g).toBe(gb[i]));
      expect(() => {
        a.dispose();
        b.dispose();
      }).not.toThrow();
    });
  });
}

describe('boomer outriggers', () => {
  it('plant when still and fold when moving', () => {
    const m = buildBoomer('A', false);
    let o: THREE.Object3D | undefined;
    m.object.traverse((x) => {
      if (x.name === 'outFL') o = x;
    });
    for (let i = 0; i < 200; i++) m.update(0.016, i * 0.016, OFF);
    const planted = o?.rotation.z ?? 99;
    for (let i = 0; i < 200; i++) m.update(0.016, i * 0.016, { ...OFF, moving: true });
    expect(o?.rotation.z ?? 0).toBeGreaterThan(planted + 1);
    m.dispose();
  });
});
