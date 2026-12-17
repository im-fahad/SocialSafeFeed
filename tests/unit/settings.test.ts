import { describe, expect, it } from 'vitest';
import { approveChannel, blockChannel } from '../../src/dashboard/pages/Channels';
import { channelKey, channelMatches, parseChannelInput } from '../../src/rules/channel-identity';
import {
  APPROVABLE_CATEGORIES,
  APPROVABLE_CATEGORY_IDS,
  CATEGORY_GROUPS,
  RESTRICTED_CATEGORY_IDS,
  areRelated,
  categoriesInGroup,
  isApprovableCategory,
  relatedCategories,
} from '../../src/rules/categories';
import {
  defaultSettings,
  rulesFingerprint,
  sanitizeKeyword,
  sanitizeSettings,
  settingsForExport,
  settingsFromImport,
} from '../../src/shared/settings';
import { BUILT_IN_RULE_TABLES, BUILT_IN_RULES_HASH, ruleTablesHash } from '../../src/rules/fingerprint';
import { makeSettings } from '../helpers';

describe('defaults', () => {
  it('are strict and private', () => {
    const s = defaultSettings();
    expect(s.enabled).toBe(true);
    expect(s.strictness).toBe('strict');
    expect(s.shortsMode).toBe('approved-only');
    expect(s.ai).toMatchObject({ provider: 'none', cloudConsent: false });
  });

  const ORIGINAL_NINE = ['kids', 'islamic', 'news', 'travel', 'technology', 'education', 'science', 'documentaries', 'sports'];

  it('cover every configurable category, original nine first', () => {
    expect(APPROVABLE_CATEGORY_IDS.slice(0, 9)).toEqual(ORIGINAL_NINE);
    expect(APPROVABLE_CATEGORY_IDS).toEqual(
      expect.arrayContaining(['movies', 'music', 'cartoons', 'animation', 'programming', 'health', 'fitness', 'gaming']),
    );
    expect(new Set(APPROVABLE_CATEGORY_IDS).size).toBe(APPROVABLE_CATEGORY_IDS.length);
    expect(APPROVABLE_CATEGORIES.map((c) => c.id)).toEqual([...APPROVABLE_CATEGORY_IDS]);
    expect(Object.keys(defaultSettings().categories)).toEqual([...APPROVABLE_CATEGORY_IDS]);
  });

  it('enable the original nine plus Programming and History on a fresh install, nothing else', () => {
    const on = APPROVABLE_CATEGORY_IDS.filter((id) => defaultSettings().categories[id]);
    expect(on.sort()).toEqual([...ORIGINAL_NINE, 'programming', 'history'].sort());
  });

  it('place every category in exactly one known section, with no empty sections', () => {
    const groups = CATEGORY_GROUPS.map((g) => g.id);
    for (const c of APPROVABLE_CATEGORIES) expect(groups).toContain(c.group);
    const listed = CATEGORY_GROUPS.flatMap((g) => categoriesInGroup(g.id).map((c) => c.id));
    expect(listed.sort()).toEqual([...APPROVABLE_CATEGORY_IDS].sort());
    for (const g of CATEGORY_GROUPS) expect(categoriesInGroup(g.id).length).toBeGreaterThan(0);
  });

  it('relate only approvable categories, symmetrically', () => {
    for (const c of APPROVABLE_CATEGORIES) {
      for (const other of c.related) {
        expect(isApprovableCategory(other), `${c.id} → ${other}`).toBe(true);
        expect(areRelated(other, c.id)).toBe(true);
      }
    }
    expect(relatedCategories('programming')).toEqual(expect.arrayContaining(['technology', 'education']));
    expect(areRelated('music', 'kids')).toBe(false);
    expect(areRelated('kids', 'kids')).toBe(false);
  });

  it('keep Romance & dating never approvable', () => {
    expect(RESTRICTED_CATEGORY_IDS).toEqual(['romance']);
    expect(isApprovableCategory('romance')).toBe(false);
  });
});

describe('sanitizeSettings', () => {
  it('falls back to defaults for anything unreadable', () => {
    expect(sanitizeSettings(null)).toEqual(defaultSettings());
    expect(sanitizeSettings({ strictness: 'off', shortsMode: 'all', enabled: 'no' })).toMatchObject({
      strictness: 'strict',
      shortsMode: 'approved-only',
      enabled: true,
    });
  });

  it('never activates cloud AI without recorded consent', () => {
    const s = sanitizeSettings({ ...defaultSettings(), ai: { ...defaultSettings().ai, provider: 'anthropic', cloudConsent: false } });
    expect(s.ai.provider).toBe('none');
  });

  it('disables categories missing from stored settings (added in a later version)', () => {
    const s = sanitizeSettings({ ...defaultSettings(), categories: { kids: true } });
    expect(s.categories.kids).toBe(true);
    expect(s.categories.sports).toBe(false);
  });

  it('drops invalid channel and keyword entries', () => {
    const s = sanitizeSettings({
      ...defaultSettings(),
      channels: { approved: [{ name: 'A', category: 'romance' }, { name: 'B', category: 'science' }], blocked: [{}, { handle: '@x' }, { handle: '@spacelab' }] },
      keywords: { blocked: ['  Prank ', '', '!!!', 42], allowed: [], blockedPhrases: [], category: {} },
    });
    expect(s.channels.approved.map((c) => c.name)).toEqual(['B']);
    expect(s.channels.blocked.map((c) => c.handle)).toEqual(['@spacelab']);
    expect(s.keywords.blocked).toEqual(['prank']);
  });

  it('sanitizeKeyword rejects punctuation-only input', () => {
    expect(sanitizeKeyword('***')).toBeNull();
    expect(sanitizeKeyword(' Gone WRONG ')).toBe('gone wrong');
  });
});

describe('settingsFromImport', () => {
  it('imports lists and rules but never cloud consent', () => {
    const exported = makeSettings((s) => {
      s.keywords.blocked = ['prank'];
      s.ai = { ...s.ai, provider: 'anthropic', cloudConsent: true, consentedAt: 123 };
    });
    const imported = settingsFromImport(JSON.parse(JSON.stringify(exported)));
    expect(imported?.keywords.blocked).toEqual(['prank']);
    expect(imported?.ai).toMatchObject({ provider: 'none', cloudConsent: false, consentedAt: null });
  });

  it('exports rules but not cloud consent (the API key is never in settings)', () => {
    const live = makeSettings((s) => {
      s.keywords.blocked = ['prank'];
      s.ai = { ...s.ai, provider: 'anthropic', cloudConsent: true, consentedAt: 123 };
    });
    const exported = settingsForExport(live);
    expect(exported.keywords.blocked).toEqual(['prank']);
    expect(exported.ai).toMatchObject({ provider: 'none', cloudConsent: false, consentedAt: null });
    expect(live.ai.cloudConsent).toBe(true);
    expect(JSON.stringify(exported)).not.toMatch(/sk-ant|apiKey/i);
  });

  it('rejects files that are not settings exports', () => {
    expect(settingsFromImport({ hello: 'world' })).toBeNull();
    expect(settingsFromImport([])).toBeNull();
  });
});

describe('rulesFingerprint', () => {
  it('changes with every decision-relevant setting and ignores the rest', () => {
    const base = rulesFingerprint(defaultSettings());
    expect(rulesFingerprint(makeSettings((s) => (s.shortsMode = 'block-all')))).not.toBe(base);
    expect(rulesFingerprint(makeSettings((s) => (s.keywords.allowed = ['x'])))).not.toBe(base);
    expect(rulesFingerprint(makeSettings((s) => (s.cacheEpoch = 1)))).not.toBe(base);
    expect(rulesFingerprint(makeSettings((s) => (s.enabled = false)))).toBe(base);
    expect(rulesFingerprint(makeSettings((s) => (s.ai.dailyLimit = 50)))).toBe(base);
  });

  it('changes when a built-in word list changes', () => {
    expect(ruleTablesHash(structuredClone(BUILT_IN_RULE_TABLES))).toBe(BUILT_IN_RULES_HASH);
    const changed = {
      ...BUILT_IN_RULE_TABLES,
      approvable: BUILT_IN_RULE_TABLES.approvable.map((c) =>
        c.id === 'music' ? { ...c, terms: [...c.terms, ['new music term', 0.9]] } : c,
      ),
    };
    expect(ruleTablesHash(changed)).not.toBe(BUILT_IN_RULES_HASH);
  });
});

describe('channel identity and management', () => {
  it('parses URLs, handles, ids and names', () => {
    expect(parseChannelInput('https://www.youtube.com/@NASA')).toMatchObject({ handle: '@nasa' });
    expect(parseChannelInput('https://www.youtube.com/channel/UCLA_DiR1FfKNvjuUpBHmylQ')).toMatchObject({ id: 'UCLA_DiR1FfKNvjuUpBHmylQ' });
    expect(parseChannelInput('@khanacademy')).toMatchObject({ handle: '@khanacademy' });
    expect(parseChannelInput('Khan Academy')).toMatchObject({ name: 'Khan Academy', handle: null, id: null });
    expect(parseChannelInput('https://evil.example/@nasa')).toBeNull();
  });

  it('matches strongly identified channels only by id or handle', () => {
    const entry = { name: 'NASA', handle: '@nasa', id: null };
    expect(channelMatches(entry, { name: 'Anything', handle: '@nasa', id: null })).toBe(true);
    expect(channelMatches(entry, { name: 'NASA', handle: '@nasa_fan', id: null })).toBe(false);
    expect(channelMatches(entry, { name: 'NASA', handle: null, id: null })).toBe(true);
  });

  it('approving removes a block and blocking removes an approval', () => {
    const ref = { name: 'Space Lab', handle: '@spacelab', id: null };
    let s = blockChannel(defaultSettings(), ref);
    expect(s.channels.blocked).toHaveLength(1);
    s = approveChannel(s, ref, 'science');
    expect(s.channels.blocked).toHaveLength(0);
    expect(s.channels.approved[0]).toMatchObject({ key: channelKey(ref), category: 'science' });
    s = blockChannel(s, ref);
    expect(s.channels.approved).toHaveLength(0);
    expect(s.channels.blocked).toHaveLength(1);
  });
});
