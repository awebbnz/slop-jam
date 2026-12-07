import { describe, expect, it } from 'vitest';
import { clampName, joinLink, normalizeCode } from '../src/ui/net-screens';
import { qrModulePx } from '../src/ui/qr';

describe('normalizeCode', () => {
  it('trims a bare code', () => {
    expect(normalizeCode('  AbC-_123 \n')).toBe('AbC-_123');
  });
  it('drops everything up to a join link fragment', () => {
    expect(normalizeCode('https://example.github.io/slop-jam/#j=AbC123')).toBe('AbC123');
    expect(normalizeCode(' http://127.0.0.1:5173/#j=XyZ \n')).toBe('XyZ');
  });
  it('removes whitespace inside a wrapped code', () => {
    expect(normalizeCode('AbC\n123 xyz')).toBe('AbC123xyz');
  });
  it('gives an empty string for blank input', () => {
    expect(normalizeCode('   ')).toBe('');
  });
});

describe('clampName', () => {
  it('trims and limits to 16 characters', () => {
    expect(clampName('  Bob  ')).toBe('Bob');
    expect(clampName('abcdefghijklmnopqrstuvwxyz')).toBe('abcdefghijklmnop');
  });
});

describe('joinLink', () => {
  it('appends the code to the base', () => {
    expect(joinLink('https://x.y/#j=', 'abc')).toBe('https://x.y/#j=abc');
  });
});

describe('qrModulePx', () => {
  it('fits modules plus a 4-module quiet zone in the size, whole pixels', () => {
    expect(qrModulePx(57, 244)).toBe(3);
    expect(qrModulePx(41, 244)).toBe(4);
    expect(qrModulePx(57, 244) * (57 + 8)).toBeLessThanOrEqual(244);
  });
  it('never goes below one pixel', () => {
    expect(qrModulePx(177, 100)).toBe(1);
  });
});
