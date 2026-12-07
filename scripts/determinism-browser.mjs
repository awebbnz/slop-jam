// Compares sim hashes computed in browsers against the Node golden file.
// Run: npm run test:browser
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
// ESM import ignores NODE_PATH; createRequire honours it (global playwright).
const { chromium, firefox, webkit } = createRequire(import.meta.url)('playwright');

const root = fileURLToPath(new URL('..', import.meta.url));
const golden = JSON.parse(readFileSync(new URL('../tests/golden/sim-hashes.json', import.meta.url), 'utf8'));
const seeds = Object.keys(golden.seeds).map(Number);
const upgradeSeeds = Object.keys(golden.upgradeSeeds ?? {}).map(Number);

let failed = false;
let server;
try {
  server = await createServer({ root, logLevel: 'error', server: { port: 0, host: '127.0.0.1' } });
  await server.listen();
  const origin = server.resolvedUrls.local[0];

  for (const [name, type] of [['chromium', chromium], ['firefox', firefox], ['webkit', webkit]]) {
    let browser;
    try {
      browser = await type.launch();
    } catch {
      console.log(`${name}: not available`);
      continue;
    }
    try {
      const page = await browser.newPage();
      await page.goto(origin);
      const got = await page.evaluate(async ([list, upList]) => {
        const sim = await import('/src/sim/sim.ts');
        const sc = await import('/src/sim/scenario.ts');
        const out = {};
        for (const s of list) {
          const r = sim.simulate(sc.scriptedBattle(s));
          out[s] = { finalHash: r.finalHash, checkpoints: r.checkpoints.map((c) => c.hash) };
        }
        const up = {};
        for (const s of upList) {
          const r = sim.simulate(sc.scriptedBattle(s, { upgrades: true }));
          up[s] = { finalHash: r.finalHash, checkpoints: r.checkpoints.map((c) => c.hash) };
        }
        return { out, up };
      }, [seeds, upgradeSeeds]);
      const bad = seeds.filter((s) => JSON.stringify(got.out[s]) !== JSON.stringify(golden.seeds[s]));
      const badUp = upgradeSeeds.filter((s) => JSON.stringify(got.up[s]) !== JSON.stringify(golden.upgradeSeeds[s]));
      if (bad.length || badUp.length) {
        failed = true;
        console.log(`${name}: MISMATCH seeds ${bad.join(',')} upgrade seeds ${badUp.join(',')}`);
      } else {
        console.log(`${name}: MATCH (${seeds.length} seeds, ${upgradeSeeds.length} with upgrades)`);
      }
    } catch (e) {
      failed = true;
      console.log(`${name}: ERROR ${e.message}`);
    } finally {
      await browser.close();
    }
  }
} catch (e) {
  failed = true;
  console.log(`ERROR ${e.message}`);
} finally {
  if (server) await server.close();
}
process.exit(failed ? 1 : 0);
