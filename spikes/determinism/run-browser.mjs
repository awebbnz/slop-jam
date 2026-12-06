import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';
// ESM import ignores NODE_PATH; createRequire honours it (global playwright).
const { chromium, firefox, webkit } = createRequire(import.meta.url)('playwright');
import { runSim } from './sim.mjs';

const dir = dirname(fileURLToPath(import.meta.url));
const simSrc = readFileSync(join(dir, 'sim.mjs'), 'utf8');
const seeds = Array.from({ length: 50 }, (_, i) => i + 1);
const TICKS = 1800;

const expected = {}, deaths = {};
for (const s of seeds) { const st = {}; expected[s] = runSim(s, TICKS, st); deaths[s] = st.dead; }
const distinct = new Set(Object.values(expected)).size;
const seedsWithDeaths = seeds.filter((s) => deaths[s] > 0).length;
console.log(`node: ${distinct} distinct hashes of ${seeds.length}; ${seedsWithDeaths} seeds had deaths (max ${Math.max(...Object.values(deaths))})`);

let failed = false;
for (const [name, type] of [['chromium', chromium], ['firefox', firefox], ['webkit', webkit]]) {
  let browser;
  try { browser = await type.launch(); } catch { console.log(`${name}: not available`); continue; }
  try {
    const page = await browser.newPage();
    await page.setContent('<!doctype html><html><body></body></html>');
    // Pattern: inject the sim module source as an inline module script and expose it on window.
    await page.addScriptTag({ type: 'module', content: simSrc + '\nwindow.runSim = runSim;' });
    await page.waitForFunction(() => typeof window.runSim === 'function');
    const got = await page.evaluate(([s, t]) => Object.fromEntries(s.map((x) => [x, window.runSim(x, t)])), [seeds, TICKS]);
    const bad = seeds.filter((s) => got[s] !== expected[s]);
    if (bad.length) { failed = true; console.log(`${name}: MISMATCH seeds ${bad.join(',')}`); }
    else console.log(`${name}: MATCH (${seeds.length} seeds)`);
  } catch (e) { failed = true; console.log(`${name}: ERROR ${e.message}`); }
  await browser.close();
}
process.exit(failed ? 1 : 0);
