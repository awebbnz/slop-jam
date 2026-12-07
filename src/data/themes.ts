// Visual v2 environment themes (render only; see docs/10-visual-v2-handover.md).
// Plain data. Every number is a placeholder, like all tuning in src/data/.
// Colours are 0xRRGGBB (sRGB). Angles in degrees. Distances in world units (one tile = 0.5).
import type { Side } from '../sim/types';

export type ThemeId = 'valley' | 'golden';
export const THEME_IDS: readonly ThemeId[] = ['valley', 'golden'];

export interface ThemeDef {
  readonly id: ThemeId;
  readonly name: string;
  /** Sky dome gradient: zenith, horizon, below the horizon. */
  readonly sky: { readonly top: number; readonly horizon: number; readonly below: number };
  /**
   * Linear fog. The horizon colour of the sky should sit close to this. The replay presets look
   * from about 80 world units (up to MAX_DISTANCE 95) and the camera's far plane is 200, so fog
   * starts beyond the board and is complete before the far plane.
   */
  readonly fog: { readonly color: number; readonly near: number; readonly far: number };
  /** Directional sun: colour, intensity, elevation above the horizon and azimuth (0 = from +z, 90 = from +x). */
  readonly sun: { readonly color: number; readonly intensity: number; readonly elevation: number; readonly azimuth: number };
  readonly hemi: { readonly sky: number; readonly ground: number; readonly intensity: number };
  /** Board top colours: grass on low ground, `high` toward height 5. */
  readonly grass: number;
  readonly high: number;
  /** River banks (the two rows beside the midline). */
  readonly sand: number;
  /** Cliff sides below height `rockFrom`, rock from it upward. */
  readonly dirt: number;
  readonly rock: number;
  readonly rockFrom: number;
  readonly water: number;
  readonly stone: number;
  /** Ground plane around the board. */
  readonly ground: number;
  /** Distant hill colours (cycled). */
  readonly hills: readonly number[];
  /** Tree leaf colours around the board (and later the prop palette, V4). */
  readonly leaves: readonly number[];
  readonly trunk: number;
  readonly rocks: readonly number[];
  readonly cloud: number;
  /** Lerp of board tops toward the team colour on each half (subtle, about 5-6%). */
  readonly teamTint: number;
  /**
   * Team paint on unit models under this theme's light (D11). The canonical team colours stay
   * Sunny Orange #ff8a3d and Aqua Teal #2fc4c4; a theme may shift the paint so the *lit* colour
   * still reads as that team (teal must stay within about 15 degrees of hue of #2fc4c4).
   */
  readonly teamPaint: Readonly<Record<Side, number>>;
  /** Self-light added to unit paint, as a fraction of the vertex colour (0 = none). */
  readonly unitEmissive: number;
}

export const THEMES: Readonly<Record<ThemeId, ThemeDef>> = {
  valley: {
    id: 'valley',
    name: 'Temperate Valley',
    sky: { top: 0x3f8fd8, horizon: 0xdceef7, below: 0x9fc6a0 },
    fog: { color: 0xcfe3ec, near: 105, far: 190 },
    sun: { color: 0xfff2dc, intensity: 2.8, elevation: 50, azimuth: 30 },
    hemi: { sky: 0xcfe9ff, ground: 0x50703a, intensity: 1.0 },
    grass: 0x76b552,
    high: 0x9cc45e,
    sand: 0xd9c48f,
    dirt: 0x8a6646,
    rock: 0x8f9096,
    rockFrom: 3,
    water: 0x3f9cc4,
    stone: 0x9a9ca4,
    ground: 0x5f9a45,
    hills: [0x6f9e58, 0x5a8a63, 0x8db2c9],
    leaves: [0x2f7a45, 0x3f8f3a, 0x5aa83f, 0x7cbf4a],
    trunk: 0x6b4a32,
    rocks: [0x8f9096, 0xa49a8e],
    cloud: 0xffffff,
    teamTint: 0.055,
    teamPaint: { A: 0xff8a3d, B: 0x2fc4c4 },
    unitEmissive: 0,
  },
  golden: {
    id: 'golden',
    name: 'Golden Hour',
    sky: { top: 0x40598f, horizon: 0xffbf7a, below: 0x9a6a48 },
    fog: { color: 0xf0b98c, near: 95, far: 185 },
    sun: { color: 0xffb066, intensity: 3.0, elevation: 18, azimuth: -40 },
    hemi: { sky: 0xffe2c0, ground: 0x6a5040, intensity: 1.3 },
    grass: 0x9cb35e,
    high: 0xc4bb66,
    sand: 0xe0bd85,
    dirt: 0x8c5a38,
    rock: 0x9a8678,
    rockFrom: 3,
    water: 0x5f93a6,
    stone: 0xa39888,
    ground: 0x8a9a50,
    hills: [0xa88a4a, 0x8a7046, 0x9b8fae],
    leaves: [0xd9622a, 0xe8a23a, 0xb8432a, 0x8a9a3a],
    trunk: 0x6b4a32,
    rocks: [0x9a8678, 0xa49a8e],
    cloud: 0xffe6cc,
    teamTint: 0.05,
    // D11: teal shifted toward blue and a little self-light offset the warm low sun, so the lit teal
    // stays within 15 degrees of #2fc4c4 (npm run shots:v2 hue check: top face about 173, sun-lit side about 190).
    teamPaint: { A: 0xff8a3d, B: 0x14b8e4 },
    unitEmissive: 0.12,
  },
};
