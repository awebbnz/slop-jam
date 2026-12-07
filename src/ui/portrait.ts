// Unit portraits for DOM cards (S8). The app passes src/render/sprites.ts unitPortrait in, so the
// UI modules stay free of Three.js and canvas code and can be tested without a DOM canvas.
import type { Side, UnitKind } from '../sim/types';

/** Returns an image URL (a data: URL) of the unit's portrait, or '' when none is available. */
export type PortraitFn = (kind: UnitKind, side: Side, wrecked: boolean) => string;
