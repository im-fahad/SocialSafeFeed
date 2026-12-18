import { describe, expect, it } from 'vitest';
import {
  contentSenderSite,
  isAdminRequest,
  isContentRequest,
  isExtensionPageSender,
  isYouTubeContentSender,
  parseTabRequest,
  restrictToSite,
  sanitizeVideoMetadata,
  validateRuntimeRequest,
  type ContentSite,
} from '../../src/shared/messages';
import { vid } from '../helpers';

const EXT = 'test-extension-id';
const ORIGIN = `chrome-extension://${EXT}/`;

describe('validateRuntimeRequest', () => {
  it('rejects anything that is not one of our messages', () => {
    expect(validateRuntimeRequest(null)).toBeNull();
    expect(validateRuntimeRequest('classify-batch')).toBeNull();
    expect(validateRuntimeRequest({ type: 'eval', code: 'alert(1)' })).toBeNull();
    expect(validateRuntimeRequest({ type: 'classify-by-id', videoId: 'not-an-id' })).toBeNull();
  });

  it('cleans and clamps untrusted video metadata', () => {
    const req = validateRuntimeRequest({
      type: 'classify-batch',
      rulesVersion: 'e1-abc',
      items: [
        { videoId: vid(1), title: `  <b>${'x'.repeat(1000)}</b>  `, channel: { name: 'A', handle: '@Some.Handle', id: 'bogus' }, isShort: 'yes' },
        { videoId: '../../etc', title: 'bad id' },
        'garbage',
      ],
    });
    expect(req?.type).toBe('classify-batch');
    if (req?.type !== 'classify-batch') return;
    expect(req.items).toHaveLength(1);
    const [item] = req.items;
    expect(item?.title.length).toBeLessThanOrEqual(300);
    expect(item?.channel.handle).toBe('@some.handle');
    expect(item?.channel.id).toBeNull();
    expect(item?.isShort).toBe(false);
    expect(item?.source).toBe('feed');
  });

  it('caps batch size and sanitises the rules version', () => {
    const items = Array.from({ length: 100 }, (_, i) => ({ videoId: vid(i), title: 't' }));
    const req = validateRuntimeRequest({ type: 'classify-batch', rulesVersion: '<script>', items });
    if (req?.type !== 'classify-batch') throw new Error('expected batch');
    expect(req.items.length).toBe(24);
    expect(req.rulesVersion).toBe('');
  });

  it('drops fallback metadata that describes a different video', () => {
    const req = validateRuntimeRequest({ type: 'classify-by-id', videoId: vid(1), fallback: { videoId: vid(2), title: 'other' } });
    if (req?.type !== 'classify-by-id') throw new Error('expected by-id');
    expect(req.fallback).toBeNull();
  });

  it('bounds history queries and API keys', () => {
    const req = validateRuntimeRequest({ type: 'get-history', query: { decision: 'DROP TABLE', limit: 1e9, search: 'x'.repeat(500) } });
    if (req?.type !== 'get-history') throw new Error('expected history');
    expect(req.query.decision).toBeUndefined();
    expect(req.query.limit).toBe(500);
    expect(req.query.search?.length).toBe(100);
    expect(validateRuntimeRequest({ type: 'set-api-key', key: '' })).toBeNull();
  });

  it('classifies requests as content or admin', () => {
    const content = validateRuntimeRequest({ type: 'page-stats', stats: { allowed: 1 } });
    const admin = validateRuntimeRequest({ type: 'clear-all-data' });
    expect(content && isContentRequest(content)).toBe(true);
    expect(admin && isAdminRequest(admin)).toBe(true);
    expect(content && isAdminRequest(content)).toBe(false);
  });

  it('sanitizeVideoMetadata requires a valid id', () => {
    expect(sanitizeVideoMetadata({ videoId: 'short' })).toBeNull();
  });
});

describe('sender checks', () => {
  it('accepts content requests only from the top frame of a youtube.com tab of this extension', () => {
    expect(isYouTubeContentSender({ id: EXT, url: 'https://www.youtube.com/watch?v=x', tab: { id: 1 }, frameId: 0 }, EXT)).toBe(true);
    expect(isYouTubeContentSender({ id: 'other', url: 'https://www.youtube.com/', tab: { id: 1 }, frameId: 0 }, EXT)).toBe(false);
    expect(isYouTubeContentSender({ id: EXT, url: 'https://www.youtube.com/', tab: { id: 1 }, frameId: 3 }, EXT)).toBe(false);
    expect(isYouTubeContentSender({ id: EXT, url: 'https://evil.example/www.youtube.com', tab: { id: 1 } }, EXT)).toBe(false);
    expect(isYouTubeContentSender({ id: EXT, url: 'https://www.youtube.com/' }, EXT)).toBe(false);
  });

  it('accepts admin requests only from extension pages', () => {
    expect(isExtensionPageSender({ id: EXT, url: `${ORIGIN}dashboard.html` }, EXT, ORIGIN)).toBe(true);
    expect(isExtensionPageSender({ id: EXT, url: 'https://www.youtube.com/', tab: { id: 1 } }, EXT, ORIGIN)).toBe(false);
    expect(isExtensionPageSender({ id: 'other', url: `${ORIGIN}dashboard.html` }, EXT, ORIGIN)).toBe(false);
  });
});

describe('Facebook and website content scripts', () => {
  const FB = 'fb:2129277550987850';
  const IMG = 'https://scontent.xx.fbcdn.net/v/t15/1.jpg?oh=a';
  const sender = (url: string, frameId = 0) => ({ id: EXT, url, tab: { id: 1 }, frameId });

  it('accepts Facebook ids and keeps only a Facebook CDN thumbnail', () => {
    expect(sanitizeVideoMetadata({ videoId: FB, title: 'A reel', source: 'facebook-feed', thumbnailUrl: IMG })).toMatchObject({
      videoId: FB,
      source: 'facebook-feed',
      thumbnailUrl: IMG,
    });
    const evil = sanitizeVideoMetadata({ videoId: FB, title: 'x', thumbnailUrl: 'https://evil.example/a.jpg' });
    expect(evil).not.toHaveProperty('thumbnailUrl');
    // YouTube items never carry a page-supplied thumbnail address.
    expect(sanitizeVideoMetadata({ videoId: vid(1), title: 'x', thumbnailUrl: IMG })).not.toHaveProperty('thumbnailUrl');
    expect(sanitizeVideoMetadata({ videoId: 'fb:../1', title: 'x' })).toBeNull();
  });

  it('accepts a Facebook player check', () => {
    const req = validateRuntimeRequest({ type: 'classify-by-id', rulesVersion: 'v', videoId: FB, isShort: true, source: 'facebook-player', fallback: null });
    expect(req).toMatchObject({ type: 'classify-by-id', videoId: FB, source: 'facebook-player' });
  });

  it('tells YouTube, Facebook and other websites apart, top frame only', () => {
    expect(contentSenderSite(sender('https://www.youtube.com/watch?v=x'), EXT)).toBe('youtube');
    expect(contentSenderSite(sender('https://www.facebook.com/reel/1'), EXT)).toBe('facebook');
    expect(contentSenderSite(sender('https://web.facebook.com/watch/'), EXT)).toBe('facebook');
    expect(contentSenderSite(sender('https://news.example.com/'), EXT)).toBe('web');
    expect(contentSenderSite(sender('https://www.facebook.com/', 2), EXT)).toBeNull();
    expect(contentSenderSite(sender('http://news.example.com/'), EXT)).toBeNull();
    expect(contentSenderSite({ id: EXT, url: `${ORIGIN}dashboard.html` }, EXT)).toBeNull();
    expect(contentSenderSite({ ...sender('https://www.facebook.com/'), id: 'other' }, EXT)).toBeNull();
  });

  it('lets each site ask only about its own kind of video', () => {
    const batch = validateRuntimeRequest({
      type: 'classify-batch',
      rulesVersion: 'v',
      items: [
        { videoId: vid(1), title: 'yt' },
        { videoId: FB, title: 'fb' },
      ],
    });
    if (batch?.type !== 'classify-batch') throw new Error('expected a batch');
    const ids = (site: ContentSite) => {
      const r = restrictToSite(batch, site);
      return r?.type === 'classify-batch' ? r.items.map((i) => i.videoId) : null;
    };
    expect(ids('youtube')).toEqual([vid(1)]);
    expect(ids('web')).toEqual([vid(1)]);
    expect(ids('facebook')).toEqual([FB]);

    const byId = (videoId: string) => ({ type: 'classify-by-id' as const, rulesVersion: 'v', videoId, isShort: false, source: 'watch' as const, fallback: null });
    expect(restrictToSite(byId(FB), 'youtube')).toBeNull();
    expect(restrictToSite(byId(FB), 'web')).toBeNull();
    expect(restrictToSite(byId(vid(2)), 'facebook')).toBeNull();
    expect(restrictToSite(byId(FB), 'facebook')).not.toBeNull();
    expect(restrictToSite({ type: 'page-stats', stats: { allowed: 1, hidden: 0, pending: 0, url: '' } }, 'web')).not.toBeNull();
  });

  it('lets only the YouTube script ask to open the settings, and never choose the page', () => {
    const open = validateRuntimeRequest({ type: 'open-settings', route: 'privacy', url: 'https://example.com' });
    expect(open).toEqual({ type: 'open-settings' });
    if (open?.type !== 'open-settings') throw new Error('expected a request');
    // Routed as a content-script request, not refused as an admin one.
    expect(isContentRequest(open)).toBe(true);
    expect(isAdminRequest(open)).toBe(false);
    expect(restrictToSite(open, 'youtube')).toEqual(open);
    expect(restrictToSite(open, 'facebook')).toBeNull();
    expect(restrictToSite(open, 'web')).toBeNull();
  });
});

describe('show once messages', () => {
  it('validates the request from a blocked video', () => {
    expect(validateRuntimeRequest({ type: 'request-show-once', videoId: vid(1), isShort: 'yes' })).toEqual({
      type: 'request-show-once',
      videoId: vid(1),
      isShort: false,
    });
    expect(validateRuntimeRequest({ type: 'request-show-once', videoId: 'javascript:alert(1)' })).toBeNull();
  });

  it('only lets a content script ask about its own site', () => {
    const fb = validateRuntimeRequest({ type: 'request-show-once', videoId: 'fb:2129277550987850', isShort: true });
    if (fb?.type !== 'request-show-once') throw new Error('expected a request');
    expect(restrictToSite(fb, 'youtube')).toBeNull();
    expect(restrictToSite(fb, 'facebook')).not.toBeNull();
  });

  it('bounds the PIN and the tab id of a grant, which is admin-only', () => {
    const ok = validateRuntimeRequest({ type: 'grant-show-once', videoId: vid(1), isShort: true, pin: '4826', tabId: 7 });
    expect(ok).toEqual({ type: 'grant-show-once', videoId: vid(1), isShort: true, pin: '4826', tabId: 7 });
    expect(ok && isAdminRequest(ok)).toBe(true);
    expect(validateRuntimeRequest({ type: 'grant-show-once', videoId: vid(1), pin: '1'.repeat(17), tabId: 7 })).toBeNull();
    expect(validateRuntimeRequest({ type: 'grant-show-once', videoId: vid(1), pin: '4826', tabId: -1 })).toMatchObject({ tabId: null });
    expect(validateRuntimeRequest({ type: 'grant-show-once', videoId: 'x', pin: '4826', tabId: 1 })).toBeNull();
  });

  it('accepts only known messages to a tab', () => {
    expect(parseTabRequest({ type: 'get-page-stats' })).toEqual({ type: 'get-page-stats' });
    expect(parseTabRequest({ type: 'show-once-granted', videoId: vid(3) })).toEqual({ type: 'show-once-granted', videoId: vid(3) });
    expect(parseTabRequest({ type: 'show-once-granted', videoId: '<img>' })).toBeNull();
    expect(parseTabRequest('get-page-stats')).toBeNull();
  });
});

describe('time limit messages', () => {
  it('bounds a usage tick', () => {
    expect(validateRuntimeRequest({ type: 'usage-tick', seconds: 15 })).toEqual({ type: 'usage-tick', seconds: 15 });
    for (const seconds of [0, -1, 31, Number.NaN, '15', Number.POSITIVE_INFINITY]) {
      expect(validateRuntimeRequest({ type: 'usage-tick', seconds })).toBeNull();
    }
  });

  it('accepts only real item ids as viewed Shorts', () => {
    expect(validateRuntimeRequest({ type: 'short-viewed', videoId: vid(1) })).toEqual({ type: 'short-viewed', videoId: vid(1) });
    expect(validateRuntimeRequest({ type: 'short-viewed', videoId: '../x' })).toBeNull();
  });

  it('keeps usage messages to YouTube and Facebook, each with its own ids', () => {
    const tick = { type: 'usage-tick' as const, seconds: 5 };
    expect(restrictToSite(tick, 'youtube')).toEqual(tick);
    expect(restrictToSite(tick, 'facebook')).toEqual(tick);
    expect(restrictToSite(tick, 'web')).toBeNull();
    expect(restrictToSite({ type: 'request-more-time' }, 'web')).toBeNull();
    expect(restrictToSite({ type: 'request-more-time' }, 'youtube')).not.toBeNull();
    const short = (videoId: string) => ({ type: 'short-viewed' as const, videoId });
    expect(restrictToSite(short(vid(1)), 'youtube')).not.toBeNull();
    expect(restrictToSite(short(vid(1)), 'facebook')).toBeNull();
    expect(restrictToSite(short('fb:2129277550987850'), 'facebook')).not.toBeNull();
    expect(restrictToSite(short('fb:2129277550987850'), 'youtube')).toBeNull();
    expect(restrictToSite(short(vid(1)), 'web')).toBeNull();
  });

  it('allows only the offered amounts of extra time, from extension pages', () => {
    const ok = validateRuntimeRequest({ type: 'grant-more-time', minutes: 30, pin: '4826', tabId: 3 });
    expect(ok).toEqual({ type: 'grant-more-time', minutes: 30, pin: '4826', tabId: 3 });
    expect(ok && isAdminRequest(ok)).toBe(true);
    expect(ok && isContentRequest(ok)).toBe(false);
    for (const minutes of [0, 20, 61, 1_000, '30']) {
      expect(validateRuntimeRequest({ type: 'grant-more-time', minutes, pin: '4826', tabId: 3 })).toBeNull();
    }
    expect(validateRuntimeRequest({ type: 'grant-more-time', minutes: 15, pin: '1'.repeat(17), tabId: 3 })).toBeNull();
    expect(validateRuntimeRequest({ type: 'end-more-time', extra: 1 })).toEqual({ type: 'end-more-time' });
  });
});

describe('profile messages', () => {
  it('accepts profile changes only from extension pages, with real profile ids', () => {
    const create = validateRuntimeRequest({ type: 'profile-create', name: 'Sara', start: 'fresh' });
    expect(create).toEqual({ type: 'profile-create', name: 'Sara', start: 'fresh' });
    expect(create && isAdminRequest(create)).toBe(true);
    expect(create && isContentRequest(create)).toBe(false);
    expect(validateRuntimeRequest({ type: 'profile-create', name: 'Sara', start: 'anything' })).toEqual({
      type: 'profile-create',
      name: 'Sara',
      start: 'copy',
    });
    expect(validateRuntimeRequest({ type: 'profile-create', name: 'x'.repeat(201), start: 'copy' })).toBeNull();
    expect(validateRuntimeRequest({ type: 'profile-rename', id: 'p2', name: 'Omar' })).toEqual({ type: 'profile-rename', id: 'p2', name: 'Omar' });
    for (const type of ['profile-switch', 'profile-delete', 'profile-rename'] as const) {
      expect(validateRuntimeRequest({ type, id: '../p1', name: 'x' })).toBeNull();
      expect(validateRuntimeRequest({ type, id: 2, name: 'x' })).toBeNull();
    }
    expect(validateRuntimeRequest({ type: 'profile-switch', id: 'p3' })).toEqual({ type: 'profile-switch', id: 'p3' });
    expect(validateRuntimeRequest({ type: 'profiles-list', extra: true })).toEqual({ type: 'profiles-list' });
  });
});
