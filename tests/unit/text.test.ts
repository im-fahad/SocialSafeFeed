import { describe, expect, it } from 'vitest';
import { cleanText, normalizeAndTokenize, normalizeName, riskVariants } from '../../src/shared/utils/text';

describe('text normalisation', () => {
  it('lower-cases, strips Latin accents and apostrophes', () => {
    expect(normalizeAndTokenize("Café DOCUMENTARY: Children's Stories")).toEqual(['cafe', 'documentary', 'childrens', 'stories']);
  });

  it('splits CamelCase hashtags', () => {
    expect(normalizeAndTokenize('#KidsSongs #learn_colors')).toEqual(['kids', 'songs', 'learn', 'colors']);
  });

  it('turns 18+ into a single token', () => {
    expect(normalizeAndTokenize('Movie 18+ version')).toContain('18plus');
    expect(normalizeAndTokenize('Movie 18 + version')).toContain('18plus');
  });

  it('keeps Bengali vowel signs and strips Arabic tashkeel', () => {
    expect(normalizeAndTokenize('ইসলামিক গজল')).toEqual(['ইসলামিক', 'গজল']);
    expect(normalizeAndTokenize('القُرْآن')).toEqual(['القران']);
  });

  it('keeps emoji as tokens', () => {
    expect(normalizeAndTokenize('party 🔞 now')).toEqual(['party', '🔞', 'now']);
  });
});

describe('riskVariants (de-obfuscation for safety matching)', () => {
  const flat = (input: string): string[] => riskVariants(input).map((v) => v.join(' '));

  it('decodes leetspeak and symbol substitutions', () => {
    expect(flat('s3xy video')).toContain('sexy video');
    expect(flat('$exy video')).toContain('sexy video');
  });

  it('joins spaced-out letters', () => {
    expect(flat('s e x y dance')).toContain('sexy dance');
    expect(flat('s.e.x.y')).toContain('sexy');
  });

  it('collapses stretched letters only in the variant, so "xxx" still matches as typed', () => {
    const variants = flat('sexyyyy xxx');
    expect(variants[0]).toBe('sexyyyy xxx');
    expect(variants).toContain('sexy x');
  });

  it('does not mangle ordinary numbers in the plain variant', () => {
    expect(riskVariants('iphone 15 review 4k')[0]).toEqual(['iphone', '15', 'review', '4k']);
  });
});

describe('cleanText', () => {
  it('removes control characters, collapses whitespace and bounds length', () => {
    expect(cleanText('a\u0000b\n\n  c', 100)).toBe('a b c');
    expect(cleanText('x'.repeat(50), 10)).toHaveLength(10);
    expect(cleanText(42, 10)).toBe('');
  });

  it('normalizeName compares names loosely', () => {
    expect(normalizeName('  Khan   Academy! ')).toBe(normalizeName('khan academy'));
  });
});
