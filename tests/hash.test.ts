import { describe, expect, it } from 'vitest';
import { assertCanonical, hashValue } from '../src/sim/hash';

// Independent reference encoder following the spec in src/sim/hash.ts.
function u32Bytes(v: number): number[] {
  const x = v >>> 0;
  return [x & 255, (x >>> 8) & 255, (x >>> 16) & 255, (x >>> 24) & 255];
}
function fnvBig(bytes: number[]): number {
  let h = 0x811c9dc5n;
  for (const b of bytes) {
    h ^= BigInt(b);
    h = (h * 0x01000193n) & 0xffffffffn;
  }
  return Number(h);
}
const num = (v: number): number[] => [1, ...u32Bytes(v), ...u32Bytes(Math.floor(v / 4294967296))];
const str = (s: string): number[] => {
  const out = [3, ...u32Bytes(s.length)];
  for (let i = 0; i < s.length; i++) out.push(s.charCodeAt(i) & 255, s.charCodeAt(i) >>> 8);
  return out;
};

describe('hashValue', () => {
  it('is stable for equal values and returns uint32', () => {
    const a = { x: [1, 2, { y: 'z' }], n: null, b: true };
    const b = { x: [1, 2, { y: 'z' }], n: null, b: true };
    expect(hashValue(a)).toBe(hashValue(b));
    const h = hashValue(a);
    expect(Number.isInteger(h) && h >= 0 && h <= 0xffffffff).toBe(true);
  });

  it('ignores key insertion order but not array order', () => {
    expect(hashValue({ a: 1, b: 2 })).toBe(hashValue({ b: 2, a: 1 }));
    expect(hashValue([1, 2])).not.toBe(hashValue([2, 1]));
  });

  it('distinguishes types', () => {
    const hs = [1, '1', true, [], {}, null, 0, false, ''].map((v) => hashValue(v));
    expect(new Set(hs).size).toBe(hs.length);
  });

  it('hashes negative and large numbers distinctly', () => {
    const vals = [-1, 4294967295, 4294967296, 2 ** 40 + 1, 2 ** 40, -(2 ** 40), 0, 1];
    const hs = vals.map((v) => hashValue(v));
    expect(new Set(hs).size).toBe(vals.length);
  });

  it('treats -0 like 0', () => {
    expect(hashValue(-0)).toBe(hashValue(0));
    expect(hashValue({ a: -0 })).toBe(hashValue({ a: 0 }));
  });

  it('typed array differs from plain array with same contents', () => {
    expect(hashValue(new Uint8Array([1, 2, 3]))).not.toBe(hashValue([1, 2, 3]));
    expect(hashValue(new Int16Array([1, -2]))).toBe(hashValue(new Int32Array([1, -2])));
    for (const t of [Int8Array, Uint8Array, Uint8ClampedArray, Int16Array, Uint16Array, Int32Array, Uint32Array]) {
      expect(() => hashValue(new t(2))).not.toThrow();
    }
  });

  it('accepts null-prototype objects', () => {
    const o = Object.create(null) as Record<string, unknown>;
    o.a = 1;
    expect(hashValue(o)).toBe(hashValue({ a: 1 }));
  });

  it('changes when a deep integer changes', () => {
    const mk = (speed: number) => ({
      tick: 5,
      rngState: 123,
      units: [{ id: 1, stats: { speed } }, { id: 2, stats: { speed: 7 } }],
    });
    expect(hashValue(mk(10))).not.toBe(hashValue(mk(11)));
    expect(hashValue(mk(10))).toBe(hashValue(mk(10)));
  });

  it('throws with the path on non-canonical data', () => {
    expect(() => hashValue({ stats: { speed: 0.5 } }, 'units')).toThrow('units.stats.speed');
    const deep = { units: [{}, {}, {}, { stats: { speed: 0.5 } }] };
    expect(() => hashValue(deep, 'state')).toThrow('state.units[3].stats.speed');
    expect(() => hashValue({ a: NaN })).toThrow('$.a');
    expect(() => hashValue({ a: Infinity })).toThrow('$.a');
    expect(() => hashValue({ a: undefined })).toThrow('$.a');
    expect(() => hashValue({ a: () => 1 })).toThrow('$.a');
    expect(() => hashValue({ a: new Map() })).toThrow('$.a');
    expect(() => hashValue({ a: new Set() })).toThrow('$.a');
    expect(() => hashValue({ a: new Date(0) })).toThrow('$.a');
    expect(() => hashValue({ a: Symbol('s') })).toThrow('$.a');
    expect(() => hashValue({ a: 1n })).toThrow('$.a');
    expect(() => hashValue({ a: 2 ** 53 })).toThrow('$.a');
    expect(() => hashValue({ a: new Float32Array(1) })).toThrow('$.a');
    expect(() => hashValue({ a: new Float64Array(1) })).toThrow('$.a');
    expect(() => hashValue([1, undefined])).toThrow('$[1]');
  });

  it('assertCanonical agrees with hashValue', () => {
    expect(() => assertCanonical({ a: [1, 2], b: 'x', c: null, d: new Uint8Array(2) })).not.toThrow();
    expect(() => assertCanonical({ u: [{ s: 1.5 }] }, 'state')).toThrow('state.u[0].s');
    expect(() => assertCanonical({ a: undefined })).toThrow('$.a');
    expect(() => assertCanonical(new Map())).toThrow();
  });

  describe('golden values (independent reference encoder)', () => {
    it('5', () => {
      expect(hashValue(5)).toBe(fnvBig(num(5)));
      expect(hashValue(5)).toBe(fnvBig([1, 5, 0, 0, 0, 0, 0, 0, 0]));
    });
    it("'ab'", () => {
      expect(hashValue('ab')).toBe(fnvBig([3, 2, 0, 0, 0, 97, 0, 98, 0]));
      expect(hashValue('ab')).toBe(fnvBig(str('ab')));
    });
    it('{b:[1,true],a:null}', () => {
      const bytes = [
        7, ...u32Bytes(2),
        ...str('a'), 4,
        ...str('b'), 5, ...u32Bytes(2), ...num(1), 2, 1,
      ];
      expect(hashValue({ b: [1, true], a: null })).toBe(fnvBig(bytes));
    });
    it('negative and 2^40+1 match reference', () => {
      expect(hashValue(-1)).toBe(fnvBig([1, 255, 255, 255, 255, 255, 255, 255, 255]));
      expect(hashValue(2 ** 40 + 1)).toBe(fnvBig([1, 1, 0, 0, 0, 0, 1, 0, 0]));
    });
  });
});
