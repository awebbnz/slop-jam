// Prints a fingerprint of the full event stream of the scripted battles (seeds 1..N, default 40).
// Use it before and after a sim refactor that must not change behaviour: the state hash covers
// the final state and checkpoints, this covers every event. Run: node scripts/event-fingerprint.mjs [n] [upgrades]
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const n = Number(process.argv[2] ?? 40);
const upgrades = process.argv[3] === 'upgrades';
const root = fileURLToPath(new URL('..', import.meta.url));
const server = await createServer({ root, logLevel: 'error', server: { middlewareMode: true }, appType: 'custom' });
try {
  const { simulate } = await server.ssrLoadModule('/src/sim/sim.ts');
  const { scriptedBattle } = await server.ssrLoadModule('/src/sim/scenario.ts');
  let h = 0x811c9dc5;
  let count = 0;
  for (let s = 1; s <= n; s++) {
    const r = simulate(scriptedBattle(s, upgrades ? { upgrades: true } : {}));
    const text = JSON.stringify(r.events);
    count += r.events.length;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  }
  console.log(`${n} battles${upgrades ? ' (upgrades)' : ''}: ${count} events, fingerprint ${h.toString(16).padStart(8, '0')}`);
} finally {
  await server.close();
}
