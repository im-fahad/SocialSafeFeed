/** The YouTube-Restrict header rule and the Restricted Mode setting. */
import { describe, expect, it } from 'vitest';
import {
  RESTRICT_HEADER,
  RESTRICT_RULE_ID,
  effectiveRestrictedMode,
  installedRestriction,
  restrictRules,
  syncRestrictedMode,
  type DynamicRulesApi,
} from '../../src/background/restricted-mode';
import { defaultSettings, rulesFingerprint, sanitizeSettings } from '../../src/shared/settings';

function fakeRules(): DynamicRulesApi & { rules: chrome.declarativeNetRequest.Rule[]; fail: boolean } {
  const api = {
    rules: [] as chrome.declarativeNetRequest.Rule[],
    fail: false,
    updateDynamicRules({ removeRuleIds = [], addRules = [] }: chrome.declarativeNetRequest.UpdateRuleOptions): Promise<void> {
      if (api.fail) return Promise.reject(new Error('quota'));
      api.rules = [...api.rules.filter((r) => !removeRuleIds.includes(r.id)), ...addRules];
      return Promise.resolve();
    },
    getDynamicRules: () => Promise.resolve(api.rules),
  };
  return api;
}

describe('restrictRules', () => {
  it('sets the header on YouTube page loads and API calls', () => {
    const [rule, ...rest] = restrictRules('strict');
    expect(rest).toEqual([]);
    expect(rule?.action).toEqual({ type: 'modifyHeaders', requestHeaders: [{ header: RESTRICT_HEADER, operation: 'set', value: 'Strict' }] });
    expect(rule?.condition.requestDomains).toContain('www.youtube.com');
    // Without main_frame, a rule skips page loads by default.
    expect(rule?.condition.resourceTypes).toEqual(expect.arrayContaining(['main_frame', 'xmlhttprequest']));
    expect(restrictRules('moderate')[0]?.action.requestHeaders?.[0]?.value).toBe('Moderate');
    expect(restrictRules('off')).toEqual([]);
  });

  it('is off while filtering is off', () => {
    expect(effectiveRestrictedMode({ enabled: false, restrictedMode: 'strict' })).toBe('off');
    expect(effectiveRestrictedMode({ enabled: true, restrictedMode: 'moderate' })).toBe('moderate');
  });
});

describe('syncRestrictedMode', () => {
  it('replaces its own rule and leaves no duplicate', async () => {
    const api = fakeRules();
    await syncRestrictedMode(api, 'strict');
    await syncRestrictedMode(api, 'moderate');
    expect(api.rules.filter((r) => r.id === RESTRICT_RULE_ID)).toHaveLength(1);
    expect(await installedRestriction(api)).toBe('Moderate');
    await syncRestrictedMode(api, 'off');
    expect(await installedRestriction(api)).toBeNull();
  });

  it('reports a failure instead of hiding it', async () => {
    const api = fakeRules();
    api.fail = true;
    await expect(syncRestrictedMode(api, 'strict')).rejects.toThrow('quota');
  });
});

describe('restrictedMode setting', () => {
  it('defaults to strict, also for settings saved before it existed', () => {
    expect(defaultSettings().restrictedMode).toBe('strict');
    const older: Record<string, unknown> = { ...defaultSettings() };
    delete older['restrictedMode'];
    expect(sanitizeSettings(older).restrictedMode).toBe('strict');
    expect(sanitizeSettings({ ...older, restrictedMode: 'loose' }).restrictedMode).toBe('strict');
    expect(sanitizeSettings({ ...older, restrictedMode: 'off' }).restrictedMode).toBe('off');
  });

  it('does not invalidate cached decisions when it changes', () => {
    const s = defaultSettings();
    expect(rulesFingerprint({ ...s, restrictedMode: 'off' })).toBe(rulesFingerprint(s));
  });
});
