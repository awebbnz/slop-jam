// Pip, the light tank (visual v2). Port of docs/mockups/visual-v2.html `B.pip` onto the model kit.
// Groups: root -> body (tracks, hull, headlights) -> turret (y 0.6) -> gun.
import * as THREE from 'three';
import { bakeRig, chamferBox, cyl, cylX, paletteFor, rigKey, type Rig } from './kit';
import type { ModelBuilder } from './types';

function describePip(rig: Rig, wrecked: boolean): void {
  const body = rig.root.group('body');
  body.tracks(1.0, 0.22, 0.28, 0.3).tracks(1.0, 0.22, 0.28, -0.3);
  body.part(chamferBox(0.86, 0.24, 0.5, 0.06), 'team', 0, 0.38, 0);
  // Headlights (wrecked: one is gone).
  body.part(chamferBox(0.05, 0.06, 0.08, 0.015), 'glow', 0.44, 0.38, 0.16, { outline: false });
  if (!wrecked) body.part(chamferBox(0.05, 0.06, 0.08, 0.015), 'glow', 0.44, 0.38, -0.16, { outline: false });

  const turret = body.group('turret', -0.04, 0.6, 0, wrecked ? [0.1, 0, -0.12] : [0, 0, 0]);
  turret.part(cyl(0.3, 0.22, 8, 0.26), 'team');
  turret.part(cyl(0.1, 0.06, 8), 'metal', -0.06, 0.13, 0);
  turret.part(chamferBox(0.03, 0.05, 0.09, 0.01), 'visor', 0.28, 0.03, 0.1, { outline: false });
  turret.part(chamferBox(0.03, 0.05, 0.09, 0.01), 'visor', 0.28, 0.03, -0.1, { outline: false });

  const gun = turret.group('gun', 0, -0.02, 0);
  gun.part(cylX(0.055, 0.46, 8), 'metal', 0.46, 0, 0);
  gun.part(cylX(0.08, 0.1, 8), 'team', 0.68, 0, 0);
  gun.muzzle(0.76, 0, 0);
}

export const buildPip: ModelBuilder = (side, wrecked, opts) => {
  const baked = bakeRig(
    rigKey('pip', side, wrecked, opts?.teamHex),
    paletteFor(side, wrecked, opts?.teamHex),
    (rig) => describePip(rig, wrecked),
    opts?.emissive ?? 0,
  );
  const body = baked.groups.get('body') as THREE.Group;
  const turret = baked.groups.get('turret') as THREE.Group;
  const gun = baked.groups.get('gun') as THREE.Group;
  const gunX = baked.rest.get('gun')?.position.x ?? 0;
  return {
    object: baked.object,
    footprint: 1.05,
    update(dt, t, s): void {
      // Wrecked units still fight and drive: they animate like the others (the tilt stays in rest x/z).
      if (s.moving) baked.scrollTreads(dt * 1.2);
      body.position.y = Math.abs(Math.sin(t * 7)) * 0.015;
      turret.rotation.y = Math.sin(t * 0.6 + 1) * 0.35;
      gun.position.x = gunX - Math.max(0, s.recoil - 0.4) * 0.12;
      baked.setMuzzles(s.recoil);
      baked.setFlash(s.flash);
    },
    dispose(): void {
      baked.dispose();
    },
  };
};
