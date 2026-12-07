import { describe, expect, it } from 'vitest';
import { themeForSeed, resolveTheme } from '../src/render/theme';
import { THEMES } from '../src/data/themes';

describe('themeForSeed', () => {
  it('is deterministic', () => {
    for (let s = -50; s < 50; s++) expect(themeForSeed(s)).toBe(themeForSeed(s));
  });
  it('reaches both themes', () => {
    const seen = new Set<string>();
    for (let s = 0; s < 10; s++) seen.add(themeForSeed(s));
    expect([...seen].sort()).toEqual(['golden', 'valley']);
    expect(themeForSeed(2)).toBe('valley');
    expect(themeForSeed(3)).toBe('golden');
  });
  it('handles negative and large seeds', () => {
    expect(themeForSeed(-1)).toBe('golden');
    expect(themeForSeed(-2)).toBe('valley');
    expect(themeForSeed(-2147483648)).toBe('valley');
    expect(themeForSeed(4294967295)).toBe('golden');
  });
  it('resolveTheme returns the seed theme without a URL override', () => {
    expect(resolveTheme(4)).toBe(THEMES.valley);
    expect(resolveTheme(5)).toBe(THEMES.golden);
  });
});
