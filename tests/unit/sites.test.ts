/**
 * Facebook ids and links, platform detection, and the custom-website list.
 */
import { describe, expect, it } from 'vitest';
import { thumbnailUrl } from '../../src/background/thumbnail-loader';
import { defaultSettings, rulesFingerprint, sanitizeSettings } from '../../src/shared/settings';
import { MAX_CUSTOM_SITES, matchesCustomSite, normalizeSiteHost, parseSiteInput, siteOrigins } from '../../src/shared/sites';
import { facebookThumbnailUrl, facebookVideoFromUrl, isFacebookItemId } from '../../src/shared/utils/facebook';
import { hasThumbnailSource, isItemId, platformOfId } from '../../src/shared/utils/platform';
import { vid } from '../helpers';

const FB_IMG = 'https://scontent.fdac207-1.fna.fbcdn.net/v/t15.5256-10/95813_n.jpg?stp=dst-jpg&oh=00_abc&oe=6800AAAA';

describe('Facebook links', () => {
  it.each([
    ['/reel/2129277550987850/', { id: 'fb:2129277550987850', isReel: true }],
    ['https://www.facebook.com/reel/1329412219373389/?s=fb_shorts_tab', { id: 'fb:1329412219373389', isReel: true }],
    ['/100015351257820/videos/1888637352331132/?__so__=discover', { id: 'fb:1888637352331132', isReel: false }],
    ['/videos/1888637352331132', { id: 'fb:1888637352331132', isReel: false }],
    ['/SomePage/videos/a-nice-title/1888637352331132/', { id: 'fb:1888637352331132', isReel: false }],
    ['/watch/?v=1979389326376673', { id: 'fb:1979389326376673', isReel: false }],
    ['/watch/live/?v=1979389326376673&ref=watch', { id: 'fb:1979389326376673', isReel: false }],
    ['https://web.facebook.com/reel/2129277550987850', { id: 'fb:2129277550987850', isReel: true }],
  ])('reads %s', (href, expected) => {
    expect(facebookVideoFromUrl(href)).toEqual(expected);
  });

  it.each([
    '/reel/',
    '/reel/?s=bookmark',
    '/watch/',
    '/watch/100063581979738/',
    '/watch/live/?ref=watch',
    '/hashtag/funny',
    '/100015351257820/',
    '/photo/?fbid=123456789',
    'https://evil.example/reel/2129277550987850/',
    'https://www.facebook.com.evil.example/reel/2129277550987850/',
    '/reel/12ab/',
    null,
  ])('ignores %s', (href) => {
    expect(facebookVideoFromUrl(href)).toBeNull();
  });

  it('recognises Facebook ids and keeps them apart from YouTube ids', () => {
    expect(isFacebookItemId('fb:2129277550987850')).toBe(true);
    expect(isFacebookItemId('fb:12')).toBe(false);
    expect(isFacebookItemId('2129277550987850')).toBe(false);
    expect(isItemId('fb:2129277550987850')).toBe(true);
    expect(isItemId(vid(1))).toBe(true);
    expect(isItemId('fb:abc')).toBe(false);
    expect(platformOfId('fb:2129277550987850')).toBe('facebook');
    expect(platformOfId(vid(1))).toBe('youtube');
  });

  it('accepts thumbnails only from Facebook’s image CDN over https', () => {
    expect(facebookThumbnailUrl(FB_IMG)).toBe(FB_IMG);
    expect(facebookThumbnailUrl('http://scontent.xx.fbcdn.net/a.jpg')).toBeNull();
    expect(facebookThumbnailUrl('https://fbcdn.net.evil.example/a.jpg')).toBeNull();
    expect(facebookThumbnailUrl('https://evil.example/?u=.fbcdn.net')).toBeNull();
    expect(facebookThumbnailUrl('https://user:pw@scontent.xx.fbcdn.net/a.jpg')).toBeNull();
    expect(facebookThumbnailUrl(`https://scontent.xx.fbcdn.net/${'a'.repeat(3000)}`)).toBeNull();
    expect(facebookThumbnailUrl(42)).toBeNull();
  });

  it('knows when there is a thumbnail to check', () => {
    expect(hasThumbnailSource({ videoId: vid(1) })).toBe(true);
    expect(hasThumbnailSource({ videoId: 'fb:2129277550987850' })).toBe(false);
    expect(hasThumbnailSource({ videoId: 'fb:2129277550987850', thumbnailUrl: FB_IMG })).toBe(true);
  });

  it('fetches YouTube thumbnails by id and Facebook ones only from the CDN', () => {
    expect(thumbnailUrl({ videoId: vid(1) })).toBe(`https://i.ytimg.com/vi/${vid(1)}/mqdefault.jpg`);
    expect(thumbnailUrl({ videoId: 'fb:2129277550987850', thumbnailUrl: FB_IMG })).toBe(FB_IMG);
    expect(() => thumbnailUrl({ videoId: 'fb:2129277550987850' })).toThrow(/No thumbnail/);
    expect(() => thumbnailUrl({ videoId: 'fb:2129277550987850', thumbnailUrl: 'https://evil.example/a.jpg' })).toThrow();
    expect(() => thumbnailUrl({ videoId: '../../etc' })).toThrow(/Invalid/);
  });
});

describe('custom websites', () => {
  it.each([
    ['example.com', 'example.com'],
    ['  Example.COM  ', 'example.com'],
    ['www.example.com', 'example.com'],
    ['https://www.example.com/videos?id=3', 'example.com'],
    ['http://news.example.co.uk/', 'news.example.co.uk'],
    ['bücher.example', 'xn--bcher-kva.example'],
  ])('reads %s as %s', (input, host) => {
    expect(normalizeSiteHost(input)).toBe(host);
  });

  it.each([
    '',
    'localhost',
    'example',
    '192.168.1.10',
    '[::1]',
    'ftp://example.com',
    'javascript:alert(1)',
    'exa mple.com',
    'youtube.com',
    'm.youtube.com',
    'facebook.com',
    'www.facebook.com',
    'fb.watch',
  ])('rejects %s', (input) => {
    expect(parseSiteInput(input).ok).toBe(false);
  });

  it('explains why YouTube and Facebook cannot be added', () => {
    const parsed = parseSiteInput('https://www.youtube.com/');
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.error).toMatch(/own settings/);
  });

  it('asks for the site and its subdomains, and matches pages on them', () => {
    expect(siteOrigins('example.com')).toEqual(['https://example.com/*', 'https://*.example.com/*']);
    expect(matchesCustomSite('example.com', ['example.com'])).toBe(true);
    expect(matchesCustomSite('news.example.com', ['example.com'])).toBe(true);
    expect(matchesCustomSite('badexample.com', ['example.com'])).toBe(false);
    expect(matchesCustomSite('example.com.evil.test', ['example.com'])).toBe(false);
  });

  it('stores sites safely: off by default, cleaned, de-duplicated and capped', () => {
    expect(defaultSettings().sites).toEqual({ facebook: false, instagram: false, tiktok: false, custom: [] });
    const many = Array.from({ length: MAX_CUSTOM_SITES + 10 }, (_, i) => `site${String(i)}.example`);
    const s = sanitizeSettings({ sites: { facebook: 'yes', instagram: 1, tiktok: null, custom: ['WWW.Example.com', 'example.com', 'youtube.com', 'instagram.com', 42, ...many] } });
    expect(s.sites.facebook).toBe(false);
    expect(s.sites.instagram).toBe(false);
    expect(s.sites.tiktok).toBe(false);
    expect(s.sites.custom[0]).toBe('example.com');
    expect(s.sites.custom).not.toContain('youtube.com');
    expect(s.sites.custom).toHaveLength(MAX_CUSTOM_SITES);
    expect(s.sites.custom).not.toContain('instagram.com');
    expect(sanitizeSettings({ sites: { facebook: true, tiktok: true } }).sites).toEqual({ facebook: true, instagram: false, tiktok: true, custom: [] });
  });

  it('does not invalidate cached decisions when the site list changes', () => {
    const a = defaultSettings();
    const b = { ...a, sites: { facebook: true, instagram: true, tiktok: true, custom: ['example.com'] } };
    expect(rulesFingerprint(b)).toBe(rulesFingerprint(a));
  });
});
