// The static scene for one map: the board, plus (visual v2) the environment, fog and theme.
// Shared by app.ts, debug-main.ts and the preview pages so the renderer setup lives in one place.
// Classic style: exactly today's board and nothing else.
import * as THREE from 'three';
import type { HeightMap } from '../sim/types';
import type { ThemeDef } from '../data/themes';
import { createBoard } from './board';
import type { BoardView } from './board';
import { createEnvironment } from './environment';
import type { EnvironmentView } from './environment';
import { isV2, qualityParam, setActiveTheme, setShadowsEnabled } from './style';
import { resolveTheme } from './theme';

export interface Stage {
  readonly board: BoardView;
  /** Null in the classic style. */
  readonly env: EnvironmentView | null;
  readonly theme: ThemeDef | null;
  /** Per frame: t = wall-clock seconds. */
  update(t: number, camera: THREE.Camera): void;
  /** Remove from the scene and free. */
  dispose(): void;
}

/** Renderer and scene settings for the active style. Classic: nothing changes. */
export function setupRenderer(renderer: THREE.WebGLRenderer, scene: THREE.Scene): void {
  if (!isV2()) return;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const shadows = qualityParam() !== 'low';
  renderer.shadowMap.enabled = shadows;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  setShadowsEnabled(shadows);
  scene.background = null;
}

/** Build the board (and, in v2, the environment for the seed's theme) and add it to the scene. */
export function createStage(scene: THREE.Scene, map: HeightMap, seed: number): Stage {
  if (!isV2()) {
    const board = createBoard(map);
    scene.add(board.object);
    return {
      board,
      env: null,
      theme: null,
      update(): void {},
      dispose(): void {
        scene.remove(board.object);
        board.dispose();
      },
    };
  }
  const theme = resolveTheme(seed);
  setActiveTheme(theme);
  const board = createBoard(map, { style: 'v2', theme });
  const env = createEnvironment(map, theme);
  env.setShadows(qualityParam() !== 'low');
  scene.add(env.object, board.object);
  scene.fog = env.fog;
  return {
    board,
    env,
    theme,
    update(t: number, camera: THREE.Camera): void {
      board.update?.(t);
      env.update(t, camera);
    },
    dispose(): void {
      scene.remove(env.object, board.object);
      if (scene.fog === env.fog) scene.fog = null;
      board.dispose();
      env.dispose();
    },
  };
}
