// Spike: compact pairing code for a LAN-only WebRTC data channel.
// Only the fields that differ between sessions travel: ICE ufrag and pwd, the DTLS fingerprint
// and the UDP host candidates. The receiver rebuilds a fixed SDP template around them.
// Layout (bytes): [ver<<4 | role] [ufragLen][ufrag ASCII] [pwdLen][pwd ASCII] [32 fingerprint]
//   [n] n x ( [type] addr [port hi][port lo] )   type 0 IPv4 (4), 1 IPv6 (16), 2 mDNS uuid (16), 3 name (len + ASCII)
export const VERSION = 1;
const UUID_RE = /^([0-9a-f]{8})-([0-9a-f]{4})-([0-9a-f]{4})-([0-9a-f]{4})-([0-9a-f]{12})\.local$/i;

function hexToBytes(hex) {
  const out = [];
  for (let i = 0; i < hex.length; i += 2) out.push(parseInt(hex.slice(i, i + 2), 16));
  return out;
}
function bytesToHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}
function ipv6ToBytes(addr) {
  const [head, tail] = addr.split('::');
  const h = head ? head.split(':') : [];
  const t = tail !== undefined ? (tail ? tail.split(':') : []) : null;
  const groups = t === null ? h : [...h, ...Array(8 - h.length - t.length).fill('0'), ...t];
  if (groups.length !== 8) throw new Error('bad ipv6 ' + addr);
  return groups.flatMap((g) => { const v = parseInt(g, 16); return [v >> 8, v & 255]; });
}
function bytesToIpv6(b) {
  const g = [];
  for (let i = 0; i < 16; i += 2) g.push(((b[i] << 8) | b[i + 1]).toString(16));
  return g.join(':');
}
export function toBase64Url(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function fromBase64Url(text) {
  const s = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}

/** Pull the session fields out of a full SDP (after ICE gathering has finished). */
export function parseSdp(sdp, maxCandidates = 4) {
  const line = (re) => { const m = sdp.match(re); if (!m) throw new Error('sdp: missing ' + re); return m[1]; };
  const ufrag = line(/^a=ice-ufrag:(\S+)/m);
  const pwd = line(/^a=ice-pwd:(\S+)/m);
  const fingerprint = line(/^a=fingerprint:sha-256 (\S+)/mi).replace(/:/g, '').toLowerCase();
  const candidates = [];
  for (const m of sdp.matchAll(/^a=candidate:\S+ 1 (\S+) \d+ (\S+) (\d+) typ host/gmi)) {
    if (m[1].toLowerCase() !== 'udp') continue;
    candidates.push({ addr: m[2], port: Number(m[3]) });
  }
  // IPv4 and mDNS names first, IPv6 last (the usual LAN path is IPv4).
  candidates.sort((a, b) => Number(a.addr.includes(':')) - Number(b.addr.includes(':')));
  return { ufrag, pwd, fingerprint, candidates: candidates.slice(0, maxCandidates) };
}

export function encode(role, info) {
  const out = [(VERSION << 4) | (role === 'answer' ? 1 : 0)];
  const ascii = (s) => { out.push(s.length); for (const c of s) out.push(c.charCodeAt(0)); };
  ascii(info.ufrag);
  ascii(info.pwd);
  out.push(...hexToBytes(info.fingerprint));
  out.push(info.candidates.length);
  for (const c of info.candidates) {
    const uuid = c.addr.match(UUID_RE);
    if (/^\d+\.\d+\.\d+\.\d+$/.test(c.addr)) out.push(0, ...c.addr.split('.').map(Number));
    else if (c.addr.includes(':')) out.push(1, ...ipv6ToBytes(c.addr));
    else if (uuid) out.push(2, ...hexToBytes(uuid.slice(1).join('')));
    else { out.push(3); ascii(c.addr); }
    out.push(c.port >> 8, c.port & 255);
  }
  return toBase64Url(out);
}

export function decode(code) {
  const b = fromBase64Url(code.trim());
  let i = 0;
  const head = b[i++];
  if (head >> 4 !== VERSION) throw new Error('code: wrong version');
  const role = head & 1 ? 'answer' : 'offer';
  const ascii = () => { const n = b[i++]; const s = String.fromCharCode(...b.slice(i, i + n)); i += n; return s; };
  const ufrag = ascii();
  const pwd = ascii();
  const fingerprint = bytesToHex(b.slice(i, i + 32)); i += 32;
  const n = b[i++];
  const candidates = [];
  for (let k = 0; k < n; k++) {
    const type = b[i++];
    let addr;
    if (type === 0) { addr = Array.from(b.slice(i, i + 4)).join('.'); i += 4; }
    else if (type === 1) { addr = bytesToIpv6(b.slice(i, i + 16)); i += 16; }
    else if (type === 2) { const h = bytesToHex(b.slice(i, i + 16)); i += 16; addr = `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}.local`; }
    else addr = ascii();
    const port = (b[i] << 8) | b[i + 1]; i += 2;
    candidates.push({ addr, port });
  }
  if (i !== b.length) throw new Error('code: trailing bytes');
  return { role, info: { ufrag, pwd, fingerprint, candidates } };
}

/** Rebuild a data-channel-only SDP around the session fields. */
export function buildSdp(role, info) {
  const fp = info.fingerprint.toUpperCase().match(/../g).join(':');
  const lines = [
    'v=0',
    'o=- 1 2 IN IP4 127.0.0.1',
    's=-',
    't=0 0',
    'a=group:BUNDLE 0',
    'a=msid-semantic: WMS',
    'm=application 9 UDP/DTLS/SCTP webrtc-datachannel',
    'c=IN IP4 0.0.0.0',
    ...info.candidates.map((c, k) => `a=candidate:${k + 1} 1 udp ${2113937151 - k} ${c.addr} ${c.port} typ host`),
    'a=end-of-candidates',
    `a=ice-ufrag:${info.ufrag}`,
    `a=ice-pwd:${info.pwd}`,
    `a=fingerprint:sha-256 ${fp}`,
    `a=setup:${role === 'offer' ? 'actpass' : 'active'}`,
    'a=mid:0',
    'a=sctp-port:5000',
    'a=max-message-size:262144',
  ];
  return lines.join('\r\n') + '\r\n';
}
