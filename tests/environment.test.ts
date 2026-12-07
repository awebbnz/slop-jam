import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { createEnvironment } from '../src/render/environment';
import { TILE_SIZE } from '../src/render/layout';
import { THEMES, THEME_IDS } from '../src/data/themes';
import { generateTerrain } from '../src/sim/terrain';

const map = generateTerrain(1);

function instanced(env: ReturnType<typeof createEnvironment>): THREE.InstancedMesh[] {
  return env.object.children.filter((c): c is THREE.InstancedMesh => (c as THREE.InstancedMesh).isInstancedMesh);
}

describe('createEnvironment', () => {
  for (const id of THEME_IDS) {
    const theme = THEMES[id];
    describe(id, () => {
      it('builds and matches theme fog and lights', () => {
        const env = createEnvironment(map, theme);
        expect(env.object.name).toBe('environment');
        expect(env.fog.color.getHex()).toBe(theme.fog.color);
        expect(env.fog.near).toBe(theme.fog.near);
        expect(env.fog.far).toBe(theme.fog.far);
        expect(env.sun.color.getHex()).toBe(theme.sun.color);
        expect(env.sun.intensity).toBe(theme.sun.intensity);
        const hemi = env.object.children.find((c) => (c as THREE.HemisphereLight).isHemisphereLight) as THREE.HemisphereLight;
        expect(hemi.color.getHex()).toBe(theme.hemi.sky);
        expect(hemi.groundColor.getHex()).toBe(theme.hemi.ground);
        env.dispose();
      });

      it('shadow camera covers the board corners', () => {
        const env = createEnvironment(map, theme);
        const cam = env.sun.shadow.camera;
        cam.updateMatrixWorld(true);
        cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
        const hx = (map.width * TILE_SIZE) / 2;
        const hz = (map.height * TILE_SIZE) / 2;
        for (const sx of [-1, 1])
          for (const sz of [-1, 1])
            for (const y of [0, 1]) {
              const p = new THREE.Vector3(sx * hx, y, sz * hz).applyMatrix4(cam.matrixWorldInverse).applyMatrix4(cam.projectionMatrix);
              expect(Math.abs(p.x)).toBeLessThanOrEqual(1);
              expect(Math.abs(p.y)).toBeLessThanOrEqual(1);
              expect(p.z).toBeGreaterThanOrEqual(-1);
              expect(p.z).toBeLessThanOrEqual(1);
            }
        env.dispose();
      });

      it('keeps scenery outside the board rectangle plus margin', () => {
        const env = createEnvironment(map, theme);
        const hx = (map.width * TILE_SIZE) / 2 + 1.5;
        const hz = (map.height * TILE_SIZE) / 2 + 1.5;
        const m = new THREE.Matrix4();
        const p = new THREE.Vector3();
        let total = 0;
        for (const im of instanced(env)) {
          for (let i = 0; i < im.count; i++) {
            im.getMatrixAt(i, m);
            p.setFromMatrixPosition(m);
            expect(Math.abs(p.x) > hx || Math.abs(p.z) > hz).toBe(true);
            total++;
          }
        }
        expect(total).toBeGreaterThan(50);
        env.dispose();
      });

      it('places scenery deterministically', () => {
        const a = createEnvironment(map, theme);
        const b = createEnvironment(generateTerrain(1), theme);
        const ia = instanced(a);
        const ib = instanced(b);
        expect(ia.length).toBe(ib.length);
        ia.forEach((im, k) => {
          expect(im.count).toBe(ib[k]!.count);
          expect(Array.from(im.instanceMatrix.array.slice(0, im.count * 16))).toEqual(
            Array.from(ib[k]!.instanceMatrix.array.slice(0, im.count * 16)),
          );
        });
        a.dispose();
        b.dispose();
      });

      it('uses few draw calls, toggles shadows and disposes', () => {
        const env = createEnvironment(map, theme);
        let draws = 0;
        env.object.traverse((o) => {
          if ((o as THREE.Mesh).isMesh) draws++;
        });
        expect(draws).toBeLessThanOrEqual(12);
        env.setShadows(false);
        expect(env.sun.castShadow).toBe(false);
        env.setShadows(true);
        expect(env.sun.castShadow).toBe(true);
        const cam = new THREE.PerspectiveCamera();
        cam.position.set(3, 4, 5);
        env.update(10, cam);
        const sky = env.object.getObjectByName('sky')!;
        expect(sky.position.toArray()).toEqual([3, 4, 5]);
        expect(() => env.dispose()).not.toThrow();
      });
    });
  }
});
