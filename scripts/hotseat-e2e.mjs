// End-to-end test of hot-seat (one laptop, two players) mode against the PRODUCTION build: builds into a
// temp dir, serves it with vite preview, and plays a full match at 1366x768 and 1920x1080 in Chromium.
// Run: node scripts/hotseat-e2e.mjs
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { build, preview } from 'vite';
const { chromium } = createRequire(import.meta.url)('playwright');

const root = fileURLToPath(new URL('..', import.meta.url));
const shots = fileURLToPath(new URL('../screenshots/hotseat/', import.meta.url));
mkdirSync(shots, { recursive: true });
const MAX_ROUNDS = 12;
const SAVE_KEY = 'tiny-tanks-tactics.match';
const t0 = Date.now();
const shotList = [];

let failed = false;
const check = (ok, label, extra = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}: ${label}${extra ? ` (${extra})` : ''}`);
  if (!ok) failed = true;
};
const info = (label, extra = '') => console.log(`INFO: ${label}${extra ? ` (${extra})` : ''}`);

const until = (page, fn, arg, timeout = 15000) => page.waitForFunction(fn, arg, { timeout, polling: 100 }).then(() => true, () => false);
const phaseIs = (page, ph, timeout) => until(page, (p) => window.__game.getState()?.phase === p, ph, timeout);
const phase = (page) => page.evaluate(() => window.__game.getState()?.phase ?? null);

async function shot(page, name, tag) {
  const f = `${name}-${tag}.png`;
  await page.screenshot({ path: shots + f });
  shotList.push(f);
}

/** Place up to `want` units for the active side: garage units first, then recruits. */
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

const coverText = (page) => page.evaluate(() => document.querySelector('.scr .hand .pass')?.textContent ?? null);

/** Handover cover -> press it in the DOM (grace period 300 ms) -> setup. */
async function passHandover(page, label) {
  const ok = await phaseIs(page, 'handover');
  check(ok, `${label}: handover phase reached`);
  const cover = await coverText(page);
  check(cover !== null && cover.startsWith('Pass to'), `${label}: hand-over cover shown in DOM`, String(cover));
  await page.waitForTimeout(400);
  return cover;
}

async function playSetup(page, tag, round, side, shotName) {
  await page.waitForTimeout(400);
  await page.click('.scr.solid').catch(() => {});
  let ok = await phaseIs(page, 'setup');
  if (!ok) {
    await page.evaluate(() => window.__game.dispatch({ type: 'beginSetup' }));
    ok = await phaseIs(page, 'setup');
  }
  check(ok, `${tag} r${round}: setup phase (${side})`);
  const sideNow = await page.evaluate(() => window.__game.getState().activeSide);
  check(sideNow === side, `${tag} r${round}: active side is ${side}`, sideNow);
  const n = await placeUnits(page, 3);
  check(n >= 1, `${tag} r${round}: ${side} placed units`, `${n}`);
  if (shotName) await shot(page, shotName, tag);
  return n;
}

async function noNet(page, label) {
  const n = await page.evaluate(() => window.__game.net());
  check(n === null, `${label}: net() is null`);
}

async function playMatch(browser, origin, w, h) {
  const tag = `${w}x${h}`;
  console.log(`\n=== ${tag} ===`);
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => check(false, `page error (${tag})`, String(e)));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const t = m.text();
    if (t.includes('GPU stall due to ReadPixels')) return;
    check(false, `console error (${tag})`, t.slice(0, 300));
  });
  await page.goto(origin);
  await page.waitForSelector('form input');
  await until(page, () => !!window.__game, null);

  // title
  check((await page.locator('[data-net="host"]').count()) === 1, `${tag}: title shows Host button`);
  check((await page.locator('[data-net="join"]').count()) === 1, `${tag}: title shows Join button`);
  await page.fill('input[aria-label$="nickname"] >> nth=0', 'Alice');
  await page.fill('input[aria-label$="nickname"] >> nth=1', 'Bob');
  await shot(page, 'title', tag);
  await page.evaluate((k) => localStorage.removeItem(k), SAVE_KEY);
  await page.click('button:has-text("Start match")');
  await noNet(page, `${tag} start`);

  let round = 0;
  let reloadDone = false;
  let sawSave = false;
  let ended = false;
  while (round < MAX_ROUNDS) {
    round++;
    const seq = [];
    const first = await page.evaluate(() => window.__game.getState().firstSide);
    const second = first === 'A' ? 'B' : 'A';
    const cover1 = await passHandover(page, `${tag} r${round} first`);
    if (round === 1) {
      check(/Alice|Bob/.test(cover1 ?? ''), `${tag}: cover names a player`, String(cover1));
      await shot(page, 'handover', tag);
    }
    seq.push('handover');
    await playSetup(page, tag, round, first, round === 1 ? 'setup-A' : null);
    seq.push('setup');
    await noNet(page, `${tag} r${round} setup1`);
    await page.evaluate(() => window.__game.dispatch({ type: 'ready' }));

    // between the setups: cover must show for the other side
    const cover2 = await passHandover(page, `${tag} r${round} second`);
    check(cover1 !== cover2, `${tag} r${round}: cover differs between the two setups`, `${cover1} / ${cover2}`);
    seq.push('handover');
    await page.waitForTimeout(400);
    await page.click('.scr.solid').catch(() => {});
    await phaseIs(page, 'setup');
    if (round === 2 && !reloadDone) {
      // second setup of round 2: place a unit, reload, resume
      const n = await placeUnits(page, 2);
      await page.waitForTimeout(400);
      const raw = await page.evaluate((k) => localStorage.getItem(k), SAVE_KEY);
      sawSave = raw !== null;
      check(sawSave, `${tag}: localStorage save exists mid-match`, raw ? `${raw.length} bytes` : 'null');
      await page.reload();
      await until(page, () => !!window.__game, null);
      await page.waitForSelector('button:has-text("Continue saved match")');
      await page.click('button:has-text("Continue saved match")');
      const ok = await phaseIs(page, 'handover');
      check(ok, `${tag}: reload resumes at handover`);
      const st = await page.evaluate(() => {
        const s = window.__game.getState();
        return { side: s.activeSide, round: s.round, placed: s.drafts[s.activeSide]?.placements.length ?? -1 };
      });
      check(st.side === second && st.round === 2, `${tag}: resumed at second player's cover (round 2)`, JSON.stringify(st));
      check(st.placed === n, `${tag}: draft kept after reload`, `${st.placed} vs ${n}`);
      check(/^Pass to/.test((await coverText(page)) ?? ''), `${tag}: cover shown after reload`);
      await noNet(page, `${tag} after reload`);
      reloadDone = true;
      await page.waitForTimeout(400);
      await page.click('.scr.solid').catch(() => {});
      check(await phaseIs(page, 'setup'), `${tag}: setup resumes after cover`);
      const left = await page.evaluate(() => {
        const s = window.__game.getState();
        return s.drafts[s.activeSide].placements.length;
      });
      check(left === n, `${tag}: draft still there in setup`, `${left}`);
    } else {
      await playSetup2(page, tag, round, second);
    }
    if (round === 1) await shot(page, 'setup-B', tag);
    seq.push('setup');
    await page.evaluate(() => window.__game.dispatch({ type: 'ready' }));

    // battle
    check(await phaseIs(page, 'battleReady'), `${tag} r${round}: battleReady`);
    seq.push('battleReady');
    if (!(await phaseIs(page, 'battle', 6000))) await page.evaluate(() => window.__game.dispatch({ type: 'startBattle' }));
    check(await phaseIs(page, 'battle'), `${tag} r${round}: battle`);
    seq.push('battle');
    await page.waitForTimeout(2000);
    if (round === 1) await shot(page, 'replay', tag);
    const skip = page.locator('button[data-id="skip"]');
    if (await skip.isVisible().catch(() => false)) await skip.click();
    else {
      info(`${tag} r${round}: Skip button not visible, dispatching battleDone`);
      await page.evaluate(() => window.__game.dispatch({ type: 'battleDone' }));
    }
    if (!(await phaseIs(page, 'results', 20000))) await page.evaluate(() => window.__game.dispatch({ type: 'battleDone' }));
    check(await phaseIs(page, 'results'), `${tag} r${round}: results`);
    seq.push('results');
    await page.waitForTimeout(500);
    const btnText = await page.evaluate(() => [...document.querySelectorAll('.scr button')].map((b) => b.textContent));
    check(btnText.some((t) => /Next round|See match result/.test(t)), `${tag} r${round}: results screen has next button`, btnText.join('|'));
    if (round === 1) await shot(page, 'results', tag);
    await noNet(page, `${tag} r${round} results`);
    info(`${tag} r${round} phases`, seq.join(' > '));
    await page.locator('button:has-text("Next round"), button:has-text("See match result")').first().click();
    const nextPhase = await until(page, () => ['handover', 'matchEnd'].includes(window.__game.getState()?.phase), null);
    check(nextPhase, `${tag} r${round}: after results goes to handover or matchEnd`);
    if ((await phase(page)) === 'matchEnd') {
      ended = true;
      break;
    }
  }
  check(ended, `${tag}: match ended within ${MAX_ROUNDS} rounds`, `rounds=${round}`);
  check(reloadDone, `${tag}: reload test ran (match reached round 2)`);
  await page.waitForTimeout(600);
  const endShown = await page.evaluate(() => [...document.querySelectorAll('.scr button')].map((b) => b.textContent));
  check(endShown.includes('Back to title') && endShown.includes('Rematch'), `${tag}: match end screen shown`, endShown.join('|'));
  await shot(page, 'matchEnd', tag);
  await noNet(page, `${tag} matchEnd`);
  await page.click('button:has-text("Back to title")');
  check(await until(page, () => !!document.querySelector('[data-net="host"]'), null), `${tag}: Back to title shows title`);
  const saveGone = await page.evaluate((k) => localStorage.getItem(k), SAVE_KEY);
  check(saveGone === null, `${tag}: save cleared after Back to title`);
  await noNet(page, `${tag} title`);
  await ctx.close();
}

/** Second player's setup (cover already pressed). */
async function playSetup2(page, tag, round, side) {
  const ok = await phaseIs(page, 'setup');
  check(ok, `${tag} r${round}: setup phase (${side})`);
  const sideNow = await page.evaluate(() => window.__game.getState().activeSide);
  check(sideNow === side, `${tag} r${round}: active side is ${side}`, sideNow);
  const n = await placeUnits(page, 3);
  check(n >= 1, `${tag} r${round}: ${side} placed units`, `${n}`);
}

// ---- main ---------------------------------------------------------------------------------------

const outDir = mkdtempSync(join(tmpdir(), 'hotseat-dist-'));
let server;
let browser;
try {
  console.log('Building production bundle...');
  await build({ root, logLevel: 'warn', build: { outDir, emptyOutDir: true } });
  server = await preview({ root, logLevel: 'warn', build: { outDir }, preview: { port: 0, host: '127.0.0.1' } });
  const origin = server.resolvedUrls.local[0];
  info('serving production build', origin);
  browser = await chromium.launch();
  for (const [w, h] of [[1366, 768], [1920, 1080]]) await playMatch(browser, origin, w, h);
} catch (e) {
  check(false, 'script crashed', String(e?.stack ?? e).slice(0, 800));
} finally {
  await browser?.close().catch(() => {});
  await new Promise((r) => (server ? server.httpServer.close(() => r()) : r()));
  rmSync(outDir, { recursive: true, force: true });
}
console.log(`\nScreenshots (${shotList.length}): ${shotList.join(', ')}`);
console.log(`Time: ${((Date.now() - t0) / 1000).toFixed(1)} s`);
console.log(failed ? 'FAIL' : 'PASS');
process.exit(failed ? 1 : 0);
