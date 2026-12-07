// SHA-256 in plain TypeScript, synchronous (crypto.subtle is async and needs a secure context;
// the session reducer must stay pure and synchronous).
// INTERFACE (director). Implementation: sub-agent task N1.

/** Lower-case hex SHA-256 (64 chars) of the UTF-8 encoding of `text`. */
export function sha256Hex(text: string): string {
  void text;
  throw new Error('not implemented');
}
