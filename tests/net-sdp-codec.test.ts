import { describe, expect, it } from 'vitest';
import {
  buildSdp,
  CODE_VERSION,
  decodeCode,
  encodeCode,
  JOIN_HASH,
  MAX_CANDIDATES,
  parseSdp,
  type SdpInfo,
} from '../src/net/sdp-codec';

const FP = 'ab'.repeat(16) + '01'.repeat(16);
const FP_COLON = FP.toUpperCase().match(/../g)!.join(':');

function info(candidates: SdpInfo['candidates']): SdpInfo {
  return { ufrag: 'AbCd', pwd: 'x7Yz0123456789abcdefgh+/', fingerprint: FP, candidates };
}

function b64url(bytes: number[]): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function rawCode(ufrag: string, pwd: string, extra: number[] = [], candidateCount = 0): string {
  const bytes = [CODE_VERSION << 4, ufrag.length, ...[...ufrag].map((c) => c.charCodeAt(0))];
  bytes.push(pwd.length, ...[...pwd].map((c) => c.charCodeAt(0)));
  for (let i = 0; i < 32; i++) bytes.push(i);
  bytes.push(candidateCount, ...extra);
  return b64url(bytes);
}

const CHROME_SDP = [
  'v=0',
  'o=- 4611731400430051336 2 IN IP4 127.0.0.1',
  's=-',
  't=0 0',
  'a=group:BUNDLE 0',
  'a=extmap-allow-mixed',
  'a=msid-semantic: WMS',
  'm=application 54321 UDP/DTLS/SCTP webrtc-datachannel',
  'c=IN IP4 192.168.1.23',
  'a=candidate:1 1 udp 2113937151 3f2a1c9e-1234-4abc-9def-0123456789ab.local 54321 typ host generation 0 network-cost 999',
  'a=candidate:2 1 udp 2113939711 2001:db8::1 54322 typ host generation 0 network-cost 999',
  'a=candidate:3 1 udp 2113937150 192.168.1.23 54323 typ host generation 0 network-cost 999',
  'a=candidate:4 1 tcp 1518280447 192.168.1.23 9 typ host tcptype active generation 0 network-cost 999',
  'a=candidate:5 1 udp 1677729535 203.0.113.9 54324 typ srflx raddr 0.0.0.0 rport 0 generation 0',
  'a=candidate:6 2 udp 2113937151 192.168.1.23 54325 typ host',
  'a=ice-ufrag:Qw3r',
  'a=ice-pwd:abcdefghijklmnopqrstuv12',
  'a=ice-options:trickle',
  `a=fingerprint:sha-256 ${FP_COLON}`,
  'a=setup:actpass',
  'a=mid:0',
  'a=sctp-port:5000',
  'a=max-message-size:262144',
  '',
].join('\r\n');

const FIREFOX_SDP = [
  'v=0',
  'o=mozilla...THIS_IS_SDPARTA-99.0 7351837437372 0 IN IP4 0.0.0.0',
  's=-',
  't=0 0',
  `a=fingerprint:sha-256 ${FP_COLON.toLowerCase()}`,
  'a=group:BUNDLE 0',
  'a=ice-options:trickle',
  'a=msid-semantic:WMS *',
  'm=application 9 UDP/DTLS/SCTP webrtc-datachannel',
  'c=IN IP4 0.0.0.0',
  'a=candidate:0 1 UDP 2122252543 10.0.0.5 50000 typ host',
  'a=candidate:1 1 TCP 2105524479 10.0.0.5 9 typ host tcptype active',
  'a=candidate:2 1 UDP 2122187007 fe80::1 50001 typ host',
  'a=candidate:3 1 UDP 1686052863 198.51.100.7 50002 typ srflx raddr 10.0.0.5 rport 50000',
  'a=sendrecv',
  'a=end-of-candidates',
  'a=ice-pwd:0123456789abcdef0123456789abcdef',
  'a=ice-ufrag:9f8e7d6c',
  'a=mid:0',
  'a=setup:actpass',
  'a=sctp-port:5000',
  '',
].join('\r\n');

describe('parseSdp', () => {
  it('reads a Chrome offer: host UDP component 1 only, IPv6 last', () => {
    const p = parseSdp(CHROME_SDP);
    expect(p.ufrag).toBe('Qw3r');
    expect(p.pwd).toBe('abcdefghijklmnopqrstuv12');
    expect(p.fingerprint).toBe(FP);
    expect(p.candidates).toEqual([
      { addr: '3f2a1c9e-1234-4abc-9def-0123456789ab.local', port: 54321 },
      { addr: '192.168.1.23', port: 54323 },
      { addr: '2001:db8::1', port: 54322 },
    ]);
  });

  it('reads a Firefox-style offer with upper-case UDP and lower-case fingerprint', () => {
    const p = parseSdp(FIREFOX_SDP);
    expect(p.ufrag).toBe('9f8e7d6c');
    expect(p.fingerprint).toBe(FP);
    expect(p.candidates).toEqual([
      { addr: '10.0.0.5', port: 50000 },
      { addr: 'fe80::1', port: 50001 },
    ]);
  });

  it('keeps at most MAX_CANDIDATES', () => {
    const lines = ['a=ice-ufrag:u', 'a=ice-pwd:p', `a=fingerprint:sha-256 ${FP_COLON}`];
    for (let i = 0; i < 8; i++) lines.push(`a=candidate:${i} 1 udp 1 10.0.0.${i + 1} ${5000 + i} typ host`);
    expect(parseSdp(lines.join('\r\n')).candidates).toHaveLength(MAX_CANDIDATES);
  });

  it('throws when a field is missing', () => {
    expect(() => parseSdp('v=0\r\n')).toThrow(/missing/);
    expect(() => parseSdp(CHROME_SDP.replace(/a=ice-pwd:.*\r\n/, ''))).toThrow(/ice-pwd/);
  });
});

describe('encodeCode / decodeCode', () => {
  it('round trips IPv4, uuid names and other names', () => {
    const i = info([
      { addr: '192.168.0.10', port: 51000 },
      { addr: '3f2a1c9e-1234-4abc-9def-0123456789ab.local', port: 1 },
      { addr: 'my-laptop.lan', port: 65535 },
    ]);
    for (const role of ['offer', 'answer'] as const) {
      expect(decodeCode(encodeCode(role, i))).toEqual({ role, info: i });
    }
  });

  it('round trips IPv6, with and without "::" (compared after normalising)', () => {
    const i = info([
      { addr: '2001:db8::1', port: 4000 },
      { addr: '::1', port: 4001 },
      { addr: 'fe80::', port: 4002 },
      { addr: '2001:0db8:0000:0000:0000:ff00:0042:8329', port: 4003 },
    ]);
    const back = decodeCode(encodeCode('offer', i)).info.candidates;
    expect(back.map((c) => c.addr)).toEqual([
      '2001:db8:0:0:0:0:0:1',
      '0:0:0:0:0:0:0:1',
      'fe80:0:0:0:0:0:0:0',
      '2001:db8:0:0:0:ff00:42:8329',
    ]);
    expect(back.map((c) => c.port)).toEqual([4000, 4001, 4002, 4003]);
  });

  it('keeps a typical one-candidate code within 120 characters', () => {
    const code = encodeCode('offer', info([{ addr: '3f2a1c9e-1234-4abc-9def-0123456789ab.local', port: 54321 }]));
    expect(code.length).toBeLessThanOrEqual(120);
    expect(code).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it('accepts surrounding and embedded whitespace', () => {
    const i = info([{ addr: '10.1.2.3', port: 777 }]);
    const code = encodeCode('answer', i);
    expect(decodeCode(`  \n${code.slice(0, 20)} \n ${code.slice(20)}\t\n`).info).toEqual(i);
  });

  it('accepts a whole join link', () => {
    const i = info([{ addr: '10.1.2.3', port: 777 }]);
    const code = encodeCode('offer', i);
    expect(decodeCode(`https://example.org/x/${JOIN_HASH}${code}`)).toEqual({ role: 'offer', info: i });
  });

  it('rejects bad input on encode', () => {
    const c = { addr: '10.0.0.1', port: 5000 };
    expect(() => encodeCode('offer', info(Array(MAX_CANDIDATES + 1).fill(c)))).toThrow();
    expect(() => encodeCode('offer', { ...info([c]), fingerprint: 'abcd' })).toThrow();
    expect(() => encodeCode('offer', { ...info([c]), ufrag: 'é' })).toThrow();
    expect(() => encodeCode('offer', { ...info([c]), pwd: 'a'.repeat(256) })).toThrow();
    expect(() => encodeCode('offer', info([{ addr: '10.0.0.1', port: 0 }]))).toThrow();
    expect(() => encodeCode('offer', info([{ addr: '10.0.0.1', port: 65536 }]))).toThrow();
  });

  it('throws on a wrong version', () => {
    const bytes = [...atob(rawCode('ab', 'cd').replace(/-/g, '+').replace(/_/g, '/') + '==')].map((ch) => ch.charCodeAt(0));
    bytes[0] = 2 << 4;
    expect(() => decodeCode(b64url(bytes))).toThrow(/version/);
  });

  it('throws on a truncated code', () => {
    const code = encodeCode('offer', info([{ addr: '10.1.2.3', port: 777 }]));
    for (const n of [1, 3, 10, 40, code.length - 4]) {
      expect(() => decodeCode(code.slice(0, n))).toThrow();
    }
    expect(() => decodeCode('')).toThrow();
  });

  it('throws on trailing bytes', () => {
    const code = encodeCode('offer', info([{ addr: '10.1.2.3', port: 777 }]));
    const bytes = [...atob(code.replace(/-/g, '+').replace(/_/g, '/') + '=='.slice(0, (4 - (code.length % 4)) % 4))].map(
      (ch) => ch.charCodeAt(0),
    );
    expect(() => decodeCode(b64url([...bytes, 0]))).toThrow(/trailing/);
  });

  it('throws on a bad character', () => {
    const code = encodeCode('offer', info([{ addr: '10.1.2.3', port: 777 }]));
    expect(() => decodeCode(`${code.slice(0, 5)}!${code.slice(6)}`)).toThrow(/character/);
    expect(() => decodeCode(`${code}=`)).toThrow();
  });

  it('throws when ufrag or pwd contains a newline or space', () => {
    expect(() => decodeCode(rawCode('ab\ncd', 'pwd'))).toThrow();
    expect(() => decodeCode(rawCode('ab cd', 'pwd'))).toThrow();
    expect(() => decodeCode(rawCode('abcd', 'p\r\nwd'))).toThrow();
    expect(() => decodeCode(rawCode('abcd', 'pwd'))).not.toThrow();
  });

  it('throws on a type-3 name with illegal characters and on too many candidates', () => {
    const name = 'a b';
    const extra = [3, name.length, ...[...name].map((c) => c.charCodeAt(0)), 0x13, 0x88];
    expect(() => decodeCode(rawCode('abcd', 'pwd', extra, 1))).toThrow();
    expect(() => decodeCode(rawCode('abcd', 'pwd', [], MAX_CANDIDATES + 1))).toThrow(/too many/);
  });
});

describe('buildSdp', () => {
  const i = parseSdp(CHROME_SDP);

  it('contains the session fields', () => {
    const sdp = buildSdp('offer', i);
    expect(sdp).toContain(`a=ice-ufrag:${i.ufrag}\r\n`);
    expect(sdp).toContain(`a=ice-pwd:${i.pwd}\r\n`);
    expect(sdp).toContain(`a=fingerprint:sha-256 ${FP_COLON}\r\n`);
    expect(sdp).toContain('a=candidate:1 1 udp 2113937151 3f2a1c9e-1234-4abc-9def-0123456789ab.local 54321 typ host\r\n');
    expect(sdp).toContain('a=candidate:3 1 udp 2113937149 2001:db8::1 54322 typ host\r\n');
    expect(sdp.startsWith('v=0\r\n')).toBe(true);
    expect(sdp.endsWith('a=max-message-size:262144\r\n')).toBe(true);
  });

  it('uses actpass for an offer and active for an answer', () => {
    expect(buildSdp('offer', i)).toContain('a=setup:actpass\r\n');
    expect(buildSdp('answer', i)).toContain('a=setup:active\r\n');
    expect(buildSdp('answer', i)).not.toContain('actpass');
  });

  it('round trips through parseSdp', () => {
    expect(parseSdp(buildSdp('offer', i))).toEqual(i);
  });
});
