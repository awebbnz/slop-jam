// Bruno, the heavy tank (visual v2). Port of docs/mockups/visual-v2.html `B.bruno` onto the model kit.
// Groups: root -> body (tracks, hull, headlights) -> turret (y 0.84) -> two missile pods.
import * as THREE from 'three';
import { bakeRig, chamferBox, cyl, cylX, paletteFor, rigKey, type Rig } from './kit';
import type { ModelBuilder } from './types';

function describeBruno(rig: Rig, wrecked: boolean): void {
  const body = rig.root.group('body');
  body.tracks(1.4, 0.3, 0.38, 0.48).tracks(1.4, 0.3, 0.38, -0.48);
  body.part(chamferBox(1.32, 0.34, 0.8, 0.08), 'team', 0, 0.52, 0);
  body.part(chamferBox(0.35, 0.18, 0.7, 0.06), 'teamDk', 0.5, 0.44, 0);
  body.part(chamferBox(0.05, 0.07, 0.1, 0.015), 'glow', 0.68, 0.55, 0.28, { outline: false });
  // Headlights (wrecked: one is gone).
  if (!wrecked) body.part(chamferBox(0.05, 0.07, 0.1, 0.015), 'glow', 0.68, 0.55, -0.28, { outline: false });

  const tur = body.group('turret', -0.08, 0.84, 0);
  tur.part(chamferBox(0.78, 0.28, 0.62, 0.08), 'team');
  tur.part(chamferBox(0.18, 0.18, 0.3, 0.04), 'metal', 0.44, -0.02, 0);
  tur.part(cylX(0.035, 0.3, 6), 'dark', 0.64, -0.02, 0);
  tur.part(chamferBox(0.04, 0.06, 0.26, 0.01), 'visor', 0.39, 0.08, 0, { outline: false });
  // Antenna (wrecked: snapped off).
  if (!wrecked) tur.part(cyl(0.012, 0.6, 4), 'dark', -0.32, 0.4, 0.22, { outline: false });

  for (const z of [0.44, -0.44]) {
    // Wrecked: the left pod hangs tilted nose-up.
    const pod = tur.group(z > 0 ? 'podL' : 'podR', 0, 0.16, z, wrecked && z > 0 ? [0, 0, 0.3] : [0, 0, 0]);
    pod.part(chamferBox(0.2, 0.14, 0.16, 0.03), 'metal', -0.05, -0.1, -Math.sign(z) * 0.06);
    pod.part(cylX(0.21, 0.58, 8), 'team', 0.04, 0.04, 0);
    pod.part(cylX(0.215, 0.06, 8), 'teamDk', 0.3, 0.04, 0);
    for (const [dy, dz] of [[0.08, 0.08], [0.08, -0.08], [-0.02, 0.08], [-0.02, -0.08]] as const) {
      pod.part(cylX(0.055, 0.04, 8), 'dark', 0.33, 0.04 + dy - 0.03, dz, { outline: false });
    }
    pod.muzzle(0.4, 0.04, 0);
  }
}

export const buildBruno: ModelBuilder = (side, wrecked, opts) => {
  const baked = bakeRig(
    rigKey('bruno', side, wrecked, opts?.teamHex),
    paletteFor(side, wrecked, opts?.teamHex),
    (rig) => describeBruno(rig, wrecked),
    opts?.emissive ?? 0,
  );
  const tur = baked.groups.get('turret') as THREE.Group;
  const pods = ['podL', 'podR'].map((n) => ({
    g: baked.groups.get(n) as THREE.Group,
    x: baked.rest.get(n)?.position.x ?? 0,
  }));
  return {
    object: baked.object,
    footprint: 1.6,
    update(dt, t, s): void {
      if (s.moving) baked.scrollTreads(dt * 0.75);
      tur.rotation.y = Math.sin(t * 0.4) * 0.3;
      const kick = Math.max(0, s.recoil - 0.4) * 0.12;
      for (const p of pods) p.g.position.x = p.x - kick;
      baked.setMuzzles(s.recoil);
      baked.setFlash(s.flash);
    },
    dispose(): void {
      baked.dispose();
    },
  };
};
