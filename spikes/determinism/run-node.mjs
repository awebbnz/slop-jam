import { runSim } from './sim.mjs';
export function runAll(seeds = Array.from({ length: 50 }, (_, i) => i + 1), ticks = 1800) {
  const out = {};
  for (const s of seeds) out[s] = runSim(s, ticks);
  return out;
}
import { fileURLToPath } from 'node:url';
if (process.argv[1] === fileURLToPath(import.meta.url)) console.log(JSON.stringify(runAll()));
