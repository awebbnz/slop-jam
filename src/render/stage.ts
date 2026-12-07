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
import { chooseQuality, getQuality, isV2, qualityParam, setActiveTheme, setOutlinesEnabled, setQuality, setShadowsEnabled } from './style';
import { resolveTheme } from './theme';
import { acesFilmic } from './bake';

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
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  setQuality(chooseQuality(rendererName(renderer), qualityParam()));
  // Low tier: no outlines (docs/10's fallback), and every surface is pre-lit and pre-tone-mapped (bake.ts).
  setOutlinesEnabled(getQuality() === 'high');
  renderer.toneMapping = getQuality() === 'high' ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping;
  const shadows = getQuality() === 'high';
  renderer.shadowMap.enabled = shadows;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  setShadowsEnabled(shadows);
  scene.background = null;
}

/** The GPU name (UNMASKED_RENDERER_WEBGL), or '' where the browser hides it. */
function rendererName(renderer: THREE.WebGLRenderer): string {
  const gl = renderer.getContext();
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const name = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  return typeof name === 'string' ? name : '';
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
  env.setShadows(getQuality() === 'high');
  scene.add(env.object, board.object);
  scene.fog = getQuality() === 'high' ? env.fog : null; // low tier: everything sits inside fog.near anyway
  // Low tier: no sky dome; a plain fog-coloured background, tone mapped like the baked surfaces.
  const fogColor = new THREE.Color(theme.fog.color);
  const background = getQuality() === 'low' ? new THREE.Color(...acesFilmic(fogColor.r, fogColor.g, fogColor.b)) : null;
  scene.background = background;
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
      if (scene.background === background) scene.background = null;
      board.dispose();
      env.dispose();
    },
  };
}
