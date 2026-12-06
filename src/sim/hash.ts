// State hashing. Generic over the shape of SimState so that fields added by later sessions are
// hashed without touching this file, and so that any float, undefined or function that leaks
// into sim state fails loudly.
//
// Canonical encoding, fed to FNV-1a 32-bit (offset 0x811c9dc5, prime 0x01000193, one byte at a
// time, result as uint32). u32(v) below means: feed the 4 bytes of v >>> 0, low byte first.
//   number      must satisfy Number.isSafeInteger, else throw. Feed byte 1, then
//               u32(low 32 bits) and u32(Math.floor(v / 4294967296)) (two's-complement high word).
//   boolean     feed byte 2, then byte 1 or 0.
//   string      feed byte 3, u32(length), then each UTF-16 code unit as 2 bytes, low first.
//   null        feed byte 4.
//   Array       feed byte 5, u32(length), then each element in index order.
//   typed array (Int8Array .. Uint32Array) feed byte 6, u32(length), then each element as a number.
//   plain object feed byte 7, u32(key count), then for each own enumerable string key in
//               ascending UTF-16 code unit order (compare with < and >, never localeCompare):
//               the key as a string, then its value.
//   anything else (undefined, function, symbol, bigint, Map, Set, Date, class instance other
//               than the above) throws an Error naming the path, e.g. "units[3].stats.speed".
import type { SimState } from './types';

/** Hash of any plain-data value under the encoding above. Throws on non-canonical data. */
export function hashValue(value: unknown, path = '$'): number {
  void value;
  void path;
  throw new Error('not implemented');
}

/** Hash of the whole battle state (uint32). */
export function hashState(state: SimState): number {
  return hashValue(state, 'state');
}

/**
 * Throws if `value` contains anything hashValue would reject (non-integer number, undefined,
 * function, ...). The message names the path. Used by tests to prove "no floats in sim state".
 */
export function assertCanonical(value: unknown, path = '$'): void {
  void value;
  void path;
  throw new Error('not implemented');
}
