// End-to-end test of two-device (WebRTC) mode in the real app: two Chromium pages pair through the
// title buttons and the pairing wizard, play a whole match, rematch, survive reloads, and report
// the lost connection. Only DOM hooks and window.__game are used.
// Run: node scripts/net-e2e.mjs [--timer]   (--timer also runs the 60 s setup-timer check)
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
const { chromium } = createRequire(import.meta.url)('playwright');

const root = fileURLToPath(new URL('..', import.meta.url));
const shots = fileURLToPath(new URL('../screenshots/net/', import.meta.url));
mkdirSync(shots, { recursive: true });
const WITH_TIMER = process.argv.includes('--timer');
const MAX_ROUNDS = 12;
const T_LINK = 30000;
const t0 = Date.now();

let failed = false;
const check = (ok, label, extra = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}: ${label}${extra ? ` (${extra})` : ''}`);
  if (!ok) failed = true;
};
const info = (label, extra = '') => console.log(`INFO: ${label}${extra ? ` (${extra})` : ''}`);

// ---- page helpers -----------------------------------------------------------------------------

let origin;
let browser;
const contexts = [];

/** A fresh browser context + page (own sessionStorage), error listeners attached. */
async function mk(w, h, name, url = origin) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.__name = name;
  page.__closing = false;
  page.on('pageerror', (e) => check(false, `page error on ${name}`, String(e)));
  page.on('console', (m) => {
    if (m.type() !== 'error' || page.__closing) return;
    const t = m.text();
    if (t.includes('GPU stall due to ReadPixels')) return;
    check(false, `console error on ${name}`, t.slice(0, 300));
  });
  await page.goto(url);
  return page;
}

/** Wait until `fn` (run in the page, `arg` passed in) returns truthy. Returns false on timeout. */
const until = (page, fn, arg, timeout = T_LINK) => page.waitForFunction(fn, arg, { timeout, polling: 100 }).then(() => true, () => false);

const readCode = (page) =>
  page.waitForFunction(() => document.querySelector('[data-net="code"]')?.value?.length > 20, null, { timeout: 15000 })
    .then(() => page.inputValue('[data-net="code"]'));

/** The session + match view of this device. */
const snap = (page) =>
  page.evaluate(() => {
    const g = window.__game;
    const n = g.net();
    const s = g.getState();
    const m = n?.match ?? null;
    return {
      link: n?.link ?? null,
      error: n?.error ?? null,
      stage: m?.stage ?? null,
      matchId: m?.matchId ?? null,
      round: m?.base?.round ?? null,
      desync: m?.desync ?? null,
      winner: m?.base?.lastRound?.winner ?? null,
      phase: s?.phase ?? null,
      placed: s?.activeSide && s.drafts?.[s.activeSide] ? s.drafts[s.activeSide].placements.length : null,
    };
  });

const hashOf = (page) =>
  page.evaluate(async () => {
    const { stateHash } = await import('/src/net/protocol.ts');
    const m = window.__game.net()?.match;
    return m ? stateHash(m.base) : null;
  });

async function hashes(a, b) {
  const [x, y] = await Promise.all([hashOf(a), hashOf(b)]);
  return { x, y, same: x !== null && x === y };
}

/** Both pages at link up, stage `stage` (and round `round` if given), local phase matching. */
function waitStage(pages, stage, round = null, timeout = T_LINK) {
  return Promise.all(
    pages.map((p) =>
      until(
        p,
        ({ stage, round }) => {
          const g = window.__game;
          const n = g.net();
          const m = n?.match;
          if (!m || n.link !== 'up' || m.stage !== stage) return false;
          if (round !== null && m.base.round !== round) return false;
          const ph = g.getState()?.phase;
          return stage === 'setup' ? ph === 'setup' : stage === 'battle' ? ph === 'battleReady' || ph === 'battle' || ph === 'results' : ph === 'matchEnd';
        },
        { stage, round },
        timeout,
      ),
    ),
  ).then((r) => r.every(Boolean));
}

const shot = (page, name, tag) => page.screenshot({ path: `${shots}${name}-${tag}.png` });

// ---- pairing ------------------------------------------------------------------------------------

/** Host wizard -> guest wizard -> host connects. Pages must be showing the wizards' entry points. */
async function wizard(host, guest, tag, { shotsOn = false, guestPasteLink = false } = {}) {
  const offer = await readCode(host);
  if (shotsOn) {
    await host.waitForSelector('.nscr .qrbox canvas');
    await shot(host, 'host-wizard', tag);
  }
  await guest.fill('[data-net="paste"]', guestPasteLink ? `${origin}#j=${offer}` : offer);
  await guest.press('[data-net="paste"]', 'Enter');
  const answer = await readCode(guest);
  if (shotsOn) {
    await guest.waitForSelector('.nscr .qrbox canvas');
    await shot(guest, 'guest-wizard', tag);
  }
  await host.fill('[data-net="paste"]', answer);
  await host.click('[data-net="go"]');
  return offer;
}

/**
 * Fresh pairing through the real title buttons. Returns { host, guest }.
 * opts.timerIndex: index into the timer choices to click on the host's title.
 */
async function pair(w, h, tag, { shotsOn = false, timerIndex = null, label = '' } = {}) {
  const host = await mk(w, h, `host${label}`);
  const guest = await mk(w, h, `guest${label}`);
  await Promise.all([host.waitForSelector('[data-net="host"]'), guest.waitForSelector('[data-net="join"]')]);
  if (shotsOn) await shot(host, 'title', tag);
  if (timerIndex !== null) await host.locator('.seg button').nth(timerIndex).click();
  await host.click('[data-net="host"]');
  await guest.click('[data-net="join"]');
  await wizard(host, guest, tag, { shotsOn, guestPasteLink: true });
  return { host, guest };
}

/** Re-pair after a reload or a drop. `hostPage` / `guestPage` must be at the point described below. */
async function repair(hostPage, guestPage, tag, { shotsOn = false } = {}) {
  for (const p of [hostPage, guestPage]) {
    // A page that was reloaded shows the title (resume); a page that lost the link shows the notice.
    const which = await Promise.race([
      p.waitForSelector('[data-net="host"]', { timeout: 25000 }).then(() => 'title'),
      p.waitForSelector('[data-net="notice"]', { timeout: 25000 }).then(() => 'notice'),
    ]).catch(() => 'none');
    p.__entry = which;
  }
  for (const p of [hostPage, guestPage]) {
    const isHost = p === hostPage;
    if (p.__entry === 'title') await p.click(isHost ? '[data-net="host"]' : '[data-net="join"]');
    else if (p.__entry === 'notice') {
      if (shotsOn) await shot(p, 'connection-lost', tag);
      await p.locator('[data-net="notice"] button', { hasText: 'Pair again' }).click();
    } else throw new Error(`${p.__name}: neither the title nor the notice appeared`);
  }
  await wizard(hostPage, guestPage, tag);
}

// ---- playing ------------------------------------------------------------------------------------

/** Place cheap units until this device's draft holds `want` placements (garage units first). */
async function placeUnits(page, want) {
  return page.evaluate((want) => {
    const g = window.__game;
    const s0 = g.getState();
    const side = s0.activeSide;
    const placed = () => g.getState().drafts[side].placements.length;
    const baseY = side === 'A' ? 4 : 42;
    const dy = side === 'A' ? 4 : -4;
    const nextSpot = () => {
      const i = placed();
      return [6 + 8 * (i % 6), baseY + dy * Math.floor(i / 6)];
    };
    const tryKey = (key) => {
      const before = placed();
      for (let attempt = 0; attempt < 2 && placed() === before; attempt++) {
        g.selectCard(key); // a second try also covers the card being toggled off
        const [x, y] = nextSpot();
        g.clickTile(x, y);
      }
      return placed() > before;
    };
    const player = g.getState().players[side];
    for (const u of player.garage) {
      if (placed() >= want) break;
      const dep = g.getState().drafts[side].placements.some((p) => p.unitId === u.id);
      if (!dep) tryKey(`g:${u.id}`);
    }
    const kinds = ['zippy', 'pip', 'patch', 'shelly', 'bruno'];
    for (let i = 0; placed() < want && i < 10; i++) tryKey(`t:${kinds[i % kinds.length]}`);
    return placed();
  }, want);
}

/** Drive a page from battleReady to results using only the hooks. */
const toResults = (page, timeout = 30000) =>
  until(
    page,
    () => {
      const g = window.__game;
      const p = g.getState()?.phase;
      if (p === 'battleReady') g.dispatch({ type: 'startBattle' });
      else if (p === 'battle') g.dispatch({ type: 'battleDone' });
      return g.getState()?.phase === 'results';
    },
    null,
    timeout,
  );

const press = (page, type) => page.evaluate((type) => window.__game.dispatch({ type }), type);

/**
 * Setup both sides and press ready (`first` readies first). Waits for stage battle on both.
 * hooks.onOneReady(firstPage, secondPage) runs while only the first side is ready.
 */
async function setupAndResolve(host, guest, label, { first = 'host', want = 3, onOneReady = null } = {}) {
  const [hs, gs] = await Promise.all([snap(host), snap(guest)]);
  const round = hs.round;
  const [hp, gp] = await Promise.all([placeUnits(host, want), placeUnits(guest, want)]);
  check(hp >= 1 && gp >= 1, `${label}: units placed on both`, `host ${hp}, guest ${gp}`);
  const [a, b] = first === 'host' ? [host, guest] : [guest, host];
  await press(a, 'ready');
  const waitCard = await a.waitForSelector('[data-net="waiting"]', { timeout: 5000 }).then(() => true, () => false);
  check(waitCard, `${label}: ${a.__name} shows the waiting card after Ready`);
  if (onOneReady) await onOneReady(a, b);
  await press(b, 'ready');
  const ok = await waitStage([host, guest], 'battle', round);
  check(ok, `${label}: both reach stage battle`, ok ? `${a.__name} readied first` : JSON.stringify([await snap(host), await snap(guest)]));
  return { ok, round, gs };
}

async function compareBattle(host, guest, label) {
  const h = await hashes(host, guest);
  const [hs, gs] = await Promise.all([snap(host), snap(guest)]);
  check(h.same, `${label}: identical state hash after the battle`, h.same ? h.x.slice(0, 12) : `${h.x} vs ${h.y}`);
  check(hs.winner === gs.winner, `${label}: same lastRound.winner`, `host ${hs.winner}, guest ${gs.winner}`);
  check(hs.desync === null && gs.desync === null, `${label}: no desync`, JSON.stringify([hs.desync, gs.desync]));
}

/** Results on both -> nextRound on both (`first` presses first). Returns true when both advanced. */
async function advance(host, guest, label, round, { first = 'host', onOneNext = null } = {}) {
  const r = await Promise.all([toResults(host), toResults(guest)]);
  check(r[0] && r[1], `${label}: both reach the results`, `host ${r[0]}, guest ${r[1]}`);
  const [a, b] = first === 'host' ? [host, guest] : [guest, host];
  await press(a, 'nextRound');
  if (onOneNext) {
    await a.waitForSelector('[data-net="waiting"]', { timeout: 5000 }).catch(() => {});
    await onOneNext(a, b);
  }
  await press(b, 'nextRound');
  const next = await Promise.all(
    [host, guest].map((p) =>
      until(p, (round) => {
        const m = window.__game.net()?.match;
        return !!m && m.stage !== 'battle' && (m.stage === 'ended' || m.base.round > round);
      }, round),
    ),
  );
  const ok = next[0] && next[1];
  const [hs, gs] = await Promise.all([snap(host), snap(guest)]);
  check(ok && hs.stage === gs.stage, `${label}: both move on after next`, `${hs.stage}/${hs.round} and ${gs.stage}/${gs.round}`);
  return ok ? hs.stage : null;
}

/** One whole round from setup to the next stage; returns the new stage (or null on failure). */
async function playRound(host, guest, label, opts = {}) {
  const r = await setupAndResolve(host, guest, label, opts);
  if (!r.ok) return null;
  await compareBattle(host, guest, label);
  const stage = await advance(host, guest, label, r.round, { first: opts.nextFirst ?? opts.first ?? 'host', onOneNext: opts.onOneNext });
  if (stage === 'setup') {
    const same = (await hashes(host, guest)).same;
    check(same, `${label}: next setup starts with equal hashes`);
  }
  return stage;
}

// ---- measurements ------------------------------------------------------------------------------

const rectOf = (page, sel) =>
  page.evaluate((sel) => {
    const e = document.querySelector(sel);
    if (!e) return null;
    const r = e.getBoundingClientRect();
    return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), r: Math.round(r.right), b: Math.round(r.bottom) };
  }, sel);

const overlaps = (a, b) => !!a && !!b && a.x < b.r && b.x < a.r && a.y < b.b && b.y < a.b;

async function measureChip(page, sel, what, tag) {
  const chip = await rectOf(page, '[data-net="chip"]');
  const other = await rectOf(page, sel);
  const o = overlaps(chip, other);
  info(`${tag}: chip vs ${what}`, `chip ${JSON.stringify(chip)}, ${what} ${JSON.stringify(other)}, overlap: ${o}`);
  check(chip !== null && other !== null, `${tag}: chip and ${what} both measurable`);
  check(!o, `${tag}: chip clear of the ${what}`);
  return o;
}

// ---- main ---------------------------------------------------------------------------------------

let server;
try {
  server = await createServer({ root, logLevel: 'error', server: { port: 0, host: '127.0.0.1' } });
  await server.listen();
  origin = server.resolvedUrls.local[0];
  browser = await chromium.launch();

  // ================= 1920 x 1080: pairing, one round, screenshots only =================
  {
    const tag = '1920x1080';
    const { host, guest } = await pair(1920, 1080, tag, { shotsOn: true, label: '-1080' });
    const up = await waitStage([host, guest], 'setup', 1);
    check(up, `${tag}: paired, stage setup round 1`);
    if (up) {
      const [hs, gs] = await Promise.all([snap(host), snap(guest)]);
      check(hs.matchId === gs.matchId && (await hashes(host, guest)).same, `${tag}: same matchId and base hash`);
      await Promise.all([placeUnits(host, 3), placeUnits(guest, 3)]);
      await shot(host, 'chip-setup', tag);
      await measureChip(host, '.shud .top', 'setup top bar', tag);
      await press(host, 'ready');
      await host.waitForSelector('[data-net="waiting"]');
      await shot(host, 'waiting-setup', tag);
      await guest.waitForFunction(() => document.querySelector('[data-net="chip"] .txt')?.textContent?.includes('ready'), null, { timeout: 5000 }).catch(() => {});
      await shot(guest, 'chip-peer-ready', tag);
      await press(guest, 'ready');
      check(await waitStage([host, guest], 'battle', 1), `${tag}: both reach stage battle`);
      await press(host, 'startBattle');
      await host.waitForTimeout(2000);
      await shot(host, 'chip-replay', tag);
      await measureChip(host, '.rhud .score', 'replay scoreboard', tag);
      const r = await Promise.all([toResults(host), toResults(guest)]);
      check(r[0] && r[1], `${tag}: both reach the results`);
      await press(host, 'nextRound');
      await host.waitForSelector('[data-net="waiting"]', { timeout: 5000 }).catch(() => {});
      await shot(host, 'waiting-results', tag);
      // Close the guest to get the notice on the host at this size.
      guest.__closing = true;
      await guest.close();
      const lost = await until(host, () => /Connection lost/.test(document.querySelector('[data-net="notice"]')?.textContent ?? ''), null, 25000);
      check(lost, `${tag}: host shows Connection lost after the guest closed`);
      if (lost) await shot(host, 'connection-lost', tag);
    }
    await host.context().close();
    await guest.context().close().catch(() => {});
  }

  // ================= 1366 x 768: the full suite =================
  const W = 1366, H = 768, tag = '1366x768';
  let { host, guest } = await pair(W, H, tag, { shotsOn: true });

  // ---- 1. pairing
  {
    const up = await waitStage([host, guest], 'setup', 1);
    const [hs, gs] = await Promise.all([snap(host), snap(guest)]);
    const hh = await hashes(host, guest);
    check(up && hs.link === 'up' && gs.link === 'up', `1 pairing: both links up, stage setup, round 1`, JSON.stringify([hs, gs]));
    check(hs.matchId !== null && hs.matchId === gs.matchId, `1 pairing: same matchId`, hs.matchId);
    check(hh.same, `1 pairing: same base state hash`, hh.x?.slice(0, 12));
    const sides = await Promise.all([host, guest].map((p) => p.evaluate(() => window.__game.getState().activeSide)));
    check(sides[0] === 'A' && sides[1] === 'B', `1 pairing: host is side A, guest is side B`, sides.join(','));
  }

  // ---- 2. a whole match
  let oldMatch;
  {
    const shotAtRound = 1;
    oldMatch = (await snap(host)).matchId;
    let stage = 'setup';
    let n = 0;
    while (stage === 'setup' && n < MAX_ROUNDS) {
      n++;
      const first = n % 2 === 1 ? 'host' : 'guest';
      const opts = { first, want: n === 1 ? 3 : 4, nextFirst: n % 2 === 1 ? 'guest' : 'host' };
      if (n === shotAtRound) {
        // Chip while setup is in progress and one side is ready; waiting card over setup / results.
        opts.onOneReady = async (a, b) => {
          await shot(a, 'waiting-setup', tag);
          await b.waitForFunction(() => document.querySelector('[data-net="chip"] .txt')?.textContent?.includes('ready'), null, { timeout: 5000 }).catch(() => {});
          await shot(b, 'chip-peer-ready', tag);
        };
        opts.onOneNext = async (a) => shot(a, 'waiting-results', tag);
        await shot(host, 'chip-setup', tag);
        await measureChip(host, '.shud .top', 'setup top bar', tag);
      }
      stage = await playRound(host, guest, `2 round ${n}`, opts);
      if (stage === null) break;
    }
    check(stage === 'ended', `2 match: ended within ${MAX_ROUNDS} rounds`, `${n} rounds, last stage ${stage}`);
    if (stage === 'ended') {
      const [hs, gs] = await Promise.all([snap(host), snap(guest)]);
      check(hs.phase === 'matchEnd' && gs.phase === 'matchEnd', `2 match: both show the match end`, `${hs.phase}/${gs.phase}`);
      check((await hashes(host, guest)).same, `2 match: equal hash at the end`);
    }
  }

  // Replay chip and its bounding boxes in the second match round (shot taken below), then ---- 3. rematch
  {
    const clickRematch = (p) => p.locator('button', { hasText: 'Rematch' }).click();
    await clickRematch(guest);
    await guest.waitForSelector('[data-net="waiting"]', { timeout: 5000 }).catch(() => {});
    await clickRematch(host);
    const ok = await waitStage([host, guest], 'setup', 1);
    const [hs, gs] = await Promise.all([snap(host), snap(guest)]);
    check(ok && hs.matchId === gs.matchId && hs.matchId !== oldMatch && hs.round === 1 && gs.round === 1, `3 rematch: new match, round 1, setup on both`, `${oldMatch} -> ${hs.matchId}/${gs.matchId}`);
    check((await hashes(host, guest)).same, `3 rematch: equal base hash`);
  }

  // ---- 4. reload mid-setup (guest)
  {
    const placedG = await placeUnits(guest, 1);
    check(placedG === 1, `4 reload mid-setup: guest placed a unit`, String(placedG));
    const placedH = await placeUnits(host, 1);
    check(placedH === 1, `4 reload mid-setup: host placed a unit`, String(placedH));
    await guest.waitForTimeout(300); // let the snapshot save
    await guest.reload();
    await repair(host, guest, tag, { shotsOn: true });
    const ok = await waitStage([host, guest], 'setup', 1);
    const hh = await hashes(host, guest);
    const [hs, gs] = await Promise.all([snap(host), snap(guest)]);
    check(ok && hh.same && hs.matchId === gs.matchId, `4 reload mid-setup: re-paired, setup round 1, equal hashes`, JSON.stringify([hs, gs]));
    check(gs.placed === 1, `4 reload mid-setup: the guest's placed unit survived the reload`, `placed ${gs.placed}`);
    check(hs.placed === 1, `4 reload mid-setup: the host's placed unit survived "Pair again"`, `placed ${hs.placed}`);
    if (!ok) {
      // Diagnose, then recover by reloading the host too so that the remaining checks can run.
      const hostNull = await host.evaluate(() => window.__game.getState() === null);
      info('4 diagnosis', `host getState() is ${hostNull ? 'null (the host never rebuilt its local match after re-pairing: app.ts netSync skips the derive because netKey and netBase are unchanged while startNet set match = null)' : 'not null'}`);
      await host.reload();
      await repair(host, guest, tag);
      info('4 recovered by reloading the host', String(await waitStage([host, guest], 'setup', 1)));
    }
    const stage = await playRound(host, guest, '4 reload mid-setup: finish round 1', { first: 'guest', want: 3 });
    check(stage === 'setup', `4 reload mid-setup: round finished, round 2 setup`, String(stage));
  }

  // ---- 5. reload at the results (host)
  {
    const r = await setupAndResolve(host, guest, '5 reload at results', { first: 'host', want: 3 });
    if (r.ok) {
      const res = await Promise.all([toResults(host), toResults(guest)]);
      check(res[0] && res[1], `5 reload at results: both in phase results`);
      await host.reload();
      await repair(host, guest, tag);
      const ok = await waitStage([host, guest], 'battle', r.round);
      const hh = await hashes(host, guest);
      const [hs, gs] = await Promise.all([snap(host), snap(guest)]);
      check(ok && hh.same, `5 reload at results: re-paired, both at stage battle, equal hashes`, JSON.stringify([hs, gs]));
      const stage = await advance(host, guest, '5 reload at results', r.round, { first: 'guest' });
      check(stage === 'setup' || stage === 'ended', `5 reload at results: next round reached`, String(stage));
      if (stage === 'setup') {
        check((await hashes(host, guest)).same, `5 reload at results: equal hashes in the next setup`);
        const st = await playRound(host, guest, '5 reload at results: next round', { first: 'host', want: 3 });
        check(st === 'setup' || st === 'ended', `5 reload at results: the next round completes`, String(st));
      }
    }
  }

  // ---- replay shot / chip bbox in the current setup (a round of the rematch)
  {
    const s = await snap(host);
    if (s.stage === 'setup') {
      const r = await setupAndResolve(host, guest, 'replay shot', { first: 'guest', want: 3 });
      if (r.ok) {
        await press(host, 'startBattle');
        await press(guest, 'startBattle');
        await host.waitForTimeout(2000);
        await shot(host, 'chip-replay', tag);
        await measureChip(host, '.rhud .score', 'replay scoreboard', tag);
        await advance(host, guest, 'replay shot', r.round, { first: 'host' });
      }
    } else info('replay chip shot skipped', `stage ${s.stage}`);
  }

  // ---- 6. closing the guest's page
  {
    const t = Date.now();
    guest.__closing = true;
    await guest.close();
    const lost = await until(host, () => /Connection lost/.test(document.querySelector('[data-net="notice"]')?.textContent ?? ''), null, 20000);
    check(lost, `6 guest closed: host shows "Connection lost" within 20 s`, `${Date.now() - t} ms`);
    if (lost) await shot(host, 'connection-lost', tag);
    const chip = await host.evaluate(() => document.querySelector('[data-net="chip"]')?.textContent ?? null);
    info('6 chip text after loss', String(chip));
  }
  await host.context().close();
  await guest.context().close().catch(() => {});

  // ---- 7. setup timer
  if (!WITH_TIMER) console.log('SKIP: 7 setup timer (pass --timer to run the 60 s check)');
  else {
    const p = await pair(W, H, tag, { timerIndex: 1, label: '-timer' });
    const ok = await waitStage([p.host, p.guest], 'setup', 1);
    const secs = await p.host.evaluate(() => window.__game.getState().settings.setupSeconds);
    check(ok && secs === 60, `7 timer: match starts with a 60 s setup timer`, `setupSeconds ${secs}`);
    const t = Date.now();
    await Promise.all([placeUnits(p.host, 2), placeUnits(p.guest, 2)]);
    const resolved = await waitStage([p.host, p.guest], 'battle', 1, 90000);
    check(resolved, `7 timer: both sides auto-ready when the timer runs out`, `${Math.round((Date.now() - t) / 1000)} s`);
    if (resolved) await compareBattle(p.host, p.guest, '7 timer');
    await p.host.context().close();
    await p.guest.context().close();
  }

  // ---- 8. join link
  {
    const host2 = await mk(W, H, 'host-link');
    await host2.waitForSelector('[data-net="host"]');
    await host2.click('[data-net="host"]');
    const code = await readCode(host2);
    const guest2 = await mk(W, H, 'guest-link', `${origin}#j=${code}`);
    const answer = await readCode(guest2);
    check(answer.length > 20, `8 join link: guest wizard opened by #j= produces an answer code`, `${answer.length} chars`);
    await host2.fill('[data-net="paste"]', answer);
    await host2.click('[data-net="go"]');
    const ok = await waitStage([host2, guest2], 'setup', 1);
    check(ok && (await hashes(host2, guest2)).same, `8 join link: both reach stage setup with equal hashes`);
    const hash = await guest2.evaluate(() => location.hash);
    check(hash === '', `8 join link: the hash is removed from the guest's URL`, JSON.stringify(hash));
    await host2.context().close();
    await guest2.context().close();
  }
} catch (e) {
  console.log(`FAIL: ${e instanceof Error ? e.stack : e}`);
  failed = true;
} finally {
  await browser?.close().catch(() => {});
  await server?.close().catch(() => {});
}
// 9. page and console errors were reported as they happened (any such line is a FAIL above).
console.log(`INFO: run time ${Math.round((Date.now() - t0) / 1000)} s`);
console.log(failed ? 'FAIL' : 'PASS');
process.exit(failed ? 1 : 0);
