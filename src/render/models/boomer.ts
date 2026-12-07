// Boomer model (visual v2). STUB (director): placeholder box until the builder is ported from
// docs/mockups/visual-v2.html (function B.boomer).
import * as THREE from 'three';
import type { ModelBuilder } from './types';

export const buildBoomer: ModelBuilder = (side) => {
  const object = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: side === 'A' ? 0xff8a3d : 0x2fc4c4, flatShading: true });
  const box = new THREE.Mesh(new THREE.BoxGeometry(1, 0.6, 0.7), mat);
  box.position.y = 0.3;
  object.add(box);
  return {
    object,
    footprint: 1,
    update(): void {},
    dispose(): void {
      mat.dispose();
      box.geometry.dispose();
    },
  };
};
