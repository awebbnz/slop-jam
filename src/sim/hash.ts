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

type Sink = ((byte: number) => void) | null;

function u32(sink: Sink, v: number): void {
  if (sink === null) return;
  const x = v >>> 0;
  sink(x & 0xff);
  sink((x >>> 8) & 0xff);
  sink((x >>> 16) & 0xff);
  sink((x >>> 24) & 0xff);
}

function feedNumber(sink: Sink, v: number, path: string): void {
  if (!Number.isSafeInteger(v)) {
    throw new Error(`non-canonical number ${String(v)} at ${path}`);
  }
  if (sink === null) return;
  const n = v + 0; // normalises -0 to 0
  sink(1);
  u32(sink, n);
  u32(sink, Math.floor(n / 4294967296));
}

function feedString(sink: Sink, s: string): void {
  if (sink === null) return;
  sink(3);
  u32(sink, s.length);
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    sink(c & 0xff);
    sink(c >>> 8);
  }
}

function isIntTypedArray(v: unknown): v is ArrayLike<number> {
  return (
    v instanceof Int8Array ||
    v instanceof Uint8Array ||
    v instanceof Uint8ClampedArray ||
    v instanceof Int16Array ||
    v instanceof Uint16Array ||
    v instanceof Int32Array ||
    v instanceof Uint32Array
  );
}

function walk(sink: Sink, value: unknown, path: string): void {
  switch (typeof value) {
    case 'number':
      feedNumber(sink, value, path);
      return;
    case 'boolean':
      if (sink !== null) {
        sink(2);
        sink(value ? 1 : 0);
      }
      return;
    case 'string':
      feedString(sink, value);
      return;
    case 'object':
      break;
    default:
      throw new Error(`non-canonical value of type ${typeof value} at ${path}`);
  }
  if (value === null) {
    if (sink !== null) sink(4);
    return;
  }
  if (Array.isArray(value)) {
    if (sink !== null) {
      sink(5);
      u32(sink, value.length);
    }
    for (let i = 0; i < value.length; i++) walk(sink, value[i], `${path}[${i}]`);
    return;
  }
  if (isIntTypedArray(value)) {
    if (sink !== null) {
      sink(6);
      u32(sink, value.length);
    }
    for (let i = 0; i < value.length; i++) feedNumber(sink, value[i] as number, `${path}[${i}]`);
    return;
  }
  const proto: unknown = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) {
    const name = (value as { constructor?: { name?: string } }).constructor?.name ?? 'unknown';
    throw new Error(`non-canonical object (${name}) at ${path}`);
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  if (sink !== null) {
    sink(7);
    u32(sink, keys.length);
  }
  for (const k of keys) {
    feedString(sink, k);
    walk(sink, obj[k], `${path}.${k}`);
  }
}

/** Hash of any plain-data value under the encoding above. Throws on non-canonical data. */
export function hashValue(value: unknown, path = '$'): number {
  let h = 0x811c9dc5;
  walk(
    (b) => {
      h = Math.imul(h ^ b, 0x01000193);
    },
    value,
    path,
  );
  return h >>> 0;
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
  walk(null, value, path);
}
