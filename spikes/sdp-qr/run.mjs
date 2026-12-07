// QR/SDP size spike (S9). Run: node spikes/sdp-qr/run.mjs [delaySeconds]
// Measures a LAN-only data-channel offer/answer in Chromium, three encodings, and checks that
// two pages connect through the compact code alone (optionally after a human-sized delay).
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const codecSrc = readFileSync(new URL('./codec.mjs', import.meta.url), 'utf8').replace(/^export /gm, '');
const delayS = Number(process.argv[2] ?? 0);

// QR byte-mode capacity per version (1..20) at error correction L and M.
const CAP_L = [17, 32, 53, 78, 106, 134, 154, 192, 230, 271, 321, 367, 425, 458, 520, 586, 644, 718, 792, 858];
const CAP_M = [14, 26, 42, 62, 84, 106, 122, 152, 180, 213, 251, 287, 331, 362, 412, 450, 504, 560, 624, 666];
const qr = (n) => `v${CAP_L.findIndex((c) => c >= n) + 1} at L, v${CAP_M.findIndex((c) => c >= n) + 1} at M`;

async function page(browser) {
  const ctx = await browser.newContext();
  const p = await ctx.newPage();
  await p.goto('about:blank');
  await p.addScriptTag({ content: codecSrc });
  await p.evaluate(() => {
    window.gather = (pc) => new Promise((res) => {
      if (pc.iceGatheringState === 'complete') return res();
      pc.addEventListener('icegatheringstatechange', () => pc.iceGatheringState === 'complete' && res());
      pc.addEventListener('icecandidate', (e) => { if (e.candidate) setTimeout(res, 300); else res(); });
      setTimeout(res, 3000);
    });
    window.deflate64 = async (text) => {
      const s = new Blob([text]).stream().pipeThrough(new CompressionStream('deflate-raw'));
      return toBase64Url(new Uint8Array(await new Response(s).arrayBuffer())).length;
    };
  });
  return p;
}

for (const [label, args] of [['default (mDNS names)', []], ['raw IPs (as after a camera permission)', ['--disable-features=WebRtcHideLocalIpsWithMdns']]]) {
  const browser = await chromium.launch({ args });
  const host = await page(browser);
  const guest = await page(browser);
  const t0 = Date.now();
  const offer = await host.evaluate(async () => {
    const pc = (window.pc = new RTCPeerConnection({ iceServers: [] }));
    window.states = [];
    pc.addEventListener('iceconnectionstatechange', () => window.states.push(pc.iceConnectionState));
    const ch = (window.ch = pc.createDataChannel('game', { ordered: true }));
    window.opened = new Promise((res) => (ch.onopen = res));
    window.got = new Promise((res) => (ch.onmessage = (e) => res(e.data)));
    await pc.setLocalDescription(await pc.createOffer());
    await gather(pc);
    const sdp = pc.localDescription.sdp;
    const info = parseSdp(sdp);
    return { sdp, code: encode('offer', info), deflated: await deflate64(sdp), n: info.candidates.length, addrs: info.candidates.map((c) => c.addr) };
  });
  const gatherMs = Date.now() - t0;
  const answer = await guest.evaluate(async (code) => {
    const pc = (window.pc = new RTCPeerConnection({ iceServers: [] }));
    window.states = [];
    pc.addEventListener('iceconnectionstatechange', () => window.states.push(pc.iceConnectionState));
    window.opened = new Promise((res) => (pc.ondatachannel = (e) => { window.ch = e.channel; e.channel.onopen = res; e.channel.onmessage = (m) => e.channel.send('echo:' + m.data); }));
    const d = decode(code);
    await pc.setRemoteDescription({ type: 'offer', sdp: buildSdp('offer', d.info) });
    await pc.setLocalDescription(await pc.createAnswer());
    await gather(pc);
    const sdp = pc.localDescription.sdp;
    return { sdp, code: encode('answer', parseSdp(sdp)), deflated: await deflate64(sdp) };
  }, offer.code);
  if (delayS > 0) await new Promise((r) => setTimeout(r, delayS * 1000));
  const result = await host.evaluate(async (code) => {
    const d = decode(code);
    await pc.setRemoteDescription({ type: 'answer', sdp: buildSdp('answer', d.info) });
    const t = performance.now();
    const ok = await Promise.race([opened.then(() => true), new Promise((r) => setTimeout(() => r(false), 20000))]);
    if (!ok) return { ok, states };
    ch.send('ping');
    return { ok, ms: Math.round(performance.now() - t), echo: await got, states };
  }, answer.code);
  const guestStates = await guest.evaluate(() => window.states);
  const url = 'https://awebbnz.github.io/slop-jam/#j=';
  console.log(`\n== ${label} ==`);
  console.log(`candidates kept: ${offer.n} (${offer.addrs.join(', ')}); gathering ${gatherMs} ms`);
  console.log(`offer : raw SDP ${offer.sdp.length} chars | deflate+base64url ${offer.deflated} | compact code ${offer.code.length} chars -> QR ${qr(offer.code.length)}; as a URL ${url.length + offer.code.length} chars -> QR ${qr(url.length + offer.code.length)}`);
  console.log(`answer: raw SDP ${answer.sdp.length} chars | deflate+base64url ${answer.deflated} | compact code ${answer.code.length} chars -> QR ${qr(answer.code.length)}`);
  console.log(`connect through the codes only${delayS ? ` (answer delivered after ${delayS} s)` : ''}: ${JSON.stringify(result)}; guest ICE states ${JSON.stringify(guestStates)}`);
  console.log(`offer code: ${offer.code}`);
  await browser.close();
}
