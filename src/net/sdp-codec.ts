// Pairing codes: a WebRTC offer or answer squeezed into about 100 characters so it fits a small
// QR code (spikes/sdp-qr/README.md). Pure: strings in, strings out, no WebRTC objects.
// INTERFACE (director). Implementation: sub-agent task N1 (port of spikes/sdp-qr/codec.mjs).

export type SdpRole = 'offer' | 'answer';

export interface IceCandidateInfo {
  /** IPv4, IPv6 or a host name (Chrome's mDNS names are "<uuid>.local"). */
  readonly addr: string;
  readonly port: number;
}

/** The parts of a data-channel SDP that differ between sessions. */
export interface SdpInfo {
  readonly ufrag: string;
  readonly pwd: string;
  /** DTLS SHA-256 fingerprint: 64 lower-case hex chars, no colons. */
  readonly fingerprint: string;
  /** UDP host candidates of component 1, IPv4 and names before IPv6, at most MAX_CANDIDATES. */
  readonly candidates: readonly IceCandidateInfo[];
}

export const CODE_VERSION = 1;
export const MAX_CANDIDATES = 4;
/** Prefix of a join link's fragment: `${pageUrl}#j=${code}`. */
export const JOIN_HASH = '#j=';

const UUID_RE = /^([0-9a-f]{8})-([0-9a-f]{4})-([0-9a-f]{4})-([0-9a-f]{4})-([0-9a-f]{12})\.local$/i;
const IPV4_RE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const ICE_RE = /^[A-Za-z0-9+/]+$/;
const NAME_RE = /^[A-Za-z0-9.-]+$/;
const B64URL_RE = /^[A-Za-z0-9_-]*$/;
const HEX_RE = /^[0-9a-f]*$/i;

function hexToBytes(hex: string): number[] {
  const out: number[] = [];
  for (let i = 0; i < hex.length; i += 2) out.push(parseInt(hex.slice(i, i + 2), 16));
  return out;
}

function bytesToHex(bytes: readonly number[]): string {
  return bytes.map((b) => b.toString(16).padStart(2, '0')).join('');
}

function ipv4ToBytes(addr: string): number[] | null {
  const m = IPV4_RE.exec(addr);
  if (!m) return null;
  const out = m.slice(1, 5).map(Number);
  return out.every((n) => n <= 255) ? out : null;
}

function ipv6ToBytes(addr: string): number[] {
  const bad = (): never => {
    throw new Error(`code: bad IPv6 address ${addr}`);
  };
  const halves = addr.split('::');
  if (halves.length > 2) bad();
  const parse = (part: string | undefined): string[] => (part ? part.split(':') : []);
  const head = parse(halves[0]);
  let groups: string[];
  if (halves.length === 2) {
    const tail = parse(halves[1]);
    const fill = 8 - head.length - tail.length;
    if (fill < 1) bad();
    groups = [...head, ...Array<string>(fill).fill('0'), ...tail];
  } else {
    groups = head;
  }
  if (groups.length !== 8) bad();
  const out: number[] = [];
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/i.test(g)) bad();
    const v = parseInt(g, 16);
    out.push(v >> 8, v & 255);
  }
  return out;
}

function bytesToIpv6(b: readonly number[]): string {
  const g: string[] = [];
  for (let i = 0; i < 16; i += 2) g.push((((b[i] ?? 0) << 8) | (b[i + 1] ?? 0)).toString(16));
  return g.join(':');
}

function toBase64Url(bytes: readonly number[]): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text: string): number[] {
  if (text.length % 4 === 1) throw new Error('code: bad length');
  const std = text.replace(/-/g, '+').replace(/_/g, '/');
  const padded = std + '='.repeat((4 - (std.length % 4)) % 4);
  let bin: string;
  try {
    bin = atob(padded);
  } catch {
    throw new Error('code: not valid base64');
  }
  const out: number[] = [];
  for (let i = 0; i < bin.length; i++) out.push(bin.charCodeAt(i));
  return out;
}

/** Read the session fields from a full SDP (after ICE gathering). Throws an Error if a field is missing. */
export function parseSdp(sdp: string): SdpInfo {
  const field = (re: RegExp, name: string): string => {
    const v = re.exec(sdp)?.[1];
    if (v === undefined) throw new Error(`sdp: missing ${name}`);
    return v;
  };
  const ufrag = field(/^a=ice-ufrag:(\S+)/m, 'ice-ufrag');
  const pwd = field(/^a=ice-pwd:(\S+)/m, 'ice-pwd');
  const fingerprint = field(/^a=fingerprint:sha-256 (\S+)/im, 'sha-256 fingerprint')
    .replace(/:/g, '')
    .toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(fingerprint)) throw new Error('sdp: bad fingerprint');
  const found: IceCandidateInfo[] = [];
  for (const m of sdp.matchAll(/^a=candidate:\S+ 1 (\S+) \d+ (\S+) (\d+) typ host(?:\s|$)/gim)) {
    if ((m[1] ?? '').toLowerCase() !== 'udp') continue;
    found.push({ addr: m[2] ?? '', port: Number(m[3]) });
  }
  // IPv4 and names first, IPv6 last (the usual LAN path is IPv4). Array.sort is stable.
  found.sort((a, b) => Number(a.addr.includes(':')) - Number(b.addr.includes(':')));
  return { ufrag, pwd, fingerprint, candidates: found.slice(0, MAX_CANDIDATES) };
}

/**
 * Code = base64url (no padding) of the bytes:
 *   [CODE_VERSION << 4 | role (0 offer, 1 answer)]
 *   [ufrag length][ufrag ASCII] [pwd length][pwd ASCII] [32 fingerprint bytes]
 *   [candidate count] then per candidate: [type] address [port high][port low]
 *     type 0: IPv4, 4 bytes; type 1: IPv6, 16 bytes; type 2: "<uuid>.local", the 16 uuid bytes;
 *     type 3: any other name, [length][ASCII].
 * Throws an Error on input it cannot encode (more than MAX_CANDIDATES, strings over 255 chars,
 * non-ASCII, a fingerprint that is not 64 hex chars, a port outside 1..65535).
 */
export function encodeCode(role: SdpRole, info: SdpInfo): string {
  const out: number[] = [(CODE_VERSION << 4) | (role === 'answer' ? 1 : 0)];
  const ascii = (s: string, what: string, re: RegExp): void => {
    if (s.length === 0 || s.length > 255) throw new Error(`code: ${what} length out of range`);
    if (!re.test(s)) throw new Error(`code: ${what} has unsupported characters`);
    out.push(s.length);
    for (let i = 0; i < s.length; i++) out.push(s.charCodeAt(i));
  };
  ascii(info.ufrag, 'ufrag', ICE_RE);
  ascii(info.pwd, 'pwd', ICE_RE);
  if (info.fingerprint.length !== 64 || !HEX_RE.test(info.fingerprint)) {
    throw new Error('code: fingerprint must be 64 hex chars');
  }
  out.push(...hexToBytes(info.fingerprint));
  if (info.candidates.length > MAX_CANDIDATES) throw new Error('code: too many candidates');
  out.push(info.candidates.length);
  for (const c of info.candidates) {
    if (!Number.isInteger(c.port) || c.port < 1 || c.port > 65535) throw new Error('code: bad port');
    const v4 = ipv4ToBytes(c.addr);
    const uuid = UUID_RE.exec(c.addr);
    if (v4) out.push(0, ...v4);
    else if (IPV4_RE.test(c.addr)) throw new Error(`code: bad IPv4 address ${c.addr}`);
    else if (c.addr.includes(':')) out.push(1, ...ipv6ToBytes(c.addr));
    else if (uuid) out.push(2, ...hexToBytes(uuid.slice(1, 6).join('')));
    else {
      out.push(3);
      ascii(c.addr, 'candidate name', NAME_RE);
    }
    out.push(c.port >> 8, c.port & 255);
  }
  return toBase64Url(out);
}

/**
 * Inverse of encodeCode. Accepts surrounding whitespace and a whole join link (anything up to
 * and including JOIN_HASH is dropped). Throws an Error with a short readable message on a wrong
 * version, truncated or trailing bytes, more than MAX_CANDIDATES, or characters outside base64url.
 * Decoded strings are checked: ufrag and pwd must match /^[A-Za-z0-9+/]+$/, a type-3 name
 * /^[A-Za-z0-9.-]+$/ (they are pasted into an SDP, so nothing else may get through).
 */
export function decodeCode(code: string): { role: SdpRole; info: SdpInfo } {
  let text = code.replace(/\s+/g, '');
  const at = text.indexOf(JOIN_HASH);
  if (at >= 0) text = text.slice(at + JOIN_HASH.length);
  if (text.length === 0) throw new Error('code: empty');
  if (!B64URL_RE.test(text)) throw new Error('code: unexpected character');
  const b = fromBase64Url(text);
  let i = 0;
  const next = (): number => {
    const v = b[i++];
    if (v === undefined) throw new Error('code: truncated');
    return v;
  };
  const take = (n: number): number[] => {
    if (i + n > b.length) throw new Error('code: truncated');
    const s = b.slice(i, i + n);
    i += n;
    return s;
  };
  const ascii = (what: string, re: RegExp): string => {
    const n = next();
    const s = String.fromCharCode(...take(n));
    if (!re.test(s)) throw new Error(`code: bad ${what}`);
    return s;
  };
  const head = next();
  if (head >> 4 !== CODE_VERSION) throw new Error('code: wrong version');
  const role: SdpRole = head & 1 ? 'answer' : 'offer';
  const ufrag = ascii('ufrag', ICE_RE);
  const pwd = ascii('pwd', ICE_RE);
  const fingerprint = bytesToHex(take(32));
  const n = next();
  if (n > MAX_CANDIDATES) throw new Error('code: too many candidates');
  const candidates: IceCandidateInfo[] = [];
  for (let k = 0; k < n; k++) {
    const type = next();
    let addr: string;
    if (type === 0) addr = take(4).join('.');
    else if (type === 1) addr = bytesToIpv6(take(16));
    else if (type === 2) {
      const h = bytesToHex(take(16));
      addr = `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}.local`;
    } else if (type === 3) addr = ascii('name', NAME_RE);
    else throw new Error('code: unknown address type');
    const hi = next();
    const lo = next();
    candidates.push({ addr, port: (hi << 8) | lo });
  }
  if (i !== b.length) throw new Error('code: trailing bytes');
  return { role, info: { ufrag, pwd, fingerprint, candidates } };
}

/** A complete data-channel-only SDP around the session fields (offer: a=setup:actpass, answer: a=setup:active). CRLF line ends. */
export function buildSdp(role: SdpRole, info: SdpInfo): string {
  const fp = (info.fingerprint.toUpperCase().match(/../g) ?? []).join(':');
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
