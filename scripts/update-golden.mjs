// Regenerates tests/golden/sim-hashes.json. Run: npm run golden:update
// Loads the TypeScript sim through Vite's SSR module loader (no extra dependencies).
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const server = await createServer({ root, logLevel: 'error', server: { middlewareMode: true }, appType: 'custom' });
try {
  const { simulate } = await server.ssrLoadModule('/src/sim/sim.ts');
  const { scriptedBattle } = await server.ssrLoadModule('/src/sim/scenario.ts');
  const seeds = {};
  for (let s = 1; s <= 40; s++) {
    const r = simulate(scriptedBattle(s));
    seeds[s] = { finalHash: r.finalHash, checkpoints: r.checkpoints.map((c) => c.hash) };
  }
  // The same battles with random legal upgrades on every unit (scriptedBattle upgrades option).
  const upgradeSeeds = {};
  for (let s = 1; s <= 20; s++) {
    const r = simulate(scriptedBattle(s, { upgrades: true }));
    upgradeSeeds[s] = { finalHash: r.finalHash, checkpoints: r.checkpoints.map((c) => c.hash) };
  }
  const out = { ticks: 600, perSide: 12, seeds, upgradeSeeds };
  writeFileSync(new URL('../tests/golden/sim-hashes.json', import.meta.url), JSON.stringify(out, null, 2) + '\n');
  console.log('wrote tests/golden/sim-hashes.json (40 seeds, 20 with upgrades)');
} finally {
  await server.close();
}
