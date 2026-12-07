// Visual v2 environment (render only; see docs/10-visual-v2-handover.md, V1).
// Sky dome, hemisphere and sun light (shadow camera fitted to the map), fog, ground plane,
// distant hills, clouds and scenery (trees, rocks) outside the board edge, for one theme.
// Seeded placement uses a render-only PRNG, never the sim PRNG.
import * as THREE from 'three';
import type { HeightMap } from '../sim/types';
import type { ThemeDef } from '../data/themes';

/** World y of the ground plane around the board (the board's tiles sit at y >= 0; its columns reach BOARD_FLOOR_Y). */
export const ENV_GROUND_Y = -0.3;

export interface EnvironmentView {
  /** Add to the scene: sky dome, lights (and the sun's target), ground, hills, scenery, clouds. */
  readonly object: THREE.Group;
  /** Set as scene.fog by the caller. */
  readonly fog: THREE.Fog;
  /** The shadow-casting sun. Its shadow camera covers the whole board (with margin). */
  readonly sun: THREE.DirectionalLight;
  /** Per frame: t = wall-clock seconds (clouds drift); the sky dome follows the camera position. */
  update(t: number, camera: THREE.Camera): void;
  /** Enable or disable the sun's shadow (quality tier). */
  setShadows(on: boolean): void;
  dispose(): void;
}

/** STUB (director): lights and fog only. Sub-agent E1 replaces the body. */
export function createEnvironment(map: HeightMap, theme: ThemeDef): EnvironmentView {
  void map;
  const object = new THREE.Group();
  object.name = 'environment';
  const hemi = new THREE.HemisphereLight(theme.hemi.sky, theme.hemi.ground, theme.hemi.intensity);
  const sun = new THREE.DirectionalLight(theme.sun.color, theme.sun.intensity);
  const e = THREE.MathUtils.degToRad(theme.sun.elevation);
  const a = THREE.MathUtils.degToRad(theme.sun.azimuth);
  sun.position.set(Math.cos(e) * Math.sin(a), Math.sin(e), Math.cos(e) * Math.cos(a)).multiplyScalar(40);
  object.add(hemi, sun, sun.target);
  const fog = new THREE.Fog(theme.fog.color, theme.fog.near, theme.fog.far);
  return {
    object,
    fog,
    sun,
    update(): void {},
    setShadows(on: boolean): void {
      sun.castShadow = on;
    },
    dispose(): void {},
  };
}
