// Theme choice for visual v2: a pure function of the map seed, so both players (and both devices
// in two-device mode) always see the same theme without anything being sent or stored.
import type { ThemeDef, ThemeId } from '../data/themes';
import { THEMES, THEME_IDS } from '../data/themes';
import { themeParam } from './style';

/** Even seeds (non-negative remainder) give Temperate Valley, odd seeds Golden Hour. */
export function themeForSeed(seed: number): ThemeId {
  const s = Math.trunc(seed);
  const n = THEME_IDS.length;
  const i = ((s % n) + n) % n;
  return THEME_IDS[i]!;
}

/** The theme for a map seed, honouring the ?theme= override. */
export function resolveTheme(seed: number): ThemeDef {
  return THEMES[themeParam() ?? themeForSeed(seed)];
}
