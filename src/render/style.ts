// Render style context for visual v2 (render only; see docs/10-visual-v2-handover.md).
// The style flag (?style=v2) and the debug overrides are read once from the page URL. The active
// theme is set by whoever builds the board (app.ts, debug-main.ts, preview pages) so that modules
// created elsewhere (the replay player's unit layer) pick it up without new parameters.
// None of this is match state: it never reaches the sim, the save, the state hash or `sync`.
import type { ThemeDef, ThemeId } from '../data/themes';
import { THEMES } from '../data/themes';

export type RenderStyle = 'classic' | 'v2';
export type OutlineChoice = 'navy' | 'grey';
export type Quality = 'high' | 'low';

function param(name: string): string | null {
  if (typeof location === 'undefined') return null;
  try {
    return new URLSearchParams(location.search).get(name);
  } catch {
    return null;
  }
}

let styleOverride: RenderStyle | null = null;
let styleCache: RenderStyle | null = null;

/** 'v2' with ?style=v2, otherwise 'classic' (also in Node). Read once. */
export function renderStyle(): RenderStyle {
  if (styleOverride) return styleOverride;
  if (styleCache === null) styleCache = param('style') === 'v2' ? 'v2' : 'classic';
  return styleCache;
}

export function isV2(): boolean {
  return renderStyle() === 'v2';
}

/** Tests and preview pages: force a style (null = back to the URL). */
export function setRenderStyleForTests(style: RenderStyle | null): void {
  styleOverride = style;
}

/** ?outline=navy|grey: preview override of the unit outline colour (D10). */
export function outlineParam(): OutlineChoice | null {
  const v = param('outline');
  return v === 'navy' || v === 'grey' ? v : null;
}

/** ?theme=valley|golden: preview and debug override of the seed's theme. */
export function themeParam(): ThemeId | null {
  const v = param('theme');
  return v === 'valley' || v === 'golden' ? v : null;
}

/** ?quality=high|low: override of the automatic quality tier. */
export function qualityParam(): Quality | null {
  const v = param('quality');
  return v === 'high' || v === 'low' ? v : null;
}

let theme: ThemeDef = THEMES.valley;
let shadows = true;
let quality: Quality = 'high';
let outlines = true;

/**
 * Visual v2 quality tier, chosen once by stage.ts (setupRenderer) before anything is built:
 * ?quality= override, else 'low' on a software WebGL renderer (SwiftShader, llvmpipe), else 'high'.
 * high: lit materials, real shadows, sky dome, ground plane, hills, clouds.
 * low:  static scenery (board, scenery) drawn unlit with lighting baked into vertex colours
 *       (src/render/bake.ts), no shadow map (units keep blob shadows), plain background colour
 *       instead of sky, ground plane, hills and clouds. Units stay lit.
 */
export function setQuality(q: Quality): void {
  quality = q;
}
export function getQuality(): Quality {
  return quality;
}

/** Unit model outlines on or off (kit.ts reads this when it instantiates a model). */
export function setOutlinesEnabled(on: boolean): void {
  outlines = on;
}
export function outlinesEnabled(): boolean {
  return outlines;
}

/** Pure: the tier for a WebGL renderer string (UNMASKED_RENDERER_WEBGL) and an optional override. */
export function chooseQuality(rendererName: string, override: Quality | null): Quality {
  if (override) return override;
  return /swiftshader|llvmpipe|softpipe|software/i.test(rendererName) ? 'low' : 'high';
}

/** The theme of the board currently shown (set when a board is built). */
export function setActiveTheme(t: ThemeDef): void {
  theme = t;
}
export function activeTheme(): ThemeDef {
  return theme;
}

/** Whether the renderer draws real shadows (false in the low quality tier): units then keep their blob shadow. */
export function setShadowsEnabled(on: boolean): void {
  shadows = on;
}
export function shadowsEnabled(): boolean {
  return shadows;
}
