// Sparky, the bomber mech (visual v2). Port of docs/mockups/visual-v2.html `B.sparky` onto the model kit.
// Groups: root -> hips -> legL, legR; root -> body (core, eye housing, antennas) -> lens, rackL, rackR.
import * as THREE from 'three';
import { bakeRig, chamferBox, cyl, cylX, ico, paletteFor, rigKey, type Rig, type RigGroup } from './kit';
import type { ModelBuilder } from './types';

function describeLeg(leg: RigGroup): void {
  leg.limb(0, 0, 0.16, -0.32, 0.12, 'team');
  leg.part(chamferBox(0.14, 0.14, 0.16, 0.04), 'teamDk', 0.16, -0.32, 0);
  leg.limb(0.16, -0.32, -0.08, -0.66, 0.1, 'metal');
  leg.limb(-0.08, -0.66, 0.0, -0.8, 0.08, 'dark');
  leg.part(chamferBox(0.34, 0.07, 0.16, 0.02), 'dark', 0.06, -0.82, 0);
}

function describeSparky(rig: Rig, wrecked: boolean): void {
  const hips = rig.root.group('hips', 0, 0.86, 0);
  describeLeg(hips.group('legL', 0, 0, 0.2));
  describeLeg(hips.group('legR', 0, 0, -0.2));

  const body = rig.root.group('body', 0, 1.24, 0);
  body.part(ico(0.44, 1), 'team', 0, 0, 0, { scale: [1, 0.92, 1] });
  body.part(chamferBox(0.3, 0.12, 0.5, 0.05), 'teamDk', 0.16, 0.3, 0);
  // Eye housing (the mock-up's static `eye` group), lens as its own group so it can blink.
  body.part(cylX(0.2, 0.14, 10), 'metal', 0.37, -0.02, 0);
  body.part(cylX(0.22, 0.04, 10), 'teamDk', 0.43, -0.02, 0);
  body.group('lens', 0.44, -0.02, 0).part(ico(0.14, 1), 'eye', 0, 0, 0, { outline: false });
  // Antennas (wrecked: the short one is gone).
  body.part(cyl(0.03, 0.14, 5), 'metal', -0.2, 0.44, 0.1);
  if (!wrecked) body.part(cyl(0.03, 0.1, 5), 'metal', -0.24, 0.42, -0.08);

  for (const [name, z] of [['rackL', 0.5], ['rackR', -0.5]] as const) {
    // Wrecked: the left bomb rack hangs tilted.
    const tilt: [number, number, number] = wrecked && z > 0 ? [0.35, 0, 0] : [0, 0, 0];
    const r = body.group(name, -0.02, 0.1, z, tilt);
    r.part(chamferBox(0.36, 0.24, 0.22, 0.05), 'team');
    r.part(chamferBox(0.1, 0.1, 0.24, 0.02), 'metal', -0.14, -0.1, 0);
    for (const dz of [0.05, -0.05]) r.part(cylX(0.045, 0.04, 6), 'dark', 0.18, 0.04, dz, { outline: false });
    r.muzzle(0.24, 0.04, 0);
  }
}

export const buildSparky: ModelBuilder = (side, wrecked, opts) => {
  const baked = bakeRig(
    rigKey('sparky', side, wrecked, opts?.teamHex),
    paletteFor(side, wrecked, opts?.teamHex),
    (rig) => describeSparky(rig, wrecked),
    opts?.emissive ?? 0,
  );
  const legL = baked.groups.get('legL') as THREE.Group;
  const legR = baked.groups.get('legR') as THREE.Group;
  const body = baked.groups.get('body') as THREE.Group;
  const lens = baked.groups.get('lens') as THREE.Group;
  const racks = ['rackL', 'rackR'].map((n) => baked.groups.get(n) as THREE.Group);
  const rackX = racks.map((_, i) => baked.rest.get(i === 0 ? 'rackL' : 'rackR')?.position.x ?? 0);
  return {
    object: baked.object,
    footprint: 1.5,
    update(_dt, t, s): void {
      const mv = s.moving ? 1 : 0;
      const sw = Math.sin(t * 6) * mv;
      legL.rotation.z = sw * 0.35;
      legR.rotation.z = -sw * 0.35;
      body.position.y = 1.24 + Math.abs(Math.cos(t * 6)) * 0.04 * mv;
      body.rotation.z = Math.sin(t * 1.2) * 0.04;
      lens.scale.set(1, t % 4 < 0.12 ? 0.15 : 1, 1);
      const kick = Math.max(0, s.recoil - 0.4) * 0.12;
      racks.forEach((r, i) => {
        r.position.x = (rackX[i] ?? 0) - kick;
      });
      baked.setMuzzles(s.recoil);
      baked.setFlash(s.flash);
    },
    dispose(): void {
      baked.dispose();
    },
  };
};
