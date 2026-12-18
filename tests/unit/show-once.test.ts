/** "Show once" eligibility and grants, and the Chrome policy files on the protection page. */
import { describe, expect, it } from 'vitest';
import { chromePolicies, isWebStoreInstall, macProfile, windowsReg, WEB_STORE_UPDATE_URL } from '../../src/shared/chrome-policy';
import { SHOW_ONCE_MS, canShowOnce, sanitizeGrants, shownOnce, withGrant } from '../../src/shared/show-once';
import type { DecisionSummary, FinalDecision, ReasonCode } from '../../src/shared/types';
import { vid } from '../helpers';

function summary(decision: FinalDecision, reasonCode: ReasonCode): DecisionSummary {
  return { videoId: vid(1), decision, category: null, confidence: 0.2, reasonCode, reason: 'r' };
}

describe('canShowOnce', () => {
  it('allows videos hidden only for not being approved', () => {
    expect(canShowOnce(summary('UNKNOWN', 'no-category'))).toBe(true);
    expect(canShowOnce(summary('UNKNOWN', 'low-confidence'))).toBe(true);
    expect(canShowOnce(summary('UNKNOWN', 'metadata-missing'))).toBe(true);
    expect(canShowOnce(summary('BLOCKED', 'category-disabled'))).toBe(true);
  });

  it('never allows safety blocks, errors or already allowed videos', () => {
    const refused: ReasonCode[] = ['blocked-term', 'channel-blocked', 'risk', 'restricted-category', 'shorts-disabled', 'ai-risk', 'ai-disagrees', 'classifier-error'];
    for (const code of refused) expect(canShowOnce(summary('BLOCKED', code)), code).toBe(false);
    expect(canShowOnce(summary('ERROR', 'no-category'))).toBe(false);
    expect(canShowOnce(summary('ALLOWED', 'category-match'))).toBe(false);
  });

  it('turns the decision into ALLOWED with its own reason code', () => {
    expect(shownOnce(summary('UNKNOWN', 'no-category'))).toMatchObject({ decision: 'ALLOWED', reasonCode: 'shown-once' });
  });
});

describe('grants', () => {
  it('expire after the show-once window', () => {
    const now = 1_000;
    const grants = withGrant({}, vid(1), now);
    expect(sanitizeGrants(grants, now + SHOW_ONCE_MS - 1)).toHaveProperty(vid(1));
    expect(sanitizeGrants(grants, now + SHOW_ONCE_MS)).toEqual({});
  });

  it('drops malformed entries and keeps the list short', () => {
    expect(sanitizeGrants('x', 0)).toEqual({});
    expect(sanitizeGrants({ a: 'soon', [vid(2)]: 50, ['x'.repeat(100)]: 50 }, 0)).toEqual({ [vid(2)]: 50 });
    let grants = {};
    for (let i = 0; i < 80; i++) grants = withGrant(grants, vid(i), i);
    expect(Object.keys(grants)).toHaveLength(50);
    expect(grants).toHaveProperty(vid(79));
  });
});

describe('Chrome policy files', () => {
  const unpacked = { blockExtensionsPage: true, youtubeRestrict: 'off', storeExtensionId: null } as const;
  const store = { blockExtensionsPage: false, youtubeRestrict: 'off', storeExtensionId: 'abcdefghijklmnopabcdefghijklmnop' } as const;

  it('always closes Incognito, Guest and new profiles', () => {
    const names = chromePolicies({ blockExtensionsPage: false, youtubeRestrict: 'off', storeExtensionId: null }).map((p) => p.name);
    expect(names).toEqual(['IncognitoModeAvailability', 'BrowserGuestModeEnabled', 'BrowserAddPersonEnabled']);
  });

  it('only force-installs and turns off DevTools for a Web Store copy', () => {
    const forUnpacked = chromePolicies(unpacked).map((p) => p.name);
    expect(forUnpacked).not.toContain('DeveloperToolsAvailability');
    expect(forUnpacked).not.toContain('ExtensionInstallForcelist');
    expect(forUnpacked).toContain('URLBlocklist');

    const forStore = chromePolicies(store);
    expect(forStore.find((p) => p.name === 'ExtensionInstallForcelist')?.value).toEqual([`${store.storeExtensionId};${WEB_STORE_UPDATE_URL}`]);
    expect(forStore.find((p) => p.name === 'DeveloperToolsAvailability')?.value).toBe(2);
    expect(chromePolicies({ ...store, storeExtensionId: 'not-an-id' }).map((p) => p.name)).not.toContain('ExtensionInstallForcelist');
  });

  it('forces YouTube Restricted Mode when it is on', () => {
    const value = (mode: 'off' | 'moderate' | 'strict') =>
      chromePolicies({ ...unpacked, youtubeRestrict: mode }).find((p) => p.name === 'ForceYouTubeRestrict')?.value;
    expect(value('strict')).toBe(2);
    expect(value('moderate')).toBe(1);
    expect(value('off')).toBeUndefined();
  });

  it('writes a macOS profile with the Chrome payload', () => {
    const xml = macProfile(store, { profileUuid: '11111111-2222-4333-8444-555555555555', payloadUuid: '66666666-7777-4888-9999-aaaaaaaaaaaa' });
    expect(xml).toContain('<string>com.google.Chrome</string>');
    expect(xml).toContain('<key>IncognitoModeAvailability</key>\n      <integer>1</integer>');
    expect(xml).toContain('<key>BrowserGuestModeEnabled</key>\n      <false/>');
    expect(xml).toContain(`<string>${store.storeExtensionId};${WEB_STORE_UPDATE_URL}</string>`);
    expect(xml).toContain('66666666-7777-4888-9999-AAAAAAAAAAAA');
    expect(() => macProfile(store, { profileUuid: 'x', payloadUuid: 'y' })).toThrow();
  });

  it('writes a Windows registry file with lists under their own keys', () => {
    const reg = windowsReg(unpacked);
    expect(reg.startsWith('Windows Registry Editor Version 5.00\r\n')).toBe(true);
    expect(reg).toContain('[HKEY_LOCAL_MACHINE\\SOFTWARE\\Policies\\Google\\Chrome]\r\n"IncognitoModeAvailability"=dword:00000001');
    expect(reg).toContain('"BrowserGuestModeEnabled"=dword:00000000');
    expect(reg).toContain('[HKEY_LOCAL_MACHINE\\SOFTWARE\\Policies\\Google\\Chrome\\URLBlocklist]\r\n"1"="chrome://extensions"');
    expect(reg).not.toContain('\n\n');
  });

  it('recognises a Web Store install from its update URL', () => {
    expect(isWebStoreInstall(WEB_STORE_UPDATE_URL)).toBe(true);
    expect(isWebStoreInstall(undefined)).toBe(false);
    expect(isWebStoreInstall('https://clients2.google.com.evil.test/crx')).toBe(false);
    expect(isWebStoreInstall('not a url')).toBe(false);
  });
});
