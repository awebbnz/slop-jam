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

/** Read the session fields from a full SDP (after ICE gathering). Throws an Error if a field is missing. */
export function parseSdp(sdp: string): SdpInfo {
  void sdp;
  throw new Error('not implemented');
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
  void role;
  void info;
  throw new Error('not implemented');
}

/**
 * Inverse of encodeCode. Accepts surrounding whitespace and a whole join link (anything up to
 * and including JOIN_HASH is dropped). Throws an Error with a short readable message on a wrong
 * version, truncated or trailing bytes, more than MAX_CANDIDATES, or characters outside base64url.
 * Decoded strings are checked: ufrag and pwd must match /^[A-Za-z0-9+/]+$/, a type-3 name
 * /^[A-Za-z0-9.-]+$/ (they are pasted into an SDP, so nothing else may get through).
 */
export function decodeCode(code: string): { role: SdpRole; info: SdpInfo } {
  void code;
  throw new Error('not implemented');
}

/** A complete data-channel-only SDP around the session fields (offer: a=setup:actpass, answer: a=setup:active). CRLF line ends. */
export function buildSdp(role: SdpRole, info: SdpInfo): string {
  void role;
  void info;
  throw new Error('not implemented');
}
