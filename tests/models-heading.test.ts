import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { modelYaw } from '../src/render/models/types';
import { facingToYaw } from '../src/render/layout';

// layout.ts: heading h faces (-sin h, 0, cos h). A model authored facing +x, rotated by modelYaw(h),
// must point the same way.
describe('modelYaw', () => {
  it('turns model +x onto the heading direction', () => {
    for (let i = -8; i <= 8; i++) {
      const h = (i * Math.PI) / 4 + 0.3;
      const fwd = new THREE.Vector3(1, 0, 0).applyEuler(new THREE.Euler(0, modelYaw(h), 0));
      expect(fwd.x).toBeCloseTo(-Math.sin(h), 9);
      expect(fwd.z).toBeCloseTo(Math.cos(h), 9);
      expect(fwd.y).toBeCloseTo(0, 9);
    }
  });
  it('matches the four facings (0 = +z, 1 = +x, 2 = -z, 3 = -x)', () => {
    const want: Array<[number, number]> = [[0, 1], [1, 0], [0, -1], [-1, 0]];
    for (const f of [0, 1, 2, 3] as const) {
      const fwd = new THREE.Vector3(1, 0, 0).applyEuler(new THREE.Euler(0, modelYaw(facingToYaw(f)), 0));
      expect(fwd.x).toBeCloseTo(want[f]![0], 9);
      expect(fwd.z).toBeCloseTo(want[f]![1], 9);
    }
  });
});
