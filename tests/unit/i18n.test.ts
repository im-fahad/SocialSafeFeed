/// <reference types="vite/client" />
import { afterEach, describe, expect, it } from 'vitest';
import { BN } from '../../src/i18n/bn';
import { categoryName, formatNumber, reasonText, resolveLanguage, setLanguage, t } from '../../src/i18n';
import { APPROVABLE_CATEGORIES, CATEGORY_GROUPS, categoryLabel, RESTRICTED_CATEGORIES } from '../../src/rules/categories';

// Every source file's text, read by Vite at test time (the project has no Node typings).
const SOURCES: Readonly<Record<string, string>> = import.meta.glob(['../../src/**/*.{ts,tsx}', '!../../src/i18n/bn.ts'], {
  query: '?raw',
  import: 'default',
  eager: true,
});
const PLACEHOLDER = /\{(\w+)\}/g;
// t('…'), t("…"), msg('…') and msg("…") with a plain string literal as the first argument.
const LITERAL = /\b(?:t|msg)\(\s*(?:'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)")/g;
const TEMPLATE = /\b(?:t|msg)\(\s*`/;

function unescape(literal: string): string {
  return literal.replace(/\\(.)/g, '$1');
}

const literals = new Map<string, string>();
for (const [file, text] of Object.entries(SOURCES)) {
  for (const m of text.matchAll(LITERAL)) {
    const key = unescape(m[1] ?? m[2] ?? '');
    if (!literals.has(key)) literals.set(key, file.replace('../../', ''));
  }
}

const categoryStrings = [
  ...[...APPROVABLE_CATEGORIES, ...RESTRICTED_CATEGORIES].flatMap((c) => [c.label, c.description]),
  ...CATEGORY_GROUPS.flatMap((g) => [g.label, g.description]),
  categoryLabel('not-a-category'),
];

function placeholders(text: string): string[] {
  return [...text.matchAll(PLACEHOLDER)].map((m) => m[1] ?? '').sort();
}

afterEach(() => {
  setLanguage('en');
});

describe('Bangla translation coverage', () => {
  it('finds the interface strings in the source', () => {
    expect(Object.keys(SOURCES).length).toBeGreaterThan(50);
    expect(literals.size).toBeGreaterThan(300);
    expect(literals.has('Allowed categories')).toBe(true);
  });

  it('never translates a template literal, which the dictionary could not match', () => {
    const offenders = Object.entries(SOURCES)
      .filter(([, text]) => TEMPLATE.test(text))
      .map(([file]) => file);
    expect(offenders).toEqual([]);
  });

  it('has a translation for every t() and msg() string', () => {
    const missing = [...literals].filter(([key]) => BN[key] === undefined).map(([key, file]) => `${file}: ${key}`);
    expect(missing).toEqual([]);
  });

  it('has a translation for every category and section name and description', () => {
    expect(categoryStrings.filter((s) => BN[s] === undefined)).toEqual([]);
  });

  it('keeps the same {placeholders} in every translation', () => {
    const wrong = Object.entries(BN).filter(([en, bn]) => placeholders(en).join() !== placeholders(bn).join());
    expect(wrong).toEqual([]);
  });

  it('has no leftover entries for text the interface no longer uses', () => {
    const used = new Set([...literals.keys(), ...categoryStrings]);
    expect(Object.keys(BN).filter((k) => !used.has(k))).toEqual([]);
  });

  it('has no empty or untranslated entries', () => {
    const same = Object.entries(BN).filter(([en, bn]) => bn.trim() === '' || (bn === en && /[a-z]{3}/i.test(en)));
    expect(same).toEqual([]);
  });
});

describe('language choice', () => {
  it('follows the browser when set to auto', () => {
    expect(resolveLanguage('auto', 'bn-BD')).toBe('bn');
    expect(resolveLanguage('auto', 'bn')).toBe('bn');
    expect(resolveLanguage('auto', 'en-US')).toBe('en');
    expect(resolveLanguage('auto', undefined)).toBe('en');
  });

  it('uses the chosen language whatever the browser says', () => {
    expect(resolveLanguage('bn', 'en-US')).toBe('bn');
    expect(resolveLanguage('en', 'bn-BD')).toBe('en');
  });
});

describe('t()', () => {
  it('returns English unchanged in English', () => {
    expect(t('Allowed categories')).toBe('Allowed categories');
    expect(t('{n} videos', { n: 1200 })).toBe(`${(1200).toLocaleString()} videos`);
  });

  it('translates and writes numbers in Bengali digits', () => {
    setLanguage('bn');
    expect(t('Allowed categories')).toBe('অনুমোদিত বিষয়');
    expect(t('{n} videos', { n: 12 })).toBe('১২টি ভিডিও');
    expect(formatNumber(2026)).toBe('২,০২৬');
  });

  it('falls back to English for text without a translation', () => {
    setLanguage('bn');
    expect(t('Some text nobody translated')).toBe('Some text nobody translated');
  });

  it('leaves an unknown placeholder visible rather than blank', () => {
    expect(t('Hello {who}', {})).toBe('Hello {who}');
  });

  it('names categories in the interface language', () => {
    setLanguage('bn');
    expect(categoryName('islamic')).toBe('ইসলামিক');
    expect(categoryName('not-a-category')).toBe('অশ্রেণীভুক্ত');
  });
});

describe('reasonText()', () => {
  const decision = { reasonCode: 'category-disabled' as const, category: 'gaming', reason: 'Gaming is turned off (score 0.81)' };

  it('shows the engine’s own detail in English', () => {
    expect(reasonText(decision)).toBe('Gaming is turned off (score 0.81)');
  });

  it('shows a translated summary in Bangla', () => {
    setLanguage('bn');
    expect(reasonText(decision)).toBe('গেমিং বিষয়ের মনে হচ্ছে, যা বন্ধ করা আছে');
    expect(reasonText({ reasonCode: 'no-category', category: null, reason: 'x' })).toBe('কোনো অনুমোদিত বিষয় পাওয়া যায়নি');
    expect(reasonText({ reasonCode: 'low-confidence', category: null, reason: 'x' })).toBe(
      'সম্ভবত অন্য একটি বিষয়, তবে যথেষ্ট নিশ্চিত নয়',
    );
  });
});
