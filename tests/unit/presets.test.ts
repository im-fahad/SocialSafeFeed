import { describe, expect, it } from 'vitest';
import { isApprovableCategory } from '../../src/rules/categories';
import { channelKey } from '../../src/rules/channel-identity';
import { CHANNEL_PACKS, isChannelPackId } from '../../src/rules/channel-packs';
import { PRESETS, applyPreset, findPreset, suggestedPacks } from '../../src/rules/presets';
import { enabledCategoryIds, sanitizeSettings } from '../../src/shared/settings';
import { makeSettings } from '../helpers';

/** Categories no preset turns on: a parent chooses these on purpose. */
const NEVER_IN_PRESETS = ['music', 'movies', 'comedy', 'gaming', 'entertainment', 'fashion'];

describe('preset data', () => {
  it('lists Islamic only in the halal profile; the others offer it as an option', () => {
    for (const p of PRESETS) expect((p.categories as readonly string[]).includes('islamic'), p.id).toBe(p.islamicAlways);
  });

  it('uses known categories and packs only', () => {
    for (const p of PRESETS) {
      for (const c of p.categories) expect(isApprovableCategory(c), `${p.id}: ${c}`).toBe(true);
      for (const id of [...p.packs, ...p.banglaPacks]) expect(isChannelPackId(id), `${p.id}: ${id}`).toBe(true);
      expect(new Set(p.categories).size).toBe(p.categories.length);
    }
  });

  it('leaves out entertainment categories, and music, which would contradict the music filter', () => {
    for (const p of PRESETS) {
      for (const c of NEVER_IN_PRESETS) expect(p.categories, p.id).not.toContain(c);
    }
  });

  it('is stricter for younger children', () => {
    const young = findPreset('young-child');
    expect(young.strictness).toBe('maximum');
    expect(young.shortsMode).toBe('block-all');
    expect(young.restrictedMode).toBe('strict');
    expect(findPreset('child').shortsMode).toBe('block-all');
    expect(young.categories).not.toContain('news');
  });
});

describe('applyPreset', () => {
  it('sets exactly the preset categories and turns every safety filter on', () => {
    const loose = makeSettings((s) => {
      s.enabled = false;
      s.blockMusic = false;
      s.blockDance = false;
      s.thumbnailAnalysis = false;
      s.categories.gaming = true;
      s.categories.music = true;
      s.strictness = 'standard';
    });
    for (const preset of PRESETS) {
      const { settings } = applyPreset(loose, preset, { islamic: false, packs: [] });
      // Only the halal profile lists Islamic itself; for the others it is the option, off here.
      const expected: readonly string[] = preset.categories;
      expect(enabledCategoryIds(settings).sort(), preset.id).toEqual([...expected].sort());
      expect(settings).toMatchObject({
        enabled: true,
        blockMusic: true,
        blockDance: true,
        thumbnailAnalysis: true,
        strictness: preset.strictness,
        shortsMode: preset.shortsMode,
        restrictedMode: preset.restrictedMode,
        setupDone: true,
      });
    }
  });

  it('adds Islamic content when asked, and always for the halal preset', () => {
    const young = findPreset('young-child');
    expect(applyPreset(makeSettings(), young, { islamic: true, packs: [] }).settings.categories.islamic).toBe(true);
    expect(applyPreset(makeSettings(), young, { islamic: false, packs: [] }).settings.categories.islamic).toBe(false);
    expect(applyPreset(makeSettings(), findPreset('adult-halal'), { islamic: false, packs: [] }).settings.categories.islamic).toBe(true);
  });

  it('adds the chosen packs and their categories', () => {
    const { settings, packs } = applyPreset(makeSettings(), findPreset('young-child'), { islamic: false, packs: ['young-children', 'young-children'] }, 5);
    expect(packs).toHaveLength(1);
    const pack = CHANNEL_PACKS.find((p) => p.id === 'young-children');
    expect(packs[0]?.result.added).toBe(pack?.channels.length);
    expect(settings.channels.approved.every((a) => a.pack === 'young-children' && a.addedAt === 5)).toBe(true);
    expect(settings.categories.cartoons).toBe(true);
  });

  it('keeps blocked channels, keyword rules, websites, language, privacy and AI settings', () => {
    const ref = { name: 'Nope', handle: '@nope', id: null };
    const before = makeSettings((s) => {
      s.channels.blocked = [{ ...ref, key: channelKey(ref), addedAt: 1 }];
      s.keywords.blocked = ['badword'];
      s.sites = { facebook: true, instagram: true, tiktok: false, custom: [] };
      s.uiLanguage = 'bn';
      s.privacy.historyRetentionDays = 30;
      s.ai.dailyLimit = 77;
    });
    const { settings } = applyPreset(before, findPreset('teen'), { islamic: true, packs: ['science'] });
    expect(settings.channels.blocked).toEqual(before.channels.blocked);
    expect(settings.keywords).toEqual(before.keywords);
    expect(settings.sites).toEqual(before.sites);
    expect(settings.uiLanguage).toBe('bn');
    expect(settings.privacy).toEqual(before.privacy);
    expect(settings.ai).toEqual(before.ai);
  });

  it('does not change the settings it was given', () => {
    const before = makeSettings();
    const copy = structuredClone(before);
    applyPreset(before, findPreset('child'), { islamic: true, packs: ['science', 'nature'] });
    expect(before).toEqual(copy);
  });
});

describe('suggestedPacks', () => {
  it('adds the Islamic pack when Islamic content is included', () => {
    expect(suggestedPacks(findPreset('young-child'), false, 'en')).toEqual(['young-children']);
    expect(suggestedPacks(findPreset('young-child'), true, 'en')).toEqual(['young-children', 'islamic']);
    expect(suggestedPacks(findPreset('adult-halal'), false, 'en')).toContain('islamic');
  });

  it('adds Bangla packs for a Bangla interface, without repeats', () => {
    const bn = suggestedPacks(findPreset('adult-halal'), true, 'bn');
    expect(bn).toEqual(expect.arrayContaining(['bangla-learning', 'bangla-news']));
    expect(new Set(bn).size).toBe(bn.length);
    expect(suggestedPacks(findPreset('teen'), false, 'en')).not.toContain('bangla-learning');
  });
});

describe('setupDone', () => {
  it('starts false and survives storage', () => {
    expect(makeSettings().setupDone).toBe(false);
    expect(sanitizeSettings({ setupDone: true }).setupDone).toBe(true);
    expect(sanitizeSettings({ setupDone: 'yes' }).setupDone).toBe(false);
  });
});
