// Battle-length and outcome statistics over scripted battles.
// Run: npm run battle:stats [count] [plain|upgrades] [perSide]
//   count     battles (seeds 1..count), default 100
//   upgrades  gives every unit random legal upgrades; plain (default) does not
//   perSide   units per side: a number (default 12) or a range such as 4-8 (seed s gets lo + s % (hi - lo + 1))
// Every battle runs to the rules' safety cap (COMBAT.maxTicks) and is simulated twice to check determinism.
// Reports battle length, time to first contact (first shot fired), draws at the safety cap and
// battles where Defensive units were released (TICK ORDER 9 in src/sim/sim.ts).
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
const root = fileURLToPath(new URL('..', import.meta.url));
const N = Number(process.argv[2] ?? 100);
const upgrades = process.argv[3] === 'upgrades';
const sideArg = process.argv[4] ?? '12';
const [lo, hi] = sideArg.includes('-') ? sideArg.split('-').map(Number) : [Number(sideArg), Number(sideArg)];
const server = await createServer({ root, logLevel: 'error', server: { middlewareMode: true }, appType: 'custom' });
const { simulate } = await server.ssrLoadModule('/src/sim/sim.ts');
const { scriptedBattle } = await server.ssrLoadModule('/src/sim/scenario.ts');
const { COMBAT } = await server.ssrLoadModule('/src/data/combat.ts');
const t0 = Date.now();
const ticks = [], contact = [], reasons = {}, winners = {};
let fires = 0, dmg = 0, released = 0, capDraws = 0, noContact = 0, slowest = 0;
const procs = {};
for (let s = 1; s <= N; s++) {
  const perSide = lo + (s % (hi - lo + 1));
  const opts = { maxTicks: COMBAT.maxTicks, upgrades, perSide };
  const b0 = Date.now();
  const r = simulate(scriptedBattle(s, opts));
  slowest = Math.max(slowest, Date.now() - b0);
  const again = simulate(scriptedBattle(s, opts));
  if (again.finalHash !== r.finalHash || JSON.stringify(again.events) !== JSON.stringify(r.events)) {
    console.log(`seed ${s}: NOT DETERMINISTIC`);
    process.exitCode = 1;
  }
  ticks.push(r.ticks);
  reasons[r.endReason] = (reasons[r.endReason] ?? 0) + 1;
  winners[r.winner] = (winners[r.winner] ?? 0) + 1;
  if (r.endReason === 'timeout') capDraws++;
  if (r.finalState.defensiveReleasedAt > 0) released++;
  let first = -1;
  for (const e of r.events) {
    if (e.type === 'fire') { fires++; if (first < 0) first = e.tick; if (e.gen > 0) procs.gen1 = (procs.gen1 ?? 0) + 1; }
    if (e.type === 'damage') dmg += e.amount;
    if (e.type === 'proc') procs[e.effectId] = (procs[e.effectId] ?? 0) + 1;
    if (e.type === 'aim') procs.aim = (procs.aim ?? 0) + 1;
  }
  if (first < 0) noContact++;
  else contact.push(first);
}
const ms = Date.now() - t0;
const sorted = (a) => a.slice().sort((x, y) => x - y);
const pct = (a, p) => (a.length ? a[Math.min(a.length - 1, Math.floor((p / 100) * a.length))] / 20 : NaN);
const T = sorted(ticks), C = sorted(contact);
console.log(`battles ${N}, ${lo === hi ? lo : `${lo}-${hi}`} v same per side, ${upgrades ? 'random upgrades' : 'no upgrades'}, safety cap ${COMBAT.maxTicks / 20} s (each simulated twice, determinism checked)`);
console.log(`run time ${ms} ms (${(ms / (2 * N)).toFixed(0)} ms per battle, slowest ${slowest} ms)`);
console.log(`battle length s: median ${pct(T, 50)}  p10 ${pct(T, 10)}  p90 ${pct(T, 90)}  max ${T[T.length - 1] / 20}`);
console.log(`in 80-100 s: ${T.filter((t) => t >= 1600 && t <= 2000).length}   in 60-120 s: ${T.filter((t) => t >= 1200 && t <= 2400).length}   under 30 s: ${T.filter((t) => t < 600).length}`);
console.log(`first contact (first shot) s: median ${pct(C, 50)}  p10 ${pct(C, 10)}  p90 ${pct(C, 90)}  (no shot at all: ${noContact})`);
console.log(`draws at the safety cap: ${capDraws}   Defensive released: ${released}`);
console.log('end reasons', reasons, 'winners', winners, 'fires/battle', (fires / N).toFixed(1), 'damage/battle', (dmg / N).toFixed(0));
if (upgrades) console.log('upgrade activity (events over all battles)', procs);
await server.close();
