// Frame-rate check for the battle replay. Run: npm run replay:fps [seed ...]
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
// ESM import ignores NODE_PATH; createRequire honours it (global playwright).
const { chromium } = createRequire(import.meta.url)('playwright');

const root = fileURLToPath(new URL('..', import.meta.url));
const args = process.argv.slice(2);
const flags = args.filter((a) => /^--(style|theme|quality)=/.test(a));
const seeds = args.filter((a) => !a.startsWith('--')).map(Number).filter(Number.isFinite);
const query = flags.map((a) => a.slice(2)).join('&');
if (!seeds.length) seeds.push(3, 11);
const viewports = [
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
];
const WALL_MS = 40000;

const pct = (sorted, p) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] : NaN);
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN);
const f = (v, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : 'n/a');

// Runs in the page.
async function measure(wallMs) {
  const r = window.__replay;
  while (r.clock.speed !== 2) r.clock.toggleSpeed(); // cycles 1 -> 2 -> 4 -> 1
  const frames = [];
  const calls = [];
  const upd = [];
  const orig = r.update;
  r.update = (...a) => {
    const t0 = performance.now();
    orig.apply(r, a);
    upd.push(performance.now() - t0);
  };
  r.clock.restart();
  const units = r.timeline.units.length;
  const endTick = r.timeline.endTick;
  const start = performance.now();
  let last = start;
  await new Promise((resolve) => {
    const step = (now) => {
      frames.push(now - last);
      if (window.__renderer) calls.push(window.__renderer.info.render.calls);
      last = now;
      if (r.clock.t >= endTick || now - start >= wallMs) resolve();
      else requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
  r.update = orig;
  frames.shift(); // first interval spans the setup
  return { frames, calls, hasRenderer: !!window.__renderer, upd, units, wall: performance.now() - start, reachedEnd: r.clock.t >= endTick };
}

let failed = false;
let server;
let browser;
const errors = [];
try {
  server = await createServer({ root, logLevel: 'error', server: { port: 0, host: '127.0.0.1' } });
  await server.listen();
  const origin = server.resolvedUrls.local[0];
  browser = await chromium.launch();
  const rows = [];
  let renderer = '?';
  for (const vp of viewports) {
    for (const seed of seeds) {
      const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1 });
      const page = await ctx.newPage();
      const tag = `${vp.width}x${vp.height} seed ${seed}`;
      page.on('pageerror', (e) => errors.push(`${tag}: pageerror ${e.message}`));
      page.on('console', (m) => {
        if (m.type() === 'error' && !m.text().includes('GL Driver Message')) errors.push(`${tag}: console ${m.text()}`);
      });
      await page.goto(`${origin}?seed=${seed}&battle=1${query ? '&' + query : ''}`);
      await page.waitForFunction(() => !!window.__replay, null, { timeout: 30000 });
      renderer = await page.evaluate(() => {
        const gl = document.createElement('canvas').getContext('webgl2') || document.createElement('canvas').getContext('webgl');
        const ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
        return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl ? 'webgl (no debug info)' : 'no webgl';
      });
      const m = await page.evaluate(measure, WALL_MS);
      const fr = [...m.frames].sort((a, b) => a - b);
      const up = [...m.upd].sort((a, b) => a - b);
      rows.push({
        vp: `${vp.width}x${vp.height}`,
        seed,
        units: m.units,
        frames: fr.length,
        fps: (1000 * fr.length) / fr.reduce((x, y) => x + y, 0),
        med: pct(fr, 50),
        p95: pct(fr, 95),
        p99: pct(fr, 99),
        worst: fr[fr.length - 1],
        over33: fr.filter((x) => x > 33).length,
        umean: mean(up),
        calls: m.hasRenderer ? mean(m.calls) : NaN,
        up95: pct(up, 95),
        end: m.reachedEnd ? 'end' : 'timeout',
      });
      await ctx.close();
    }
  }
  console.log(`WebGL renderer: ${renderer}${flags.length ? `  flags: ${flags.join(' ')}` : ''}`);
  const head = ['viewport', 'seed', 'units', 'frames', 'fps', 'med ms', 'p95 ms', 'p99 ms', 'worst', '>33ms', 'upd mean', 'upd p95', 'calls', 'stop'];
  const body = rows.map((r) => [r.vp, r.seed, r.units, r.frames, f(r.fps), f(r.med), f(r.p95), f(r.p99), f(r.worst), r.over33, f(r.umean, 2), f(r.up95, 2), f(r.calls, 0), r.end].map(String));
  const w = head.map((h, i) => Math.max(h.length, ...body.map((b) => b[i].length)));
  const line = (c) => c.map((x, i) => x.padStart(w[i])).join('  ');
  console.log(line(head));
  for (const b of body) console.log(line(b));
  if (errors.length) {
    failed = true;
    console.log(`\n${errors.length} error(s):`);
    for (const e of errors) console.log('  ' + e);
  }
} catch (e) {
  failed = true;
  console.log(`ERROR ${e.message}`);
} finally {
  if (browser) await browser.close();
  if (server) await server.close();
}
process.exit(failed ? 1 : 0);
