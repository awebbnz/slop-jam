import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { buildStompy } from '../src/render/models/stompy';

function meshes(root: THREE.Object3D, includeHidden = false): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && (includeHidden || o.visible)) out.push(o as THREE.Mesh);
  });
  return out;
}

const IDLE = { moving: false, recoil: 0, flash: 0, shieldFrac: 0 };
const BUSY = { moving: true, recoil: 1, flash: 1, shieldFrac: 1 };

describe('buildStompy', () => {
  for (const side of ['A', 'B'] as const) {
    for (const wrecked of [false, true]) {
      it(`builds ${side} wrecked=${wrecked}`, () => {
        const m = buildStompy(side, wrecked);
        expect(m.footprint).toBeGreaterThan(0);
        expect(meshes(m.object).length).toBeLessThanOrEqual(20);
        m.update(0.016, 1, IDLE);
        const box = new THREE.Box3().setFromObject(m.object);
        expect(Math.abs(box.min.y)).toBeLessThan(0.06);
        const size = box.getSize(new THREE.Vector3());
        expect(size.x).toBeGreaterThan(0);
        expect(size.z).toBeGreaterThan(0);
        m.dispose();
      });
    }
  }

  it('animates and toggles the muzzle flash', () => {
    const m = buildStompy('A', false);
    const hidden = (): number => meshes(m.object, true).length - meshes(m.object).length;
    m.update(0.016, 1, IDLE);
    const base = hidden();
    expect(() => m.update(0.016, 1.1, BUSY)).not.toThrow();
    expect(hidden()).toBeLessThan(base);
    m.update(0.016, 1.2, IDLE);
    expect(hidden()).toBe(base);
    m.dispose();
  });

  it('shares geometry between instances', () => {
    const a = buildStompy('A', false);
    const b = buildStompy('A', false);
    const ga = meshes(a.object).map((m) => m.geometry);
    const gb = meshes(b.object).map((m) => m.geometry);
    expect(ga.length).toBeGreaterThan(0);
    ga.forEach((g, i) => expect(g).toBe(gb[i]));
    a.dispose();
    b.dispose();
  });
});
