// Shelly, the shield tank (visual v2). Port of docs/mockups/visual-v2.html `B.shelly` onto the model kit.
// Groups: root (dome, per instance) -> body (tracks, hull, muzzle) -> dish (spins).
import * as THREE from 'three';
import { bakeRig, chamferBox, cyl, cylX, ico, paletteFor, rigKey, type Rig } from './kit';
import type { ModelBuilder } from './types';

// Shared dome geometry (materials are per instance: opacity pulses and the dome hides with the shield).
const DOME_GEO = new THREE.IcosahedronGeometry(1.25, 1);
const DOME_EDGES = new THREE.EdgesGeometry(DOME_GEO);

function describeShelly(rig: Rig, wrecked: boolean): void {
  const body = rig.root.group('body');
  body.tracks(1.2, 0.26, 0.32, 0.42).tracks(1.2, 0.26, 0.32, -0.42);
  body.part(chamferBox(1.1, 0.28, 0.66, 0.07), 'team', 0, 0.44, 0);
  body.part(chamferBox(0.66, 0.18, 0.52, 0.05), 'teamDk', -0.1, 0.64, 0);
  body.part(chamferBox(0.04, 0.06, 0.34, 0.01), 'visor', 0.56, 0.48, 0, { outline: false });
  // Side antenna (wrecked: snapped off).
  if (!wrecked) body.part(cylX(0.04, 0.3, 6), 'metal', 0.66, 0.5, 0.18);
  body.muzzle(0.84, 0.5, 0.18);

  const dish = body.group('dish', -0.1, 0.92, 0);
  dish.part(cyl(0.06, 0.24, 6), 'metal', 0, -0.12, 0);
  // Wrecked: the dish hangs crooked.
  dish.part(cyl(0.08, 0.1, 10, 0.34), 'light', 0, 0.04, 0, { rot: wrecked ? [0.35, 0, 0.55] : [0, 0, 0.2] });
  dish.part(ico(0.07, 0), 'visor', 0, 0.12, 0, { outline: false });
}

export const buildShelly: ModelBuilder = (side, wrecked, opts) => {
  const baked = bakeRig(
    rigKey('shelly', side, wrecked, opts?.teamHex),
    paletteFor(side, wrecked, opts?.teamHex),
    (rig) => describeShelly(rig, wrecked),
    opts?.emissive ?? 0,
  );
  const dish = baked.groups.get('dish') as THREE.Group;

  const domeMat = new THREE.MeshStandardMaterial({
    color: 0x8fe8ff,
    emissive: 0x2fb8d0,
    emissiveIntensity: 0.4,
    transparent: true,
    opacity: 0.13,
    depthWrite: false,
    flatShading: true,
  });
  const edgeMat = new THREE.LineBasicMaterial({ color: 0x9ff6ff, transparent: true, opacity: 0.55 });
  const dome = new THREE.Mesh(DOME_GEO, domeMat);
  dome.castShadow = false;
  dome.receiveShadow = false;
  const edges = new THREE.LineSegments(DOME_EDGES, edgeMat);
  dome.add(edges);
  dome.position.y = 0.25;
  dome.scale.y = 0.8;
  dome.visible = false;
  baked.object.add(dome);

  return {
    object: baked.object,
    footprint: 1.4,
    update(dt, t, s): void {
      if (s.moving) baked.scrollTreads(dt * 0.9);
      dish.rotation.y += dt * 1.2;
      dome.visible = s.shieldFrac > 0;
      const p = 1 + Math.sin(t * 2.2) * 0.02;
      dome.scale.set(p, 0.8 * p, p);
      edgeMat.opacity = 0.4 + Math.sin(t * 2.2) * 0.15;
      baked.setMuzzles(s.recoil);
      baked.setFlash(s.flash);
    },
    dispose(): void {
      domeMat.dispose();
      edgeMat.dispose();
      dome.removeFromParent();
      baked.dispose();
    },
  };
};
