// Zippy, the scout buggy (visual v2). Port of docs/mockups/visual-v2.html `B.zippy` onto the model kit.
// Groups: root -> body (hull, cage, turret) -> turret (y 0.72) -> gun; wheelF / wheelR hang off the root
// (one group per axle: both wheels of an axle turn about the same z axis).
import * as THREE from 'three';
import { bakeRig, chamferBox, cyl, cylX, cylZ, paletteFor, rigKey, type Rig } from './kit';
import type { ModelBuilder } from './types';

function describeZippy(rig: Rig, wrecked: boolean): void {
  const body = rig.root.group('body');
  body.part(chamferBox(0.9, 0.26, 0.6, 0.07), 'team', 0, 0.36, 0);
  body.part(chamferBox(0.3, 0.12, 0.5, 0.04), 'teamDk', 0.32, 0.5, 0);
  body.part(chamferBox(0.36, 0.2, 0.46, 0.04), 'dark', -0.08, 0.58, 0);
  // Headlights (wrecked: one is gone).
  body.part(chamferBox(0.05, 0.07, 0.09, 0.015), 'glow', 0.46, 0.42, 0.18, { outline: false });
  if (!wrecked) body.part(chamferBox(0.05, 0.07, 0.09, 0.015), 'glow', 0.46, 0.42, -0.18, { outline: false });
  // Antenna and flag (wrecked: the flag is torn off).
  body.part(cyl(0.012, 0.55, 4), 'dark', -0.36, 0.86, 0.2, { outline: false });
  if (!wrecked) body.part(chamferBox(0.16, 0.1, 0.012, 0.005), 'team', -0.28, 1.08, 0.2);

  const tur = body.group('turret', 0, 0.72, 0, wrecked ? [0.12, 0, -0.14] : [0, 0, 0]);
  tur.part(cyl(0.13, 0.1, 8), 'metal');
  const gun = tur.group('gun', 0, 0, 0);
  gun.part(cylX(0.03, 0.38, 6), 'metal', 0.22, 0.02, 0.05);
  gun.part(cylX(0.03, 0.38, 6), 'metal', 0.22, 0.02, -0.05);
  gun.muzzle(0.44, 0.02, 0.05).muzzle(0.44, 0.02, -0.05);

  for (const [name, x] of [['wheelF', 0.32], ['wheelR', -0.32]] as const) {
    const ax = rig.root.group(name, x, 0.23, 0);
    for (const z of [0.36, -0.36]) {
      ax.part(cylZ(0.23, 0.2, 10), 'dark', 0, 0, z);
      ax.part(cylZ(0.1, 0.22, 6), 'team', 0, 0, z, { outline: false });
    }
  }
}

export const buildZippy: ModelBuilder = (side, wrecked, opts) => {
  const baked = bakeRig(
    rigKey('zippy', side, wrecked, opts?.teamHex),
    paletteFor(side, wrecked, opts?.teamHex),
    (rig) => describeZippy(rig, wrecked),
    opts?.emissive ?? 0,
  );
  const body = baked.groups.get('body') as THREE.Group;
  const tur = baked.groups.get('turret') as THREE.Group;
  const gun = baked.groups.get('gun') as THREE.Group;
  const wheels = [baked.groups.get('wheelF') as THREE.Group, baked.groups.get('wheelR') as THREE.Group];
  const gunX = baked.rest.get('gun')?.position.x ?? 0;
  return {
    object: baked.object,
    footprint: 1.1,
    update(dt, t, s): void {
      const mv = s.moving ? 1 : 0;
      for (const w of wheels) w.rotation.z -= dt * 6 * mv;
      body.position.y = Math.sin(t * 18) * 0.012 * mv;
      tur.rotation.y = Math.sin(t * 0.7) * 0.4;
      gun.position.x = gunX - Math.max(0, s.recoil - 0.4) * 0.12;
      baked.setMuzzles(s.recoil);
      baked.setFlash(s.flash);
    },
    dispose(): void {
      baked.dispose();
    },
  };
};
