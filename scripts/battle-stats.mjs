// Battle-length and outcome statistics over scripted 12 v 12 battles.
// Run: npm run battle:stats [count] [upgrades]   ("upgrades" gives every unit random legal upgrades)
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
const root = fileURLToPath(new URL('..', import.meta.url));
const N = Number(process.argv[2] ?? 100);
const upgrades = process.argv[3] === 'upgrades';
const server = await createServer({ root, logLevel: 'error', server: { middlewareMode: true }, appType: 'custom' });
const { simulate } = await server.ssrLoadModule('/src/sim/sim.ts');
const { scriptedBattle } = await server.ssrLoadModule('/src/sim/scenario.ts');
const t0 = Date.now();
const ticks = [], reasons = {}, winners = {};
let fires = 0, dmg = 0, evades = 0;
const procs = {};
for (let s = 1; s <= N; s++) {
  const r = simulate(scriptedBattle(s, { maxTicks: 1800, upgrades }));
  const again = simulate(scriptedBattle(s, { maxTicks: 1800, upgrades }));
  if (again.finalHash !== r.finalHash || JSON.stringify(again.events) !== JSON.stringify(r.events)) {
    console.log(`seed ${s}: NOT DETERMINISTIC`);
    process.exitCode = 1;
  }
  ticks.push(r.ticks); reasons[r.endReason] = (reasons[r.endReason] ?? 0) + 1; winners[r.winner] = (winners[r.winner] ?? 0) + 1;
  for (const e of r.events) { if (e.type === 'fire') fires++; if (e.type === 'damage') dmg += e.amount; if (e.type === 'proc') procs[e.effectId] = (procs[e.effectId] ?? 0) + 1; if (e.type === 'aim') procs.aim = (procs.aim ?? 0) + 1; if (e.type === 'fire' && e.gen > 0) procs.gen1 = (procs.gen1 ?? 0) + 1; }
}
ticks.sort((a, b) => a - b);
console.log('battles', N, '(each simulated twice, determinism checked)', 'ms', Date.now() - t0, 'median s', ticks[N >> 1] / 20, 'p10', ticks[Math.floor(N / 10)] / 20, 'p90', ticks[Math.floor(N * 9 / 10)] / 20, reasons, winners, 'fires/battle', fires / N);
const inRange = ticks.filter(t => t >= 600 && t <= 1200).length; console.log('in 30-60s', inRange);
if (upgrades) console.log('upgrade activity (events over all battles)', procs);
await server.close();
