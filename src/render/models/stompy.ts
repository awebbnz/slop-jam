// Stompy, the walker mech (visual v2). Port of docs/mockups/visual-v2.html `B.stompy` onto the model kit.
// Groups: hips -> legL, legR; torso -> arm -> barrels, rocket box. Forward is +x.
import * as THREE from 'three';
import { bakeRig, chamferBox, cyl, cylX, paletteFor, rigKey, type Rig } from './kit';
import type { ModelBuilder } from './types';

function describeStompy(rig: Rig, wrecked: boolean): void {
  const hips = rig.root.group('hips', 0, 1.22, 0);
  hips.part(chamferBox(0.46, 0.28, 0.66, 0.06), 'metal');
  for (const [name, z] of [
    ['legL', 0.34],
    ['legR', -0.34],
  ] as const) {
    const lg = hips.group(name, 0, 0, z);
    lg.limb(0, 0, 0.22, -0.5, 0.24, 'team');
    lg.part(chamferBox(0.24, 0.26, 0.3, 0.06), 'teamDk', 0.25, -0.5, 0);
    lg.limb(0.22, -0.5, 0.0, -1.0, 0.2, 'metal');
    lg.part(chamferBox(0.62, 0.16, 0.36, 0.05), 'dark', 0.08, -1.12, 0);
    lg.part(chamferBox(0.04, 0.04, 0.2, 0.01), 'glow', 0.39, -1.1, 0, { outline: false });
  }

  const torso = rig.root.group('torso', 0, 1.74, 0);
  torso.part(chamferBox(0.96, 0.72, 0.84, 0.14), 'team');
  torso.part(chamferBox(0.6, 0.2, 0.7, 0.08), 'teamDk', -0.1, 0.42, 0);
  torso.part(chamferBox(0.04, 0.12, 0.52, 0.02), 'visor', 0.49, 0.12, 0, { outline: false });
  torso.part(chamferBox(0.3, 0.3, 0.6, 0.06), 'dark', -0.55, 0, 0);
  // Antenna (wrecked: snapped off).
  if (!wrecked) torso.part(cyl(0.014, 0.7, 4), 'dark', -0.3, 0.7, -0.28, { outline: false });

  // Gatling arm (wrecked: sagging).
  const arm = torso.group('arm', 0.08, -0.1, -0.66, wrecked ? [0, 0, -0.18] : [0, 0, 0]);
  arm.part(chamferBox(0.32, 0.32, 0.3, 0.06), 'metal', -0.1, 0.12, 0);
  arm.part(cylX(0.21, 0.56, 8), 'team', 0.22, -0.08, 0);
  const brl = arm.group('brl', 0.5, -0.08, 0);
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    brl.part(cylX(0.045, 0.6, 6), 'metal', 0.26, Math.cos(a) * 0.11, Math.sin(a) * 0.11, { outline: false });
  }
  brl.part(cylX(0.17, 0.05, 8), 'dark', 0.5, 0, 0, { outline: false });
  brl.muzzle(0.82, 0, 0);

  // Shoulder rocket box.
  const box = torso.group('box', -0.06, 0.38, 0.62);
  box.part(chamferBox(0.62, 0.46, 0.44, 0.06), 'team');
  box.part(chamferBox(0.04, 0.38, 0.36, 0.02), 'teamDk', 0.31, 0, 0);
  for (const [dy, dz] of [
    [0.09, 0.09],
    [0.09, -0.09],
    [-0.09, 0.09],
    [-0.09, -0.09],
  ] as const) {
    box.part(cylX(0.065, 0.04, 8), 'dark', 0.34, dy, dz, { outline: false });
  }
  box.muzzle(0.44, 0, 0);
}

export const buildStompy: ModelBuilder = (side, wrecked, opts) => {
  const baked = bakeRig(
    rigKey('stompy', side, wrecked, opts?.teamHex),
    paletteFor(side, wrecked, opts?.teamHex),
    (rig) => describeStompy(rig, wrecked),
    opts?.emissive ?? 0,
  );
  const legL = baked.groups.get('legL') as THREE.Group;
  const legR = baked.groups.get('legR') as THREE.Group;
  const torso = baked.groups.get('torso') as THREE.Group;
  const arm = baked.groups.get('arm') as THREE.Group;
  const brl = baked.groups.get('brl') as THREE.Group;
  const box = baked.groups.get('box') as THREE.Group;
  const torsoY = baked.rest.get('torso')?.position.y ?? 1.74;
  const armX = baked.rest.get('arm')?.position.x ?? 0;
  const boxX = baked.rest.get('box')?.position.x ?? 0;
  return {
    object: baked.object,
    footprint: 2.3,
    update(dt, t, s): void {
      const mv = s.moving ? 1 : 0;
      const w = Math.sin(t * 3) * mv;
      legL.rotation.z = w * 0.25;
      legR.rotation.z = -w * 0.25;
      torso.position.y = torsoY + Math.abs(Math.cos(t * 3)) * 0.05 * mv;
      torso.rotation.y = Math.sin(t * 0.8) * 0.15;
      brl.rotation.x += dt * (2 + s.recoil * 30);
      const kick = Math.max(0, s.recoil - 0.4) * 0.12;
      arm.position.x = armX - kick;
      box.position.x = boxX - kick;
      baked.setMuzzles(s.recoil);
      baked.setFlash(s.flash);
    },
    dispose(): void {
      baked.dispose();
    },
  };
};
