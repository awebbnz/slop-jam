// Upgrade definitions (docs/04-progression.md). All numbers are placeholders.
// An upgrade is an effect in the battle: stat modifiers (basis points, tiles, millitiles, ticks)
// and, for the ones that add a mechanic, hooks built by src/sim/upgrades/ from the numbers here.
// The order of this table is the canonical order of a unit's upgrades in UnitSetup.effects.
import {
  afterimage,
  armourPiercing,
  biggerGuns,
  earthquake,
  killStack,
  lowHpGuard,
  pulseHeal,
  reactiveArmour,
  shieldRecharge,
  squadSpirit,
  stickyBomb,
  weaponDamage,
} from '../sim/upgrades/reactive';
import { barrage, clusterShot, delayedFuse, everyNthShot, homing } from '../sim/upgrades/projectiles';
import { UNIT_KINDS } from '../sim/types';
import type { EffectDef, UnitKind, UpgradeDef, UpgradeTier } from '../sim/types';

/** Placeholder prices per tier. Lead doubles per rank. */
export const UPGRADE_PRICES: Readonly<Record<UpgradeTier, number>> = { common: 2, class: 3, rare: 4 };
export const LEAD_PRICES: readonly number[] = [2, 4, 8];
/** Rare upgrades are offered from this level. */
export const RARE_MIN_LEVEL = 3;

const ARMED: readonly UnitKind[] = UNIT_KINDS.filter((k) => k !== 'patch');
const ARTILLERY: readonly UnitKind[] = ['boomer', 'stompy'];
const BOMBER: readonly UnitKind[] = ['sparky'];
const MISSILE: readonly UnitKind[] = ['bruno'];
/** Machine-gun upgrades: MG primaries, and Stompy's backup gun. */
const GUNNERS: readonly UnitKind[] = ['zippy', 'pip', 'shelly', 'stompy'];

/** Guard rail: the three upgrades that beat dodging cannot share a unit. */
const ANTI_DODGE: readonly string[] = ['faster_shells', 'run_and_gun', 'homing'];

type Body = Omit<EffectDef, 'id' | 'kinds' | 'maxStacks'>;

function up(
  tier: UpgradeTier,
  id: string,
  name: string,
  text: string,
  kinds: readonly UnitKind[],
  body: Body,
  prices: readonly number[] = [UPGRADE_PRICES[tier]],
): UpgradeDef {
  const excludes = (body.excludes ?? []).filter((x) => x !== id);
  return {
    id,
    name,
    text,
    tier,
    minLevel: tier === 'rare' ? RARE_MIN_LEVEL : 1,
    prices,
    effect: { ...body, id, kinds, maxStacks: prices.length, ...(excludes.length > 0 ? { excludes } : {}) },
  };
}

export const UPGRADES: readonly UpgradeDef[] = [
  // ---- Common (all units) ----------------------------------------------------------------------
  up('common', 'hp_up', 'Reinforced Hull', '+20% HP', UNIT_KINDS, { mods: [{ stat: 'maxHp', addBp: 2000 }] }),
  up('common', 'damage_up', 'Bigger Guns', '+15% damage (machine guns +1)', ARMED, { hooks: biggerGuns({ addBp: 1500, mgFlat: 1 }) }),
  /** +0.6 tiles/s = 30 millitiles per tick. */
  up('common', 'speed_up', 'Turbo', '+0.6 move speed', UNIT_KINDS, { mods: [{ stat: 'speed', add: 30 }] }),
  up('common', 'range_up', 'Long Barrel', '+2 range', UNIT_KINDS, {
    mods: [
      { stat: 'range', add: 2 },
      { stat: 'sight', add: 2 },
    ],
  }),
  up('common', 'damage_reduction', 'Extra Armour', '10% less damage taken', UNIT_KINDS, { mods: [{ stat: 'damageTakenBp', addBp: -1000 }] }),
  up('common', 'quick_reflexes', 'Quick Reflexes', 'Reacts to landing markers twice as fast', UNIT_KINDS, {
    mods: [{ stat: 'evadeDelay', addBp: -5000 }],
  }),
  up('common', 'tough_plating', 'Tough Plating', '15% less splash damage taken', UNIT_KINDS, { mods: [{ stat: 'splashTakenBp', addBp: -1500 }] }),

  // ---- Lead (artillery, bombs, missiles): ranks I / II / III = 25% / 50% / 75% ------------------
  up(
    'class',
    'lead',
    'Lead',
    'Aims ahead of a moving target: 25% / 50% / 75% of its movement',
    [...ARTILLERY, ...BOMBER, ...MISSILE],
    { mods: [{ stat: 'leadBp', add: 2500 }], excludes: ['homing'] },
    LEAD_PRICES,
  ),

  // ---- Artillery (Boomer, Stompy) --------------------------------------------------------------
  up('class', 'faster_shells', 'Faster Shells', '-20% flight time', ARTILLERY, { mods: [{ stat: 'flightBp', addBp: -2000 }], excludes: ANTI_DODGE }),
  up('class', 'wide_blast', 'Wide Blast', '+1 splash radius', ARTILLERY, { mods: [{ stat: 'splash', add: 1000 }] }),
  up('class', 'quick_plant', 'Quick Plant', '-50% plant time', ARTILLERY, { mods: [{ stat: 'plantTicks', addBp: -5000 }] }),
  up('class', 'spotter', 'Spotter', '+2 range when above the target', ARTILLERY, { mods: [{ stat: 'highRange', add: 2 }] }),
  up('class', 'cluster_shot', 'Cluster Shot', 'Each shell splits into 3 small ones', ARTILLERY, {
    hooks: clusterShot({
      id: 'cluster_shot',
      weapon: 'artillery',
      /** A triangle 0.9 tiles from the aim point. */
      offsets: [
        { x: 0, y: -900 },
        { x: 780, y: 450 },
        { x: -780, y: 450 },
      ],
      damageBp: 4500,
      radiusBp: 7500,
    }),
    /** Guard rail: a cluster leaves Barrage nothing to follow up, so a Boomer takes one or the other. */
    excludes: ['barrage'],
  }),

  // ---- Bombs (Sparky) --------------------------------------------------------------------------
  up('class', 'big_bang', 'Big Bang', '+1 splash radius', BOMBER, { mods: [{ stat: 'splash', add: 1000 }] }),
  /** Bombs fired mid-step normally reload at double the interval (moveFireBp 20000). */
  up('class', 'run_and_gun', 'Run and Gun', 'Full fire rate while moving', BOMBER, { mods: [{ stat: 'moveFireBp', addBp: -5000 }], excludes: ANTI_DODGE }),
  up('class', 'delayed_fuse', 'Delayed Fuse', 'Bombs explode again after 1 s at half damage', BOMBER, {
    hooks: delayedFuse({ id: 'delayed_fuse', weapon: 'bomb', delayTicks: 20, damageBp: 5000 }),
  }),
  up('class', 'sticky_bomb', 'Sticky Bomb', 'Bombed units are slowed by 40% for 2 s', BOMBER, {
    hooks: stickyBomb({ weapon: 'bomb', statusId: 'slowed', durationTicks: 40 }),
  }),

  // ---- Missiles (Bruno) ------------------------------------------------------------------------
  up('class', 'extra_missile', 'Extra Missile', '+1 missile per salvo', MISSILE, { mods: [{ stat: 'salvo', add: 1 }] }),
  up('class', 'homing', 'Homing', 'Missiles bend toward a moving target', MISSILE, {
    hooks: homing({ weapon: 'missile', turnMilli: 80 }),
    excludes: [...ANTI_DODGE, 'lead'],
  }),
  up('class', 'loud_horn', 'Loud Horn', '+2 taunt range', MISSILE, { mods: [{ stat: 'tauntRange', add: 2 }] }),
  up('class', 'reactive_armour', 'Reactive Armour', 'Below 30% HP: a shock-wave hits enemies within 3 tiles (once)', MISSILE, {
    hooks: reactiveArmour({ id: 'reactive_armour', hpBp: 3000, radiusMilli: 3000, damage: 25 }),
  }),

  // ---- Machine guns ----------------------------------------------------------------------------
  up('class', 'hot_rounds', 'Hot Rounds', '+25% machine-gun damage', GUNNERS, { hooks: weaponDamage({ weapon: 'mg', addBp: 2500 }) }),
  up('class', 'armour_piercing', 'Armour Piercing', 'Machine guns ignore half the armour and always do at least 2', GUNNERS, {
    hooks: armourPiercing({ weapon: 'mg', minDamage: 2 }),
  }),
  up('class', 'squad_spirit', 'Squad Spirit', '+10% damage per Pip next to it (up to 4)', ['pip'], {
    hooks: squadSpirit({ radius: 3, perAllyBp: 1000, maxAllies: 4 }),
  }),
  up('class', 'hit_and_run', 'Hit and Run', 'Drives home below 30% HP', ['zippy'], { mods: [{ stat: 'retreatHpBp', add: 3000 }] }),
  up('class', 'thick_bubble', 'Thick Bubble', '+40 shield', ['shelly'], { mods: [{ stat: 'shield', add: 40 }] }),

  // ---- Support (Patch) -------------------------------------------------------------------------
  up('class', 'group_hug', 'Group Hug', 'Heals 2 allies at once', ['patch'], { mods: [{ stat: 'healTargets', add: 1 }] }),
  up('class', 'repair_bot', 'Repair Bot', 'Heals 50% faster', ['patch'], { mods: [{ stat: 'heal', addBp: 5000 }] }),

  // ---- Rare (level 3) --------------------------------------------------------------------------
  up('rare', 'earthquake', 'Earthquake', 'Every 10 s, stuns enemies within 6 tiles for 1 s', ['stompy'], {
    periodTicks: 200,
    hooks: earthquake({ id: 'earthquake', radiusMilli: 6000, statusId: 'stunned', durationTicks: 20 }),
  }),
  up('rare', 'afterimage', 'Afterimage', 'The first shell aimed at it each battle misses', ['zippy'], { hooks: afterimage({ id: 'afterimage' }) }),
  up('rare', 'barrage', 'Barrage', 'Every 3rd shell is followed by 2 more on the same spot at half damage', ['boomer'], {
    hooks: barrage({ id: 'barrage', weapon: 'artillery', extraShells: 2, gapTicks: 8, damageBp: 5000, every: 3 }),
    excludes: ['cluster_shot'],
  }),
  up('rare', 'killing_spree', 'Killing Spree', 'Each kill: +20% damage for the rest of the battle (up to 3 times)', ['pip'], {
    hooks: killStack({ statusId: 'spree' }),
  }),
  up('rare', 'emergency_repair', 'Emergency Repair', 'Every 10 s, heals every ally within 6 tiles for 15 HP', ['patch'], {
    periodTicks: 200,
    hooks: pulseHeal({ id: 'emergency_repair', radiusMilli: 6000, amount: 15 }),
  }),
  up('rare', 'recharge', 'Recharge', 'The bubble regains 20 shield every 5 s', ['shelly'], {
    periodTicks: 100,
    hooks: shieldRecharge({ amount: 20 }),
  }),
  up('rare', 'iron_will', 'Iron Will', 'Below 50% HP: 30% less damage taken', ['bruno'], {
    hooks: lowHpGuard({ hpBp: 5000, takenAddBp: -3000 }),
  }),
  up('rare', 'mega_bomb', 'Mega Bomb', 'Every 3rd bomb: double damage and +1 splash radius', ['sparky'], {
    hooks: everyNthShot({ weapon: 'bomb', every: 3, damageBp: 20000, radiusAdd: 1000 }),
  }),
];

/** The upgrades' effects by id, for SimRules.effects. */
export const UPGRADE_EFFECTS: Readonly<Record<string, EffectDef>> = Object.fromEntries(UPGRADES.map((u) => [u.id, u.effect]));
