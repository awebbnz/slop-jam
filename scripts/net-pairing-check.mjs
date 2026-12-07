// Two browser contexts pair through the real wizard (DOM hooks only), exchange text over the
// WebRTC data channel, and the screens are screenshot at two window sizes.
// Run: node scripts/net-pairing-check.mjs
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
const { chromium } = createRequire(import.meta.url)('playwright');

const root = fileURLToPath(new URL('..', import.meta.url));
const shots = fileURLToPath(new URL('../screenshots/net/', import.meta.url));
mkdirSync(shots, { recursive: true });

let failed = false;
const check = (ok, label, extra = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}: ${label}${extra ? ` (${extra})` : ''}`);
  if (!ok) failed = true;
};

/** Builds the harness in a page: window.__net = { screens, link, state }. */
async function setup(page, role) {
  await page.evaluate(async (role) => {
    const transport = await import('/src/net/transport.ts');
    const { createNetScreens } = await import('/src/ui/net-screens.ts');
    const qr = await import('/src/ui/qr.ts');
    document.body.style.cssText = 'margin:0;height:100vh;position:relative;background:#3b6b3a;overflow:hidden';
    const screens = createNetScreens(document.body);
    const state = { opened: false, closed: 0, msgs: [], link: null, names: [] };
    const handlers = {
      onOpen: () => { state.opened = true; },
      onMessage: (t) => state.msgs.push(t),
      onClose: () => { state.closed++; },
    };
    window.__net = { screens, state, qr, transport };
    screens.showPairing(
      { role, name: role === 'host' ? 'Hanna' : 'Gus', offerCode: null, resume: false, joinUrlBase: `${location.origin}/#j=`.replace('/#j=', '/') + '#j=' },
      {
        createOffer: async () => {
          const l = await transport.createHostLink(handlers);
          state.link = l;
          return l.code;
        },
        acceptAnswer: async (code) => { await state.link.acceptAnswer(code); },
        acceptOffer: async (code) => {
          const l = await transport.createGuestLink(code, handlers);
          state.link = l;
          return l.code;
        },
        onName: (n) => state.names.push(n),
        onCancel: () => { state.cancelled = true; },
      },
    );
  }, role);
}

const readCode = (page) =>
  page.waitForFunction(() => document.querySelector('[data-net="code"]')?.value?.length > 20, null, { timeout: 15000 })
    .then(() => page.inputValue('[data-net="code"]'));

let server;
let browser;
try {
  server = await createServer({ root, logLevel: 'error', server: { port: 0, host: '127.0.0.1' } });
  await server.listen();
  const origin = server.resolvedUrls.local[0];
  browser = await chromium.launch();
  const mk = async (w, h) => {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => check(false, 'page error', String(e)));
    await page.goto(origin);
    return page;
  };

  for (const [w, h] of [[1366, 768], [1920, 1080]]) {
    const tag = `${w}x${h}`;
    const host = await mk(w, h);
    const guest = await mk(w, h);
    await setup(host, 'host');
    await setup(guest, 'guest');

    const offer = await readCode(host);
    check(offer.length > 20 && offer.length < 200, `${tag}: host code shown`, `${offer.length} chars`);
    await host.waitForSelector('.nscr .qrbox canvas');
    await host.screenshot({ path: `${shots}host-wizard-${tag}.png` });

    // Layout: nothing overflows the panel or the window.
    const lay = await host.evaluate(() => {
      const p = document.querySelector('.nscr .wiz').getBoundingClientRect();
      return { top: p.top, bottom: p.bottom, w: p.width, vh: innerHeight, sw: document.querySelector('.nscr .wiz').scrollHeight, ch: document.querySelector('.nscr .wiz').clientHeight };
    });
    check(lay.top >= 0 && lay.bottom <= lay.vh && lay.sw <= lay.ch + 1 && lay.w <= 761, `${tag}: host wizard fits`, JSON.stringify(lay));

    // Encoder and decoder agree.
    const qrOk = await host.evaluate(async () => {
      const link = document.querySelector('[data-net="code"]').value;
      const text = `${location.origin}/#j=${link}`;
      const canvas = await window.__net.qr.drawQr(text, 244);
      const ctx = canvas.getContext('2d');
      const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const back = await window.__net.qr.decodeQrPixels(img.data, canvas.width, canvas.height);
      return { ok: back === text, size: canvas.width };
    });
    check(qrOk.ok, `${tag}: drawQr then decodeQrPixels returns the link`, `canvas ${qrOk.size}px`);

    // Guest: paste the whole join link (checks link normalisation too).
    await guest.fill('[data-net="paste"]', `  ${origin}#j=${offer}  `);
    await guest.press('[data-net="paste"]', 'Enter');
    const answer = await readCode(guest);
    check(answer.length > 20, `${tag}: guest answer shown`, `${answer.length} chars`);
    await guest.waitForSelector('.nscr .qrbox canvas');
    await guest.screenshot({ path: `${shots}guest-wizard-step2-${tag}.png` });

    await host.fill('[data-net="paste"]', answer);
    await host.click('[data-net="go"]');
    const opened = (p) => p.waitForFunction(() => window.__net.state.opened, null, { timeout: 20000 }).then(() => true, () => false);
    const [ho, go] = await Promise.all([opened(host), opened(guest)]);
    check(ho && go, `${tag}: both links open`);

    if (ho && go) {
      await host.evaluate(() => window.__net.state.link.send('hello from host'));
      await guest.evaluate(() => window.__net.state.link.send('hello from guest'));
      await Promise.all([
        host.waitForFunction(() => window.__net.state.msgs.includes('hello from guest'), null, { timeout: 5000 }).catch(() => {}),
        guest.waitForFunction(() => window.__net.state.msgs.includes('hello from host'), null, { timeout: 5000 }).catch(() => {}),
      ]);
      const hm = await host.evaluate(() => window.__net.state.msgs);
      const gm = await guest.evaluate(() => window.__net.state.msgs);
      check(hm.includes('hello from guest'), `${tag}: host received guest message`);
      check(gm.includes('hello from host'), `${tag}: guest received host message`);

      // onClose: fires once for the remote side, never for a local close.
      await host.evaluate(() => window.__net.state.link.close());
      await guest.waitForFunction(() => window.__net.state.closed > 0, null, { timeout: 10000 }).catch(() => {});
      await host.waitForTimeout(300);
      const hc = await host.evaluate(() => window.__net.state.closed);
      const gc = await guest.evaluate(() => window.__net.state.closed);
      check(hc === 0, `${tag}: no onClose after a local close()`, `host ${hc}`);
      check(gc === 1, `${tag}: onClose exactly once on the remote side`, `guest ${gc}`);
    }

    // A bad code shows its error and the wizard stays usable.
    const host2 = await mk(w, h);
    await setup(host2, 'host');
    await readCode(host2);
    await host2.fill('[data-net="paste"]', 'not-a-code');
    await host2.click('[data-net="go"]');
    await host2.waitForFunction(() => document.querySelector('[data-net="status"]').classList.contains('err'), null, { timeout: 5000 }).catch(() => {});
    const st = await host2.textContent('[data-net="status"]');
    check(st.length > 0 && st !== 'Connecting...', `${tag}: bad code gives an error`, st);

    // Waiting card, notice, chip.
    await host.evaluate(() => {
      const s = window.__net.screens;
      s.hide();
      s.setChip({ text: 'Connected to Gus', state: 'ok' });
      s.showWaiting('Waiting for Gus', 'They are still setting up');
    });
    await host.screenshot({ path: `${shots}waiting-${tag}.png` });
    await host.evaluate(() => {
      const s = window.__net.screens;
      s.setChip({ text: 'Connection lost', state: 'down' });
      s.showNotice('Connection lost', 'The other device went away.\nYou can try to reconnect.', [
        { label: 'Reconnect', primary: true, onClick() {} },
        { label: 'Leave match', onClick() {} },
      ]);
    });
    await host.screenshot({ path: `${shots}notice-${tag}.png` });
    const chip = await host.evaluate(() => {
      const c = document.querySelector('[data-net="chip"]');
      const cs = getComputedStyle(c);
      return { top: c.getBoundingClientRect().top, pe: cs.pointerEvents, z: cs.zIndex };
    });
    check(Math.round(chip.top) === 78 && chip.pe === 'none' && Number(chip.z) > 60, `${tag}: chip placement`, JSON.stringify(chip));
    await host.evaluate(() => { window.__net.screens.hide(); });
    check(await host.evaluate(() => !window.__net.screens.visible && document.querySelector('.nscr:not(.nscr-chip)') === null), `${tag}: hide removes the screen`);
    await host.evaluate(() => window.__net.screens.dispose());
    check(await host.evaluate(() => document.querySelector('.nscr, .nscr-chip') === null), `${tag}: dispose removes everything`);

    for (const p of [host, guest, host2]) await p.context().close();
  }
} catch (e) {
  console.log(`FAIL: ${e instanceof Error ? e.stack : e}`);
  failed = true;
} finally {
  await browser?.close();
  await server?.close();
}
console.log(failed ? 'FAIL' : 'PASS');
process.exit(failed ? 1 : 0);
