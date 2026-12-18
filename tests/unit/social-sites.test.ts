/**
 * Instagram and TikTok ids and links, their thumbnails and permissions, and what their content
 * scripts may ask the service worker.
 */
import { describe, expect, it } from 'vitest';
import { desiredScripts, SCRIPT_IDS } from '../../src/background/site-scripts';
import { thumbnailUrl } from '../../src/background/thumbnail-loader';
import { contentSenderSite, restrictToSite, sanitizeVideoMetadata, validateRuntimeRequest, type ContentSite } from '../../src/shared/messages';
import {
  FACEBOOK_PERMISSION_ORIGINS,
  INSTAGRAM_ORIGINS,
  INSTAGRAM_PERMISSION_ORIGINS,
  TIKTOK_ORIGINS,
  TIKTOK_PERMISSION_ORIGINS,
  originsToRelease,
  parseSiteInput,
} from '../../src/shared/sites';
import type { SiteSettings } from '../../src/shared/types';
import { instagramMediaFromUrl, instagramThumbnailUrl, instagramUserFromUrl, isInstagramItemId } from '../../src/shared/utils/instagram';
import { hasThumbnailSource, isItemId, itemThumbnailUrl, platformOfId } from '../../src/shared/utils/platform';
import { isTikTokItemId, tiktokThumbnailUrl, tiktokUserFromUrl, tiktokVideoFromUrl } from '../../src/shared/utils/tiktok';
import { vid } from '../helpers';

const IG = 'ig:DhFmpFsgefK';
const TT = 'tt:7702838972115897621';
const IG_IMG = 'https://scontent.cdninstagram.com/v/t51.2885-15/1_n.jpg?stp=dst-jpg&oh=00_abc';
const IG_FB_IMG = 'https://instagram.fdac207-1.fna.fbcdn.net/v/t51.2885-15/2_n.jpg';
const TT_IMG = 'https://p16-common-sign.tiktokcdn.com/tos-alisg-p-0037/abc~tplv-tiktokx-origin.image';

describe('Instagram links', () => {
  it.each([
    ['/p/DhFmpFsgefK/', { id: IG, isReel: false }],
    ['/reel/DhFmpFsgefK/', { id: IG, isReel: true }],
    ['/sample.account/reel/DhFmpFsgefK/', { id: IG, isReel: true }],
    ['/sample_account/p/DhFmpFsgefK/', { id: IG, isReel: false }],
    ['/reels/DhFmpFsgefK/', { id: IG, isReel: true }],
    ['/p/DhFmpFsgefK/c/18123456789012345/', { id: IG, isReel: false }],
    ['https://www.instagram.com/reel/Dg2L4PnSyI4/?igsh=abc', { id: 'ig:Dg2L4PnSyI4', isReel: true }],
    ['/tv/Df147tCiAyB', { id: 'ig:Df147tCiAyB', isReel: false }],
  ])('reads %s', (href, expected) => {
    expect(instagramMediaFromUrl(href)).toEqual(expected);
  });

  it.each([
    '/sample_account/',
    '/sample_account/reels/',
    '/reels/audio/1234567890/',
    '/explore/tags/comedy/',
    '/p/DhFmpFsgefK/liked_by/',
    '/p/abc/',
    '/stories/sample_account/3456789012345678901/',
    'https://www.instagram.com.evil.example/p/DhFmpFsgefK/',
    'https://evil.example/p/DhFmpFsgefK/',
    'javascript:alert(1)',
    '',
    null,
  ])('ignores %s', (href) => {
    expect(instagramMediaFromUrl(href)).toBeNull();
  });

  it('reads the account a link names', () => {
    expect(instagramUserFromUrl('/Sample.Account/')).toBe('sample.account');
    expect(instagramUserFromUrl('/sample_account/reels/')).toBe('sample_account');
    expect(instagramUserFromUrl('/sample_account/reel/DhFmpFsgefK/')).toBe('sample_account');
    expect(instagramUserFromUrl('/reel/DhFmpFsgefK/')).toBeNull();
    expect(instagramUserFromUrl('/explore/')).toBeNull();
    expect(instagramUserFromUrl('/p/DhFmpFsgefK/')).toBeNull();
    expect(instagramUserFromUrl('/explore/tags/comedy/')).toBeNull();
  });

  it('accepts thumbnails only from Instagram image servers', () => {
    expect(instagramThumbnailUrl(IG_IMG)).toBe(IG_IMG);
    expect(instagramThumbnailUrl(IG_FB_IMG)).toBe(IG_FB_IMG);
    expect(instagramThumbnailUrl('http://scontent.cdninstagram.com/a.jpg')).toBeNull();
    expect(instagramThumbnailUrl('https://cdninstagram.com.evil.example/a.jpg')).toBeNull();
    expect(instagramThumbnailUrl('https://user:pw@scontent.cdninstagram.com/a.jpg')).toBeNull();
    expect(instagramThumbnailUrl(TT_IMG)).toBeNull();
  });
});

describe('TikTok links', () => {
  it.each([
    ['/@sample.user/video/7702838972115897621', { id: TT, isReel: true }],
    ['https://www.tiktok.com/@sample_user/video/7702838972115897621?is_from_webapp=1', { id: TT, isReel: true }],
    ['/@sample_user/photo/7702838972115897621', { id: TT, isReel: false }],
  ])('reads %s', (href, expected) => {
    expect(tiktokVideoFromUrl(href)).toEqual(expected);
  });

  it.each([
    '/@sample_user',
    '/foryou',
    '/explore',
    '/tag/comedy',
    '/music/original-sound-7699384598516157205',
    '/@sample_user/video/123',
    'https://www.tiktok.com.evil.example/@a/video/7702838972115897621',
    null,
  ])('ignores %s', (href) => {
    expect(tiktokVideoFromUrl(href)).toBeNull();
  });

  it('reads the account a link names', () => {
    expect(tiktokUserFromUrl('/@Sample.User')).toBe('sample.user');
    expect(tiktokUserFromUrl('https://www.tiktok.com/@sample_user/video/7702838972115897621')).toBe('sample_user');
    expect(tiktokUserFromUrl('/@')).toBeNull();
    expect(tiktokUserFromUrl('/tag/comedy')).toBeNull();
  });

  it('accepts thumbnails only from TikTok image servers', () => {
    expect(tiktokThumbnailUrl(TT_IMG)).toBe(TT_IMG);
    expect(tiktokThumbnailUrl('https://p16-sign.tiktokcdn-us.com/a.jpeg')).toBe('https://p16-sign.tiktokcdn-us.com/a.jpeg');
    expect(tiktokThumbnailUrl('https://tiktokcdn.com.evil.example/a.jpg')).toBeNull();
    expect(tiktokThumbnailUrl(IG_IMG)).toBeNull();
  });
});

describe('platforms', () => {
  it('tells every platform apart', () => {
    expect(isInstagramItemId(IG)).toBe(true);
    expect(isTikTokItemId(TT)).toBe(true);
    expect(isItemId(IG) && isItemId(TT)).toBe(true);
    expect(isItemId('ig:../a')).toBe(false);
    expect(isItemId('tt:12')).toBe(false);
    expect(platformOfId(IG)).toBe('instagram');
    expect(platformOfId(TT)).toBe('tiktok');
    expect(platformOfId(vid(1))).toBe('youtube');
  });

  it('keeps a page thumbnail only on the platform’s own image servers', () => {
    expect(itemThumbnailUrl(IG, IG_IMG)).toBe(IG_IMG);
    expect(itemThumbnailUrl(IG, TT_IMG)).toBeNull();
    expect(itemThumbnailUrl(TT, TT_IMG)).toBe(TT_IMG);
    expect(itemThumbnailUrl(vid(1), IG_IMG)).toBeNull();
    expect(thumbnailUrl({ videoId: TT, thumbnailUrl: TT_IMG })).toBe(TT_IMG);
    expect(() => thumbnailUrl({ videoId: IG, thumbnailUrl: TT_IMG })).toThrow();
    expect(hasThumbnailSource({ videoId: IG })).toBe(false);
  });
});

describe('Instagram and TikTok settings', () => {
  const sites = (more: Partial<SiteSettings>): SiteSettings => ({ facebook: false, instagram: false, tiktok: false, custom: [], ...more });
  const granted = (origins: readonly string[]) => {
    const set = new Set(origins);
    return (wanted: readonly string[]) => Promise.resolve(wanted.every((o) => set.has(o)));
  };

  it('registers each site only when it is on and every permission is granted', async () => {
    const all = granted([...INSTAGRAM_PERMISSION_ORIGINS, ...TIKTOK_PERMISSION_ORIGINS]);
    expect(await desiredScripts(sites({}), all)).toEqual([]);
    const both = await desiredScripts(sites({ instagram: true, tiktok: true }), all);
    expect(both.map((s) => [s.id, s.matches, s.js, s.css])).toEqual([
      [SCRIPT_IDS.instagram, [...INSTAGRAM_ORIGINS], ['content-instagram.js'], ['content-instagram.css']],
      [SCRIPT_IDS.tiktok, [...TIKTOK_ORIGINS], ['content-tiktok.js'], ['content-tiktok.css']],
    ]);
    expect(await desiredScripts(sites({ instagram: true }), granted([...INSTAGRAM_ORIGINS]))).toEqual([]);
  });

  it('keeps Facebook’s image server while another site that uses it is on', () => {
    expect(originsToRelease('facebook', sites({ facebook: true, instagram: true }))).not.toContain('https://*.fbcdn.net/*');
    expect(originsToRelease('facebook', sites({ facebook: true }))).toEqual([...FACEBOOK_PERMISSION_ORIGINS]);
    expect(originsToRelease('instagram', sites({ instagram: true, facebook: true }))).toEqual(['https://www.instagram.com/*', 'https://*.cdninstagram.com/*']);
    expect(originsToRelease('tiktok', sites({ tiktok: true, instagram: true }))).toEqual([...TIKTOK_PERMISSION_ORIGINS]);
  });

  it('does not take Instagram or TikTok as a custom website', () => {
    expect(parseSiteInput('instagram.com').ok).toBe(false);
    expect(parseSiteInput('https://www.tiktok.com/foryou').ok).toBe(false);
  });
});

describe('Instagram and TikTok content scripts', () => {
  const EXT = 'abcdefghijklmnopabcdefghijklmnop';
  const sender = (url: string) => ({ id: EXT, url, tab: { id: 1 }, frameId: 0 });

  it('knows which site sent a message', () => {
    expect(contentSenderSite(sender('https://www.instagram.com/reels/DhFmpFsgefK/'), EXT)).toBe('instagram');
    expect(contentSenderSite(sender('https://www.tiktok.com/foryou'), EXT)).toBe('tiktok');
    expect(contentSenderSite(sender('https://instagram.com.evil.example/'), EXT)).toBe('web');
  });

  it('keeps their thumbnails and sources', () => {
    expect(sanitizeVideoMetadata({ videoId: IG, title: 'A reel', source: 'instagram-feed', thumbnailUrl: IG_IMG })).toMatchObject({
      source: 'instagram-feed',
      thumbnailUrl: IG_IMG,
    });
    expect(sanitizeVideoMetadata({ videoId: TT, title: 'x', source: 'tiktok-player', thumbnailUrl: IG_IMG })).not.toHaveProperty('thumbnailUrl');
    expect(sanitizeVideoMetadata({ videoId: TT, title: 'x', source: 'tiktok-player' })?.source).toBe('tiktok-player');
  });

  it('lets each site ask only about its own videos, and count time and reels', () => {
    const batch = validateRuntimeRequest({
      type: 'classify-batch',
      rulesVersion: 'v',
      items: [
        { videoId: vid(1), title: 'yt' },
        { videoId: IG, title: 'ig' },
        { videoId: TT, title: 'tt' },
      ],
    });
    if (batch?.type !== 'classify-batch') throw new Error('expected a batch');
    const ids = (site: ContentSite) => {
      const r = restrictToSite(batch, site);
      return r?.type === 'classify-batch' ? r.items.map((i) => i.videoId) : null;
    };
    expect(ids('instagram')).toEqual([IG]);
    expect(ids('tiktok')).toEqual([TT]);
    expect(ids('facebook')).toEqual([]);
    expect(restrictToSite({ type: 'usage-tick', seconds: 5 }, 'tiktok')).not.toBeNull();
    expect(restrictToSite({ type: 'short-viewed', videoId: TT }, 'tiktok')).not.toBeNull();
    expect(restrictToSite({ type: 'short-viewed', videoId: IG }, 'tiktok')).toBeNull();
  });
});
