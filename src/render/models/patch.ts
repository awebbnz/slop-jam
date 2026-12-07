// Patch, the repair mech (visual v2). Port of docs/mockups/visual-v2.html `B.patch` onto the model kit.
// Groups: root -> body (y 0.55: capsule, cross, visor) -> arm; four spider legs (root, y 0.55); the
// heal ring is a per-instance transparent torus (cannot be merged).
import * as THREE from 'three';
import { bakeRig, chamferBox, cyl, cylX, paletteFor, rigKey, type Rig } from './kit';
import type { ModelBuilder } from './types';

const RING_GEO = new THREE.TorusGeometry(0.9, 0.025, 4, 28);

function describePatch(rig: Rig, wrecked: boolean): void {
  const body = rig.root.group('body', 0, 0.55, 0);
  body.part(cyl(0.4, 0.12, 6), 'metal', 0, 0, 0);
  body.part(cyl(0.34, 0.6, 8), 'team', 0, 0.36, 0);
  body.part(cyl(0.36, 0.08, 8), 'teamDk', 0, 0.14, 0);
  body.part(cyl(0.29, 0.1, 8, 0.2), 'light', 0, 0.71, 0);
  body.part(cyl(0.08, 0.06, 6), 'heal', 0, 0.78, 0, { outline: false });
  for (const z of [0.33, -0.33]) {
    body.part(chamferBox(0.09, 0.26, 0.05, 0.01), 'light', 0, 0.42, z);
    body.part(chamferBox(0.26, 0.09, 0.05, 0.01), 'light', 0, 0.42, z);
  }
  body.part(chamferBox(0.05, 0.07, 0.3, 0.02), 'visor', 0.33, 0.52, 0, { outline: false });

  // Wrench arm (wrecked: it droops sideways).
  const arm = body.group('arm', 0.32, 0.26, 0, wrecked ? [0, 0, -0.55] : [0, 0, 0]);
  arm.part(chamferBox(0.12, 0.14, 0.14, 0.03), 'dark');
  arm.part(cylX(0.04, 0.26, 6), 'metal', 0.16, 0, 0);
  arm.part(chamferBox(0.06, 0.12, 0.05, 0.01), 'metal', 0.3, 0.03, 0);

  for (let i = 0; i < 4; i++) {
    const lg = rig.root.group(`leg${i}`, 0, 0.55, 0, [0, Math.PI / 4 + (i * Math.PI) / 2, 0]);
    lg.limb(0.25, 0, 0.62, 0.22, 0.1, 'team');
    lg.limb(0.62, 0.22, 0.78, -0.52, 0.09, 'teamDk');
    lg.part(cyl(0.02, 0.1, 5, 0.06), 'metal', 0.79, -0.5, 0, { outline: false });
  }
}

export const buildPatch: ModelBuilder = (side, wrecked, opts) => {
  const baked = bakeRig(
    rigKey('patch', side, wrecked, opts?.teamHex),
    paletteFor(side, wrecked, opts?.teamHex),
    (rig) => describePatch(rig, wrecked),
    opts?.emissive ?? 0,
  );
  const body = baked.groups.get('body') as THREE.Group;
  const arm = baked.groups.get('arm') as THREE.Group;
  const armX = baked.rest.get('arm')?.position.x ?? 0;
  const legs = [0, 1, 2, 3].map((i) => baked.groups.get(`leg${i}`) as THREE.Group);

  const ringMat = new THREE.MeshBasicMaterial({ color: 0x7dff9b, transparent: true, opacity: 0.6, toneMapped: false });
  const ring = new THREE.Mesh(RING_GEO, ringMat);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.04;
  ring.castShadow = false;
  ring.receiveShadow = false;
  baked.object.add(ring);

  return {
    object: baked.object,
    footprint: 1.3,
    update(_dt, t, s): void {
      const mv = s.moving ? 1 : 0;
      body.position.y = 0.55 + Math.sin(t * 4) * 0.025;
      legs.forEach((l, i) => {
        l.position.y = 0.55 + Math.max(0, Math.sin(t * 6 + i * 1.6)) * 0.05 * mv;
      });
      const ph = (t * 0.6) % 1;
      const k = 0.75 + ph * 0.45;
      ring.scale.set(k, k, 1);
      ringMat.opacity = 0.7 * (1 - ph);
      arm.rotation.x = Math.sin(t * 5) * 0.5;
      arm.position.x = armX - Math.max(0, s.recoil - 0.4) * 0.12;
      baked.setFlash(s.flash);
    },
    dispose(): void {
      ring.removeFromParent();
      ringMat.dispose();
      baked.dispose();
    },
  };
};
