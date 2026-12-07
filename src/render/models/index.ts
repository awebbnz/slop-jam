// Registry of the eight visual v2 unit models.
import type { UnitKind } from '../../sim/types';
import type { ModelBuilder } from './types';
import { buildZippy } from './zippy';
import { buildPip } from './pip';
import { buildPatch } from './patch';
import { buildShelly } from './shelly';
import { buildBruno } from './bruno';
import { buildSparky } from './sparky';
import { buildBoomer } from './boomer';
import { buildStompy } from './stompy';

export const MODEL_BUILDERS: Readonly<Record<UnitKind, ModelBuilder>> = {
  zippy: buildZippy,
  pip: buildPip,
  patch: buildPatch,
  shelly: buildShelly,
  bruno: buildBruno,
  sparky: buildSparky,
  boomer: buildBoomer,
  stompy: buildStompy,
};
