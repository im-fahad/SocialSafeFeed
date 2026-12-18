/**
 * Interface language. English text is the key: `t('Allowed categories')` returns the Bengali
 * translation when the interface is in Bengali and falls back to the English text otherwise,
 * so a missing translation shows English, never a blank or a key.
 *
 * - `{name}` placeholders are filled from `vars`; numbers are written in the interface
 *   language's digits.
 * - Strings kept in constants are marked with `msg()` and translated where they are shown with
 *   `t(constant)`. tests/unit/i18n.test.ts collects every `t('…')` and `msg('…')` literal and
 *   fails when one has no Bengali translation.
 * - The engine writes its explanations in English. `reasonText` gives a translated summary by
 *   reason code; the English detail stays available.
 */
import { categoryLabel, CATEGORY_GROUPS } from '../rules/categories';
import type { ReasonCode, UiLanguage } from '../shared/types';
import { BN } from './bn';

export type Lang = 'en' | 'bn';

let current: Lang = 'en';

/** Resolves the setting: "auto" follows the browser language. */
export function resolveLanguage(setting: UiLanguage, browserLanguage: string | undefined): Lang {
  if (setting === 'en' || setting === 'bn') return setting;
  return browserLanguage?.toLowerCase().startsWith('bn') ? 'bn' : 'en';
}

export function setLanguage(lang: Lang): void {
  current = lang;
}

export function language(): Lang {
  return current;
}

/** BCP 47 tag for Intl formatting; undefined means the browser default. */
export function locale(): string | undefined {
  return current === 'bn' ? 'bn-BD' : undefined;
}

/** Marks a constant string for translation without translating it (it is shown later with t()). */
export function msg<const S extends string>(text: S): S {
  return text;
}

const formatters = new Map<string, Intl.NumberFormat>();
export function formatNumber(value: number): string {
  const key = current;
  let f = formatters.get(key);
  if (!f) {
    f = new Intl.NumberFormat(locale());
    formatters.set(key, f);
  }
  return f.format(value);
}

/** Translates an English interface string and fills `{name}` placeholders. */
export function t(text: string, vars?: Readonly<Record<string, string | number>>): string {
  const template = current === 'bn' ? (BN[text] ?? text) : text;
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (whole, name: string) => {
    const value = vars[name];
    if (value === undefined) return whole;
    return typeof value === 'number' ? formatNumber(value) : value;
  });
}

/** Category name in the interface language ("Uncategorized" for an unknown id). */
export function categoryName(id: string): string {
  return t(categoryLabel(id));
}

export function groupName(id: string): string {
  const group = CATEGORY_GROUPS.find((g) => g.id === id);
  return group ? t(group.label) : id;
}

const REASON_SUMMARY: Readonly<Record<ReasonCode, string>> = {
  advertisement: msg('Advertisement'),
  'unsupported-item': msg('Not a video this extension can check'),
  'shorts-disabled': msg('Shorts are turned off'),
  'channel-blocked': msg('This channel is blocked'),
  'blocked-term': msg('Contains a blocked word'),
  risk: msg('Unsafe content detected'),
  'restricted-category': msg('Looks like {category} content, which is never approved'),
  'category-disabled': msg('Looks like {category} content, which is turned off'),
  'category-match': msg('Approved category: {category}'),
  'allowed-keyword': msg('Matches one of your allowed keywords'),
  'low-confidence': msg('Possibly {category}, but not certain enough'),
  'no-category': msg('No approved category detected'),
  'metadata-missing': msg('Video title unavailable, so it cannot be verified'),
  'classifier-error': msg('The video could not be checked'),
  'ai-approved': msg('AI review: {category}'),
  'ai-risk': msg('AI review found unsafe content'),
  'ai-disagrees': msg('AI review: not an enabled category'),
  'shown-once': msg('A parent allowed this video once'),
};

/**
 * Explanation of a decision. English shows the engine's own detailed reason; Bengali shows a
 * translated summary by reason code (the detail has scores and matched terms that only make
 * sense in the engine's terms).
 */
export function reasonText(decision: { reasonCode: ReasonCode; category: string | null; reason: string }): string {
  if (current === 'en') return decision.reason;
  const category = decision.category ? categoryName(decision.category) : t('another topic');
  return t(REASON_SUMMARY[decision.reasonCode], { category });
}

/**
 * Switches to the language the setting asks for. Extension pages pass their document to set its
 * lang attribute; content scripts pass none, since the page belongs to the website.
 */
export function applyLanguage(setting: UiLanguage, doc?: Document): Lang {
  const lang = resolveLanguage(setting, typeof navigator === 'undefined' ? undefined : navigator.language);
  setLanguage(lang);
  if (doc) doc.documentElement.lang = lang;
  return lang;
}
