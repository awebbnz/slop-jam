// Sim speed benchmark for the S8b pathfinding work: 6 scripted 12 v 12 battles to the safety cap.
// Run: node scripts/path-bench.mjs   (prints seed, ticks, end reason, cumulative ms)
// Profile: node --cpu-prof --cpu-prof-dir=<dir> scripts/path-bench.mjs
// Before the speed-up (S8b, 2026-12-07): seeds 1-6 took 20.2 s in total (2.04 ms per tick).
// After it: 4.3-5.2 s (0.43-0.53 ms per tick, 4-4.7x); same paths as before except the octile heuristic.
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
const root = fileURLToPath(new URL('..', import.meta.url));
const server = await createServer({ root, logLevel: 'error', server: { middlewareMode: true }, appType: 'custom' });
const { simulate } = await server.ssrLoadModule('/src/sim/sim.ts');
const { scriptedBattle } = await server.ssrLoadModule('/src/sim/scenario.ts');
const t0 = Date.now();
let ticks = 0;
for (let s = 1; s <= 6; s++) {
  const r = simulate(scriptedBattle(s, { maxTicks: 6000 }));
  ticks += r.ticks;
  console.log(s, r.ticks, r.endReason, Date.now() - t0);
}
console.log('ms per tick', ((Date.now() - t0) / ticks).toFixed(3));
await server.close();
