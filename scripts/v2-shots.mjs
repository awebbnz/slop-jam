// Visual v2 checks: team-paint hue probe, real-app screenshots (both themes), debug battle, model gallery.
// Run: npm run shots:v2   (output: screenshots/v2/, git-ignored)
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
const { chromium } = createRequire(import.meta.url)('playwright');

const root = fileURLToPath(new URL('..', import.meta.url));
const out = fileURLToPath(new URL('../screenshots/v2/', import.meta.url));
mkdirSync(out, { recursive: true });
const SIZES = [
  [1366, 768],
  [1920, 1080],
];
const THEMES = ['valley', 'golden'];
const CORNER_VIEWS = [
  ['1', 'corner-b-west'],
  ['3', 'corner-a-west'],
  ['4', 'corner-a-east'],
  ['6', 'corner-b-east'],
];
const TEAL_HUE = 180;
const ORANGE_HUE = 23;
const HUE_TOLERANCE = 15;

let failed = false;
const errors = [];
const shots = [];
const skipped = [];

const circ = (a, b) => {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
};
const until = (page, fn, arg, timeout = 15000) => page.waitForFunction(fn, arg, { timeout, polling: 100 }).then(() => true, () => false);
const phaseIs = (page, ph, timeout) => until(page, (p) => window.__game.getState()?.phase === p, ph, timeout);

async function newPage(browser, tag, w, h) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${tag}: pageerror ${e.message}`));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const t = m.text();
    if (t.includes('GL Driver Message') || t.includes('GPU stall due to ReadPixels')) return;
    errors.push(`${tag}: console ${t.slice(0, 300)}`);
  });
  return { ctx, page };
}

async function shot(page, name) {
  await page.screenshot({ path: out + name });
  shots.push(name);
}

/** Place up to `want` units of several kinds for the active side (as hotseat-e2e.mjs does). */
const placeUnits = (page, want) =>
  page.evaluate((want) => {
    const g = window.__game;
    const side = g.getState().activeSide;
    const placed = () => g.getState().drafts[side].placements.length;
    const baseY = side === 'A' ? 4 : 42;
    const dy = side === 'A' ? 4 : -4;
    const tryKey = (key) => {
      const before = placed();
      for (let a = 0; a < 2 && placed() === before; a++) {
        g.selectCard(key);
        const i = placed();
        g.clickTile(6 + 8 * (i % 6), baseY + dy * Math.floor(i / 6));
      }
      return placed() > before;
    };
    for (const u of g.getState().players[side].garage) {
      if (placed() >= want) break;
      if (!g.getState().drafts[side].placements.some((p) => p.unitId === u.id)) tryKey(`g:${u.id}`);
    }
    const kinds = ['zippy', 'pip', 'patch', 'shelly', 'bruno'];
    for (let i = 0; placed() < want && i < 10; i++) tryKey(`k:${kinds[i % kinds.length]}`);
    return placed();
  }, want);

async function enterSetup(page) {
  if (!(await phaseIs(page, 'handover'))) throw new Error('handover phase not reached');
  await page.waitForTimeout(400);
  await page.click('.scr.solid').catch(() => {});
  let ok = await phaseIs(page, 'setup');
  if (!ok) {
    await page.evaluate(() => window.__game.dispatch({ type: 'beginSetup' }));
    ok = await phaseIs(page, 'setup');
  }
  if (!ok) throw new Error('setup phase not reached');
}

// ---- a. hue probe -------------------------------------------------------------------------------
async function hueCheck(browser, origin, quality) {
  console.log(`\n== Team paint hue probe (quality ${quality}) ==`);
  const { ctx, page } = await newPage(browser, `hue ${quality}`, 1100, 1100);
  await page.goto(`${origin}preview/hue.html?quality=${quality}`);
  const ok = await until(page, () => !!window.__hue, null, 30000);
  if (!ok) {
    failed = true;
    console.log('FAIL: window.__hue never appeared (page error, see below)');
    await shot(page, `hue-probe-${quality}.png`).catch(() => {});
    await ctx.close();
    return;
  }
  const hue = await page.evaluate(() => window.__hue);
  console.log('theme   side  face  hue   rgb              vs canon  result');
  for (const theme of Object.keys(hue)) {
    for (const side of ['A', 'B']) {
      for (const face of ['top', 'side']) {
        const s = hue[theme][side][face];
        const canon = side === 'B' ? TEAL_HUE : ORANGE_HUE;
        const diff = circ(s.hue, canon);
        let res = 'info';
        if (side === 'B') {
          res = diff > HUE_TOLERANCE ? 'FAIL' : 'ok';
          if (res === 'FAIL') failed = true;
        }
        console.log(
          `${theme.padEnd(7)} ${side.padEnd(4)}  ${face.padEnd(4)}  ${s.hue.toFixed(1).padStart(5)} ${`[${s.rgb.join(',')}]`.padEnd(16)} ${diff.toFixed(1).padStart(6)}    ${res}`,
        );
      }
    }
  }
  await shot(page, `hue-probe-${quality}.png`);
  await ctx.close();
}

// ---- b. real app --------------------------------------------------------------------------------
async function appRun(browser, origin, theme, w, h) {
  const tag = `app ${theme} ${w}x${h}`;
  const sz = `${w}x${h}`;
  console.log(`\n== ${tag} ==`);
  const { ctx, page } = await newPage(browser, tag, w, h);
  try {
    await page.goto(`${origin}?style=v2&quality=high&theme=${theme}`);
    await page.waitForSelector('form input');
    await until(page, () => !!window.__game, null);
    await page.evaluate(() => localStorage.removeItem('tiny-tanks-tactics.match'));
    await page.click('button:has-text("Start match")');
    await enterSetup(page);
    const n = await placeUnits(page, 5);
    console.log(`  side A placed ${n} units`);
    await page.waitForTimeout(800);
    await shot(page, `app-${theme}-setup-${sz}.png`);
    await page.evaluate(() => window.__game.dispatch({ type: 'ready' }));
    await enterSetup(page);
    const nb = await placeUnits(page, 5);
    console.log(`  side B placed ${nb} units`);
    await page.evaluate(() => window.__game.dispatch({ type: 'ready' }));
    if (!(await phaseIs(page, 'battleReady'))) throw new Error('battleReady not reached');
    if (!(await phaseIs(page, 'battle', 6000))) await page.evaluate(() => window.__game.dispatch({ type: 'startBattle' }));
    if (!(await phaseIs(page, 'battle'))) throw new Error('battle phase not reached');
    await page.waitForTimeout(4000);
    await shot(page, `app-${theme}-replay-${sz}.png`);
    if (w === 1366) {
      for (const [key, name] of CORNER_VIEWS) {
        await page.keyboard.press(key);
        await page.waitForTimeout(1800);
        await shot(page, `app-${theme}-replay-${sz}-${name}.png`);
      }
    }
  } catch (e) {
    failed = true;
    console.log(`  FAIL ${tag}: ${e.message}`);
    await shot(page, `app-${theme}-error-${sz}.png`).catch(() => {});
  }
  await ctx.close();
}

// ---- c. debug battle ----------------------------------------------------------------------------
async function debugBattle(browser, origin, theme, w, h, quality = 'high') {
  const tag = `battle ${theme} ${quality} ${w}x${h}`;
  const { ctx, page } = await newPage(browser, tag, w, h);
  try {
    await page.goto(`${origin}?seed=3&battle=1&style=v2&quality=${quality}&theme=${theme}`);
    await page.waitForFunction(() => !!window.__replay, null, { timeout: 30000 });
    await page.waitForTimeout(6000);
    await shot(page, `battle-${theme}-${quality}-${w}x${h}.png`);
    const calls = await page.evaluate(() => (window.__renderer ? window.__renderer.info.render.calls : null));
    console.log(`  ${tag}: renderer.info.render.calls = ${calls ?? 'n/a'}`);
  } catch (e) {
    failed = true;
    console.log(`  FAIL ${tag}: ${e.message}`);
  }
  await ctx.close();
}

// ---- d. model gallery ---------------------------------------------------------------------------
async function gallery(browser, origin, theme, outline, w, h) {
  const tag = `gallery ${theme}${outline ? ' ' + outline : ''} ${w}x${h}`;
  const { ctx, page } = await newPage(browser, tag, w, h);
  try {
    const q = `style=v2&quality=high&gallery=1&theme=${theme}${outline ? '&outline=' + outline : ''}`;
    await page.goto(`${origin}preview/units.html?${q}`);
    await page.waitForTimeout(3000);
    await shot(page, `gallery-${theme}${outline ? '-' + outline : ''}-${w}x${h}.png`);
  } catch (e) {
    failed = true;
    console.log(`  FAIL ${tag}: ${e.message}`);
  }
  await ctx.close();
}

// ---- main ---------------------------------------------------------------------------------------
let server;
let browser;
try {
  server = await createServer({ root, logLevel: 'error', server: { port: 0, host: '127.0.0.1' } });
  await server.listen();
  const origin = server.resolvedUrls.local[0];
  browser = await chromium.launch();

  await hueCheck(browser, origin, 'high');
  await hueCheck(browser, origin, 'low');
  for (const theme of THEMES) for (const [w, h] of SIZES) await appRun(browser, origin, theme, w, h);
  console.log('\n== Debug battle (seed 3) ==');
  for (const theme of THEMES) for (const [w, h] of SIZES) await debugBattle(browser, origin, theme, w, h);
  console.log('\n== Debug battle, low quality tier (seed 3) ==');
  for (const theme of THEMES) for (const [w, h] of SIZES) await debugBattle(browser, origin, theme, w, h, 'low');

  console.log('\n== Model gallery ==');
  const galleryAvailable = await (async () => {
    try {
      const src = await (await fetch(`${origin}src/preview/units.ts`)).text();
      return src.includes('gallery');
    } catch {
      return false;
    }
  })();
  if (!galleryAvailable) {
    skipped.push('model gallery (src/preview/units.ts has no gallery mode yet)');
    console.log('  skipped: units preview has no gallery mode yet');
  } else {
    for (const theme of THEMES) await gallery(browser, origin, theme, null, 1366, 768);
    await gallery(browser, origin, 'valley', 'compare', 1920, 1080);
  }
} catch (e) {
  failed = true;
  console.log(`ERROR ${e?.stack ?? e}`);
} finally {
  if (browser) await browser.close().catch(() => {});
  if (server) await server.close().catch(() => {});
}

console.log(`\nScreenshots (${shots.length}) in screenshots/v2/: ${shots.join(', ')}`);
if (skipped.length) console.log(`Skipped: ${skipped.join('; ')}`);
if (errors.length) {
  failed = true;
  console.log(`\n${errors.length} page/console error(s):`);
  for (const e of [...new Set(errors)]) console.log('  ' + e);
}
console.log(failed ? 'FAIL' : 'PASS');
process.exit(failed ? 1 : 0);
