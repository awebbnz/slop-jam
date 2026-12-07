// @ts-ignore -- @types/node is not installed; the test runs under Node, so the module exists
import { createHash as nodeCreateHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { sha256Hex } from '../src/net/sha256';

interface NodeHash {
  update(data: string, encoding: string): { digest(format: string): string };
}
const createHash = nodeCreateHash as (algorithm: string) => NodeHash;

const ref = (s: string): string => createHash('sha256').update(s, 'utf8').digest('hex');

describe('sha256Hex', () => {
  it('matches the standard vectors', () => {
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(sha256Hex('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq')).toBe(
      '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1',
    );
  });

  it('handles one million "a"', () => {
    expect(sha256Hex('a'.repeat(1_000_000))).toBe(
      'cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0',
    );
  });

  it('matches node:crypto on multi-byte text and surrogate pairs', () => {
    for (const s of ['héllo wörld', '日本語のテキスト', 'tank \u{1F680}\u{1F4A5} done', '€é\u{10348}']) {
      expect(sha256Hex(s)).toBe(ref(s));
    }
  });

  it('matches node:crypto around the padding boundaries', () => {
    for (const n of [0, 1, 54, 55, 56, 57, 63, 64, 65, 119, 120, 128, 1000]) {
      const s = 'x'.repeat(n);
      expect(sha256Hex(s)).toBe(ref(s));
    }
  });
});
