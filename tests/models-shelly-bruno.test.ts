import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { buildBruno } from '../src/render/models/bruno';
import { buildShelly } from '../src/render/models/shelly';
import type { ModelBuilder, ModelState } from '../src/render/models/types';

const ALL: ModelState = { moving: true, recoil: 1, flash: 1, shieldFrac: 1 };
const NONE: ModelState = { moving: false, recoil: 0, flash: 0, shieldFrac: 0 };

function visibleDrawables(root: THREE.Object3D): THREE.Object3D[] {
  const out: THREE.Object3D[] = [];
  root.traverse((o) => {
    const d = o as THREE.Mesh;
    if ((d.isMesh || (o as THREE.LineSegments).isLineSegments) && o.visible) out.push(o);
  });
  return out;
}
function flashes(root: THREE.Object3D): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && (o as THREE.Mesh).geometry.type === 'IcosahedronGeometry' && ((o as THREE.Mesh).geometry as THREE.IcosahedronGeometry).parameters.radius === 0.12) out.push(o as THREE.Mesh);
  });
  return out;
}
function vertexCount(root: THREE.Object3D): number {
  let n = 0;
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) n += m.geometry.getAttribute('position').count;
  });
  return n;
}

const cases: [string, ModelBuilder, number][] = [
  ['shelly', buildShelly, 14],
  ['bruno', buildBruno, 15],
];

for (const [name, build, budget] of cases) {
  describe(name, () => {
    for (const side of ['A', 'B'] as const) {
      for (const wrecked of [false, true]) {
        it(`builds ${side} wrecked=${wrecked}`, () => {
          const m = build(side, wrecked);
          expect(m.footprint).toBeGreaterThan(0);
          m.object.updateMatrixWorld(true);
          // The body group: Shelly's dome is a shield bubble that dips below the ground by design.
          const box = new THREE.Box3().setFromObject(m.object.getObjectByName('body') as THREE.Object3D);
          expect(Math.abs(box.min.y)).toBeLessThan(0.06);
          m.update(0.016, 1, ALL);
          expect(visibleDrawables(m.object).length).toBeLessThanOrEqual(budget);
          expect(vertexCount(m.object)).toBeGreaterThan(0);
          m.dispose();
        });
      }
    }

    it('is longer along x than z (body group, excluding the dome)', () => {
      const m = build('A', false);
      m.update(0.016, 1, NONE);
      const box = new THREE.Box3().setFromObject(m.object.getObjectByName('body') as THREE.Object3D);
      const size = box.getSize(new THREE.Vector3());
      expect(size.x).toBeGreaterThan(size.z);
      m.dispose();
    });

    it('updates and toggles muzzle flash', () => {
      const m = build('A', false);
      const fl = flashes(m.object);
      expect(fl.length).toBeGreaterThan(0);
      m.update(0.016, 1, ALL);
      expect(fl.every((f) => f.visible)).toBe(true);
      m.update(0.016, 2, NONE);
      expect(fl.every((f) => !f.visible)).toBe(true);
      m.dispose();
    });

    it('shares geometry between instances', () => {
      const a = build('A', false);
      const b = build('A', false);
      const ga = visibleDrawables(a.object).map((o) => (o as THREE.Mesh).geometry);
      const gb = visibleDrawables(b.object).map((o) => (o as THREE.Mesh).geometry);
      expect(ga.length).toBeGreaterThan(0);
      ga.forEach((g, i) => expect(g).toBe(gb[i]));
      a.dispose();
      b.dispose();
    });
  });
}

describe('shelly dome', () => {
  it('shows only while the shield is up', () => {
    const m = build_();
    m.update(0.016, 1, NONE);
    const without = visibleDrawables(m.object).length;
    m.update(0.016, 1, ALL);
    expect(visibleDrawables(m.object).length).toBe(without + 2);
    m.dispose();
  });
});

function build_(): ReturnType<ModelBuilder> {
  return buildShelly('A', false);
}

describe('bruno pods', () => {
  it('kick back on recoil', () => {
    const m = buildBruno('A', false);
    m.update(0.016, 1, NONE);
    const pod = m.object.getObjectByName('podL') as THREE.Object3D;
    const x0 = pod.position.x;
    m.update(0.016, 1, ALL);
    expect(pod.position.x).toBeLessThan(x0);
    m.dispose();
  });
});
