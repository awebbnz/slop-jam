// Boomer, the mortar tank (visual v2). Port of docs/mockups/visual-v2.html `B.boomer` onto the model kit.
// Groups: root -> body (tracks, hull, 4 outriggers) -> tt (turret) -> mort (tilted) -> tube.
import * as THREE from 'three';
import { bakeRig, chamferBox, cyl, paletteFor, rigKey, type Rig } from './kit';
import type { ModelBuilder } from './types';

const OUTRIGGERS: readonly (readonly [string, number, number])[] = [
  ['outFL', 0.48, 0.36],
  ['outBL', -0.48, 0.36],
  ['outFR', 0.48, -0.36],
  ['outBR', -0.48, -0.36],
];
/** Outrigger fold angle: folded up at planted = 0, down at planted = 1 (mock-up: 1.25 - planted * 1.7). */
const foldZ = (planted: number): number => 1.25 - planted * 1.7;

function describeBoomer(rig: Rig, wrecked: boolean): void {
  const body = rig.root.group('body');
  body.tracks(1.25, 0.28, 0.3, 0.42).tracks(1.25, 0.28, 0.3, -0.42);
  body.part(chamferBox(1.15, 0.3, 0.72, 0.07), 'team', 0, 0.44, 0);
  body.part(chamferBox(0.04, 0.06, 0.3, 0.01), 'visor', 0.58, 0.46, 0, { outline: false });

  const tt = body.group('tt', -0.08, 0.64, 0);
  tt.part(cyl(0.34, 0.1, 8), 'metal');
  tt.part(chamferBox(0.4, 0.24, 0.5, 0.06), 'teamDk', -0.02, 0.14, 0);
  // Wrecked: the mortar sags (~11 degrees lower and slightly off-axis).
  const mort = tt.group('mort', 0, 0.2, 0, wrecked ? [0.1, 0, -0.9] : [0, 0, -0.72]);
  const tube = mort.group('tube');
  tube.part(cyl(0.2, 1.0, 8, 0.17), 'metal', 0, 0.45, 0);
  tube.part(cyl(0.23, 0.12, 8), 'team', 0, 0.12, 0);
  tube.part(cyl(0.2, 0.1, 8), 'team', 0, 0.9, 0);
  tube.muzzle(0, 1.02, 0);

  for (const [name, x, z] of OUTRIGGERS) {
    const o = body.group(name, x, 0.4, z, [0, Math.atan2(-z, x), foldZ(0)]);
    o.part(chamferBox(0.46, 0.08, 0.08, 0.02), 'dark', 0.23, 0, 0);
    o.part(cyl(0.09, 0.04, 6), 'metal', 0.46, -0.04, 0);
  }
}

export const buildBoomer: ModelBuilder = (side, wrecked, opts) => {
  const baked = bakeRig(
    rigKey('boomer', side, wrecked, opts?.teamHex),
    paletteFor(side, wrecked, opts?.teamHex),
    (rig) => describeBoomer(rig, wrecked),
    opts?.emissive ?? 0,
  );
  const body = baked.groups.get('body') as THREE.Group;
  const tube = baked.groups.get('tube') as THREE.Group;
  const tubeY = baked.rest.get('tube')?.position.y ?? 0;
  const outs = OUTRIGGERS.map(([n]) => baked.groups.get(n) as THREE.Group);
  let planted = 0;
  return {
    object: baked.object,
    footprint: 1.45,
    update(dt, _t, s): void {
      const mv = s.moving ? 1 : 0;
      const want = mv < 0.5 ? 1 : 0;
      planted += (want - planted) * Math.min(1, dt * 4);
      for (const o of outs) o.rotation.z = foldZ(planted);
      body.position.y = planted * 0.05;
      if (s.moving) baked.scrollTreads(dt * 2 * 0.5);
      // Kick back along the tube's own axis (local y).
      tube.position.y = tubeY - Math.max(0, s.recoil - 0.4) * 0.12;
      baked.setMuzzles(s.recoil);
      baked.setFlash(s.flash);
    },
    dispose(): void {
      baked.dispose();
    },
  };
};
