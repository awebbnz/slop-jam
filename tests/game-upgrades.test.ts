// Upgrade offers and purchases (src/game/upgrades.ts) and the data table (src/data/upgrades.ts).
import { describe, expect, it } from 'vitest';
import { LEAD_PRICES, RARE_MIN_LEVEL, UPGRADES, UPGRADE_PRICES } from '../src/data/upgrades';
import { addUpgrade, buyBlock, canonicalUpgrades, nextPrice, rankOf, upgradeById, upgradePool } from '../src/game/upgrades';
import { DEFAULT_RULES } from '../src/sim/rules';
import { createBattle } from '../src/sim/sim';
import { UNIT_KINDS } from '../src/sim/types';
import type { EffectRef, HeightMap, UnitKind, UnitSetup } from '../src/sim/types';

const ref = (id: string, stacks = 1): EffectRef => ({ id, stacks });

function flatMap(): HeightMap {
  return { width: 36, height: 24, heights: new Int8Array(36 * 24) };
}

function battleWith(kind: UnitKind, effects: EffectRef[]) {
  const units: UnitSetup[] = [
    { id: 1, side: 'A', kind, x: 4, y: 2, stance: 'balanced', effects },
    { id: 2, side: 'B', kind: 'pip', x: 4, y: 20, stance: 'balanced', effects: [] },
  ];
  return createBattle({ map: flatMap(), roundSeed: 1, units }, DEFAULT_RULES);
}

const def = (id: string) => {
  const d = upgradeById(id);
  if (d === undefined) throw new Error(`no upgrade ${id}`);
  return d;
};

describe('upgradeById', () => {
  it('finds upgrades and returns undefined otherwise', () => {
    expect(upgradeById('lead')?.id).toBe('lead');
    expect(upgradeById('hp_up')).toBe(UPGRADES.find((u) => u.id === 'hp_up'));
    expect(upgradeById('nope')).toBeUndefined();
    expect(upgradeById('wrecked')).toBeUndefined();
  });
});

describe('upgradePool', () => {
  it('is in table order, filtered by kind and level', () => {
    const pool = upgradePool('boomer', 1).map((u) => u.id);
    expect(pool).toEqual(UPGRADES.filter((u) => u.effect.kinds!.includes('boomer') && u.minLevel <= 1).map((u) => u.id));
    expect(pool).toContain('lead');
    expect(pool).toContain('spotter');
    expect(pool).not.toContain('homing');
    expect(pool).not.toContain('barrage');
  });
  it('rare upgrades appear from level 3', () => {
    expect(upgradePool('boomer', 2).map((u) => u.id)).not.toContain('barrage');
    expect(upgradePool('boomer', 3).map((u) => u.id)).toContain('barrage');
    expect(upgradePool('zippy', 3).map((u) => u.id)).toContain('afterimage');
    expect(upgradePool('stompy', 3).map((u) => u.id)).toContain('earthquake');
  });
  it('every unit kind has exactly one rare upgrade at level 3', () => {
    for (const k of UNIT_KINDS) {
      expect(upgradePool(k, 3).filter((u) => u.tier === 'rare').length, k).toBe(1);
    }
  });
  it('patch gets no damage upgrades', () => {
    const ids = upgradePool('patch', 3).map((u) => u.id);
    expect(ids).not.toContain('damage_up');
    expect(ids).toContain('group_hug');
    expect(ids).toContain('repair_bot');
  });
  it('is empty at level 0', () => {
    expect(upgradePool('zippy', 0)).toEqual([]);
  });
  it('each kind has at least 7 upgrades at level 1', () => {
    for (const k of UNIT_KINDS) expect(upgradePool(k, 1).length, k).toBeGreaterThanOrEqual(7);
  });
});

describe('rankOf and nextPrice', () => {
  it('rank is the stacks owned, 0 if not owned', () => {
    expect(rankOf([], 'lead')).toBe(0);
    expect(rankOf([ref('hp_up'), ref('lead', 2)], 'lead')).toBe(2);
    expect(rankOf([ref('hp_up')], 'lead')).toBe(0);
  });
  it('Lead ranks 1 to 3 cost 2, 4, 8, then there is no next price', () => {
    const lead = def('lead');
    expect(nextPrice(lead, [])).toBe(2);
    expect(nextPrice(lead, [ref('lead', 1)])).toBe(4);
    expect(nextPrice(lead, [ref('lead', 2)])).toBe(8);
    expect(nextPrice(lead, [ref('lead', 3)])).toBeNull();
  });
  it('single-rank upgrades cost their tier price once', () => {
    expect(nextPrice(def('hp_up'), [])).toBe(2);
    expect(nextPrice(def('hp_up'), [ref('hp_up')])).toBeNull();
    expect(nextPrice(def('spotter'), [])).toBe(3);
    expect(nextPrice(def('barrage'), [])).toBe(4);
  });
});

describe('buyBlock', () => {
  it("'unknown' for an id that is not an upgrade (checked first)", () => {
    expect(buyBlock('zippy', 3, [], 'nope')).toBe('unknown');
    expect(buyBlock('zippy', 3, [], 'wrecked')).toBe('unknown');
  });
  it("'kind' when the unit kind may not carry it", () => {
    expect(buyBlock('zippy', 1, [], 'homing')).toBe('kind');
    expect(buyBlock('patch', 1, [], 'damage_up')).toBe('kind');
    // kind is checked before level
    expect(buyBlock('zippy', 1, [], 'barrage')).toBe('kind');
  });
  it("'level' for rare upgrades below level 3", () => {
    expect(buyBlock('boomer', 1, [], 'barrage')).toBe('level');
    expect(buyBlock('boomer', 2, [], 'barrage')).toBe('level');
    expect(buyBlock('boomer', RARE_MIN_LEVEL, [], 'barrage')).toBeNull();
    expect(buyBlock('stompy', 2, [], 'earthquake')).toBe('level');
    expect(buyBlock('zippy', 2, [], 'afterimage')).toBe('level');
  });
  it("'max_rank' at the highest rank (checked before excluded)", () => {
    expect(buyBlock('bruno', 1, [ref('lead', 3)], 'lead')).toBe('max_rank');
    expect(buyBlock('bruno', 1, [ref('hp_up')], 'hp_up')).toBe('max_rank');
    expect(buyBlock('bruno', 1, [ref('lead', 2)], 'lead')).toBeNull();
    expect(buyBlock('bruno', 1, [ref('lead', 3), ref('homing')], 'lead')).toBe('max_rank');
  });
  it("'excluded' in either direction", () => {
    expect(buyBlock('bruno', 1, [ref('lead')], 'homing')).toBe('excluded');
    expect(buyBlock('bruno', 1, [ref('homing')], 'lead')).toBe('excluded');
    expect(buyBlock('boomer', 1, [ref('faster_shells')], 'lead')).toBeNull();
    expect(buyBlock('sparky', 1, [ref('run_and_gun')], 'lead')).toBeNull();
  });
  it('null when nothing blocks', () => {
    expect(buyBlock('zippy', 1, [], 'hp_up')).toBeNull();
    expect(buyBlock('bruno', 1, [ref('lead')], 'lead')).toBeNull();
    expect(buyBlock('bruno', 1, [ref('hp_up'), ref('loud_horn')], 'extra_missile')).toBeNull();
  });
});

describe('canonicalUpgrades and addUpgrade', () => {
  it('sorts into table order, drops non-upgrades, returns new objects', () => {
    const owned = [ref('spotter'), ref('wrecked'), ref('lead', 2), ref('hp_up')];
    const out = canonicalUpgrades(owned);
    expect(out).toEqual([ref('hp_up'), ref('lead', 2), ref('spotter')]);
    expect(out[0]).not.toBe(owned[3]);
    expect(owned.map((o) => o.id)).toEqual(['spotter', 'wrecked', 'lead', 'hp_up']);
  });
  it('addUpgrade adds rank 1, raises rank, keeps canonical order, does not mutate', () => {
    const owned = [ref('spotter')];
    const a = addUpgrade(owned, 'hp_up');
    expect(a).toEqual([ref('hp_up'), ref('spotter')]);
    expect(owned).toEqual([ref('spotter')]);
    const b = addUpgrade(addUpgrade(a, 'lead'), 'lead');
    expect(b).toEqual([ref('hp_up'), ref('lead', 2), ref('spotter')]);
    expect(addUpgrade([], 'lead')).toEqual([ref('lead', 1)]);
    expect(a[1]).not.toBe(owned[0]);
  });
});

describe('guard rails', () => {
  const ex = (id: string) => def(id).effect.excludes ?? [];
  it('homing, faster_shells and run_and_gun exclude each other', () => {
    for (const a of ['homing', 'faster_shells', 'run_and_gun']) {
      for (const b of ['homing', 'faster_shells', 'run_and_gun']) {
        if (a !== b) expect(ex(a), `${a} excludes ${b}`).toContain(b);
      }
    }
  });
  it('cluster_shot and barrage exclude each other', () => {
    expect(ex('cluster_shot')).toContain('barrage');
    expect(ex('barrage')).toContain('cluster_shot');
    expect(buyBlock('boomer', 3, [ref('cluster_shot')], 'barrage')).toBe('excluded');
    expect(buyBlock('boomer', 3, [ref('barrage')], 'cluster_shot')).toBe('excluded');
  });
  it('lead and homing exclude each other', () => {
    expect(ex('lead')).toContain('homing');
    expect(ex('homing')).toContain('lead');
  });
  it('exclusion is symmetric, never self, and names existing upgrades', () => {
    for (const a of UPGRADES) {
      expect(a.effect.excludes ?? [], a.id).not.toContain(a.id);
      for (const id of a.effect.excludes ?? []) {
        const b = upgradeById(id);
        expect(b, `${a.id} excludes unknown ${id}`).toBeDefined();
      }
      for (const b of UPGRADES) {
        expect((a.effect.excludes ?? []).includes(b.id), `${a.id} / ${b.id}`).toBe((b.effect.excludes ?? []).includes(a.id));
      }
    }
  });
});

describe('data table sanity', () => {
  it('ids are unique and effect ids match', () => {
    const ids = UPGRADES.map((u) => u.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const u of UPGRADES) {
      expect(u.effect.id).toBe(u.id);
      expect(u.effect.maxStacks).toBe(u.prices.length);
    }
  });
  it('prices are positive integers and follow the tiers', () => {
    for (const u of UPGRADES) {
      expect(u.prices.length, u.id).toBeGreaterThanOrEqual(1);
      for (const p of u.prices) {
        expect(Number.isInteger(p) && p > 0, `${u.id} price ${p}`).toBe(true);
      }
      if (u.id === 'lead') expect(u.prices).toEqual([2, 4, 8]);
      else expect(u.prices, u.id).toEqual([UPGRADE_PRICES[u.tier]]);
    }
    expect(UPGRADE_PRICES).toEqual({ common: 2, class: 3, rare: 4 });
    expect(LEAD_PRICES).toEqual([2, 4, 8]);
    expect(UPGRADES.filter((u) => u.tier === 'common').every((u) => u.prices[0] === 2)).toBe(true);
    expect(UPGRADES.filter((u) => u.tier === 'rare').every((u) => u.prices[0] === 4)).toBe(true);
    expect(UPGRADES.filter((u) => u.tier === 'class' && u.id !== 'lead').every((u) => u.prices[0] === 3)).toBe(true);
  });
  it('rare upgrades need level 3, others level 1', () => {
    for (const u of UPGRADES) expect(u.minLevel, u.id).toBe(u.tier === 'rare' ? 3 : 1);
    expect(UPGRADES.filter((u) => u.tier === 'rare').map((u) => u.id)).toEqual(['earthquake', 'afterimage', 'barrage', 'killing_spree', 'emergency_repair', 'recharge', 'iron_will', 'mega_bomb']);
  });
  it('every upgrade has at least one kind, and every stat mod value is an integer', () => {
    for (const u of UPGRADES) {
      expect(u.effect.kinds, u.id).toBeDefined();
      expect(u.effect.kinds!.length, u.id).toBeGreaterThanOrEqual(1);
      for (const m of u.effect.mods ?? []) {
        if (m.add !== undefined) expect(Number.isInteger(m.add), `${u.id} add`).toBe(true);
        if (m.addBp !== undefined) expect(Number.isInteger(m.addBp), `${u.id} addBp`).toBe(true);
      }
    }
  });
  it('DEFAULT_RULES.effects holds every upgrade and the statuses', () => {
    for (const u of UPGRADES) expect(DEFAULT_RULES.effects[u.id], u.id).toBe(u.effect);
    for (const id of ['wrecked', 'slowed', 'stunned', 'spree']) expect(DEFAULT_RULES.effects[id], id).toBeDefined();
  });
  it('every upgrade of the table exists (docs/04-progression.md plus the later rare ones)', () => {
    const wanted = [
      'hp_up', 'damage_up', 'speed_up', 'range_up', 'damage_reduction', 'quick_reflexes', 'tough_plating', 'lead',
      'faster_shells', 'wide_blast', 'quick_plant', 'spotter', 'cluster_shot', 'big_bang', 'run_and_gun', 'delayed_fuse',
      'sticky_bomb', 'extra_missile', 'homing', 'loud_horn', 'reactive_armour', 'hot_rounds', 'armour_piercing',
      'squad_spirit', 'hit_and_run', 'thick_bubble', 'group_hug', 'repair_bot', 'earthquake', 'afterimage', 'barrage',
      'killing_spree', 'emergency_repair', 'recharge', 'iron_will', 'mega_bomb',
    ];
    for (const id of wanted) expect(upgradeById(id), id).toBeDefined();
    expect(UPGRADES.length).toBe(wanted.length);
  });
});

describe('createBattle validates upgrades', () => {
  it('rejects an upgrade on a kind that may not carry it', () => {
    expect(() => battleWith('zippy', [ref('homing')])).toThrow();
    expect(() => battleWith('patch', [ref('damage_up')])).toThrow();
    expect(() => battleWith('boomer', [ref('thick_bubble')])).toThrow();
  });
  it('rejects an excluded pair in both list orders', () => {
    expect(() => battleWith('bruno', [ref('lead'), ref('homing')])).toThrow();
    expect(() => battleWith('bruno', [ref('homing'), ref('lead')])).toThrow();
    expect(() => battleWith('boomer', [ref('faster_shells'), ref('lead')])).not.toThrow();
    expect(() => battleWith('sparky', [ref('run_and_gun'), ref('lead')])).not.toThrow();
  });
  it('rejects stacks above the max rank', () => {
    expect(() => battleWith('bruno', [ref('lead', 4)])).toThrow();
    expect(() => battleWith('bruno', [ref('hp_up', 2)])).toThrow();
    expect(() => battleWith('bruno', [ref('lead', 3)])).not.toThrow();
  });
  it('rejects a duplicate id', () => {
    expect(() => battleWith('bruno', [ref('hp_up'), ref('hp_up')])).toThrow();
  });
  it('accepts every legal single upgrade on every kind in its pool', () => {
    for (const k of UNIT_KINDS) {
      for (const u of upgradePool(k, 3)) {
        for (let rank = 1; rank <= u.prices.length; rank++) {
          expect(() => battleWith(k, [ref(u.id, rank)]), `${k} ${u.id} ${rank}`).not.toThrow();
        }
      }
    }
  });
});
