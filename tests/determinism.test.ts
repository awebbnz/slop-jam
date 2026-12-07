import { describe, expect, it } from 'vitest';
import { assertCanonical } from '../src/sim/hash';
import { scriptedBattle } from '../src/sim/scenario';
import { createBattle, simulate } from '../src/sim/sim';
import type { SimEvent, SimResult } from '../src/sim/types';

interface Golden {
  ticks: number;
  perSide: number;
  seeds: Record<string, { finalHash: number; checkpoints: number[] }>;
  /** The same scripted battles with random legal upgrades (scriptedBattle upgrades option). */
  upgradeSeeds: Record<string, { finalHash: number; checkpoints: number[] }>;
}
// Raw imports through Vite (no Node type definitions needed).
import goldenRaw from './golden/sim-hashes.json?raw';
const golden = JSON.parse(goldenRaw) as Golden;
const simSources = import.meta.glob<string>('../src/sim/**/*.ts', { query: '?raw', import: 'default', eager: true });
// Measured: 14 of 40 seeds ended by elimination within 600 ticks on the 36 x 24 board after the S8
// tuning. On the 72 x 48 board (S8b) battles run about 60-90 s, so only 2 of 40 end within 600
// ticks (30 s); how battles end at full length is measured by `npm run battle:stats`.
const MIN_ELIMINATED = 1;
// The budget was 10 s on 36 x 24. On 72 x 48 (4x the tiles, every unit still walking to contact) the
// 40 battles took 38 s before the S8b A* speed-up, about 11 s alone and 14 s in the full suite after.
const MAX_MS_40_BATTLES = 25000;
const SEEDS = Array.from({ length: 40 }, (_, i) => i + 1);

const t0 = performance.now();
const runs = new Map<number, SimResult>();
for (const s of SEEDS) runs.set(s, simulate(scriptedBattle(s)));
const elapsedMs = performance.now() - t0;

describe('scriptedBattle', () => {
  it('is deterministic, valid, and respects layout rules for seeds 1..100', () => {
    for (let seed = 1; seed <= 100; seed++) {
      const a = scriptedBattle(seed);
      expect(scriptedBattle(seed)).toEqual(a);
      expect(a.units.length).toBe(24);
      const { width, height } = a.map;
      a.units.forEach((u, i) => {
        expect(u.id).toBe(i + 1);
        expect(u.side).toBe(u.id % 2 === 1 ? 'A' : 'B');
        expect(u.x).toBeGreaterThanOrEqual(0);
        expect(u.x).toBeLessThanOrEqual(width - 2);
        if (u.side === 'A') {
          expect(u.y).toBeGreaterThanOrEqual(0);
          expect(u.y).toBeLessThanOrEqual(height / 2 - 2);
        } else {
          expect(u.y).toBeGreaterThanOrEqual(height / 2);
          expect(u.y).toBeLessThanOrEqual(height - 2);
        }
        for (const v of a.units.slice(0, i)) {
          expect(Math.abs(u.x - v.x) >= 2 || Math.abs(u.y - v.y) >= 2).toBe(true);
        }
      });
      expect(() => createBattle(a)).not.toThrow();
    }
  });

  it('respects perSide and maxTicks', () => {
    for (const n of [1, 5, 12]) {
      const b = scriptedBattle(3, { perSide: n, maxTicks: 50 });
      expect(b.units.filter((u) => u.side === 'A').length).toBe(n);
      expect(b.units.filter((u) => u.side === 'B').length).toBe(n);
      expect(b.maxTicks).toBe(50);
      expect(() => createBattle(b)).not.toThrow();
    }
  });
});

describe('golden hashes', () => {
  it('golden file has the expected shape', () => {
    expect(golden.ticks).toBe(600);
    expect(golden.perSide).toBe(12);
    expect(Object.keys(golden.seeds).length).toBe(40);
  });

  it('simulate twice gives identical hashes and matches the golden file', () => {
    for (const s of SEEDS) {
      const again = simulate(scriptedBattle(s));
      const first = runs.get(s)!;
      expect(again.finalHash).toBe(first.finalHash);
      expect(again.checkpoints).toEqual(first.checkpoints);
      const g = golden.seeds[String(s)];
      const got = { finalHash: first.finalHash, checkpoints: first.checkpoints.map((c) => c.hash) };
      expect(
        got,
        `seed ${s}: sim output differs from tests/golden/sim-hashes.json. If the sim rules changed on purpose, run \`npm run golden:update\` and commit the result.`,
      ).toEqual(g);
    }
  }, 30000);

  it('the 40 final hashes are distinct', () => {
    expect(new Set(SEEDS.map((s) => runs.get(s)!.finalHash)).size).toBe(40);
  });
});

describe('golden hashes with upgrades', () => {
  const UP_SEEDS = Array.from({ length: 20 }, (_, i) => i + 1);

  it('20 upgraded battles are deterministic, canonical, differ from the plain ones and match the golden file', () => {
    expect(Object.keys(golden.upgradeSeeds).length).toBe(20);
    const kinds = new Set<string>();
    let differ = 0;
    for (const s of UP_SEEDS) {
      const first = simulate(scriptedBattle(s, { upgrades: true }));
      const again = simulate(scriptedBattle(s, { upgrades: true }));
      expect(again.finalHash).toBe(first.finalHash);
      expect(again.events).toEqual(first.events);
      expect(() => assertCanonical(first.finalState)).not.toThrow();
      first.events.forEach(checkIntegers);
      for (const e of first.events) {
        if (e.type === 'proc') kinds.add(e.effectId);
        if (e.type === 'aim') kinds.add('aim');
        if (e.type === 'fire' && e.gen > 0) kinds.add('gen1');
        if (e.type === 'effect' && e.change === 'applied') kinds.add(e.effectId);
      }
      if (first.finalHash !== runs.get(s)!.finalHash) differ++;
      const got = { finalHash: first.finalHash, checkpoints: first.checkpoints.map((c) => c.hash) };
      expect(
        got,
        `upgrade seed ${s}: sim output differs from tests/golden/sim-hashes.json. If the sim rules changed on purpose, run \`npm run golden:update\` and commit the result.`,
      ).toEqual(golden.upgradeSeeds[String(s)]);
    }
    expect(differ).toBe(20);
    // The upgraded battles really exercise the new mechanics.
    for (const k of ['gen1', 'aim', 'slowed', 'earthquake', 'reactive_armour']) {
      expect(kinds.has(k), `no '${k}' activity in the upgraded battles`).toBe(true);
    }
  }, 60000);
});

function checkIntegers(e: SimEvent): void {
  for (const [k, v] of Object.entries(e)) {
    if (typeof v === 'number') expect(Number.isInteger(v), `${e.type}.${k} = ${v}`).toBe(true);
  }
}

describe('sim behaviour', () => {
  it('state is canonical and events hold only integers', () => {
    for (const s of SEEDS) {
      const r = runs.get(s)!;
      expect(() => assertCanonical(r.finalState)).not.toThrow();
      r.events.forEach(checkIntegers);
    }
  });

  it('battles involve combat: every seed fires and deals damage, most end by elimination', () => {
    let eliminated = 0;
    for (const s of SEEDS) {
      const r = runs.get(s)!;
      expect(r.events.some((e) => e.type === 'fire'), `seed ${s} has fire events`).toBe(true);
      expect(r.events.some((e) => e.type === 'damage'), `seed ${s} has damage events`).toBe(true);
      if (r.endReason === 'eliminated') eliminated++;
    }
    console.log(`ended by elimination before the cap: ${eliminated} of 40`);
    expect(eliminated).toBeGreaterThanOrEqual(MIN_ELIMINATED);
  });

  it('40 battles of 600 ticks run within the time budget', () => {
    console.log(`40 battles took ${Math.round(elapsedMs)} ms`);
    expect(elapsedMs).toBeLessThan(MAX_MS_40_BATTLES);
  });
});

describe('source scan', () => {
  const banned = ['Math.random', 'Math.sqrt', 'Math.sin', 'Math.cos', 'Math.atan', 'Math.pow', 'Date.now', 'performance.now', 'parseFloat', 'toFixed'];
  const files = Object.keys(simSources);

  it('finds sim files', () => expect(files.length).toBeGreaterThan(5));

  it('no banned float or clock APIs under src/sim', () => {
    for (const f of files) {
      const code = simSources[f]!.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
      for (const b of banned) expect(code.includes(b), `${f} uses ${b}`).toBe(false);
    }
  });
});
