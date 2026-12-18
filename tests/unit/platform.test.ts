/**
 * Manifest, generated CSS, YouTube URL helpers, oEmbed parsing and thumbnail analysis.
 */
import { describe, expect, it } from 'vitest';
import { OEmbedError, fetchVideoMetadata, parseOEmbed } from '../../src/background/oembed';
import { analyzeThumbnailPixels, thumbnailRisk } from '../../src/classifier/thumbnail-classifier';
import { OFF_ATTR, PLAYER_ATTR, SHORTS_ATTR, STATE_ATTR, buildContentCss } from '../../src/content/css';
import { AD_SELECTORS, ITEM_TAGS } from '../../src/content/selectors';
import { isShortsUrl, isVideoId, metadataHash, videoIdFromUrl } from '../../src/shared/utils/youtube';
import { SOCIAL_ORIGINS, SOCIAL_SITES } from '../../src/shared/sites';
import manifestJson from '../../src/manifest.json';
import { makeMeta, vid } from '../helpers';

interface Manifest {
  manifest_version: number;
  permissions: string[];
  host_permissions: string[];
  optional_host_permissions: string[];
  content_security_policy: { extension_pages: string };
  content_scripts: { run_at: string; css: string[]; matches: string[] }[];
}

const manifest: Manifest = manifestJson;

describe('manifest', () => {
  it('uses Manifest V3 with the minimum permissions', () => {
    expect(manifest.manifest_version).toBe(3);
    // "scripting" registers the Facebook and website scripts at run time; it gives no site access.
    // "declarativeNetRequestWithHostAccess" adds the YouTube-Restrict header, only on hosts the
    // extension already has access to; it adds no install warning of its own.
    expect(manifest.permissions).toEqual(['declarativeNetRequestWithHostAccess', 'scripting', 'storage']);
    expect(manifest.host_permissions.sort()).toEqual(['https://i.ytimg.com/*', 'https://www.youtube.com/*']);
  });

  it('asks for Facebook, Instagram, TikTok, websites and Claude only when the user turns them on', () => {
    expect(manifest.optional_host_permissions).toEqual([
      'https://api.anthropic.com/*',
      'https://www.facebook.com/*',
      'https://web.facebook.com/*',
      'https://*.fbcdn.net/*',
      'https://www.instagram.com/*',
      'https://*.cdninstagram.com/*',
      'https://www.tiktok.com/*',
      'https://*.tiktokcdn.com/*',
      'https://*.tiktokcdn-us.com/*',
      'https://*/*',
    ]);
    // Every origin a social site asks for is declared.
    for (const site of SOCIAL_SITES) {
      for (const origin of SOCIAL_ORIGINS[site].permission) expect(manifest.optional_host_permissions).toContain(origin);
    }
    // Only YouTube is filtered from install; the other sites are registered at run time.
    expect(manifest.content_scripts).toHaveLength(1);
    expect(JSON.stringify(manifest.host_permissions)).not.toMatch(/facebook|fbcdn|instagram|tiktok|\*\/\*"/);
  });

  it('does not request account, history, tabs or cookie access', () => {
    const all = JSON.stringify(manifest);
    for (const p of ['identity', 'history', 'cookies', 'tabs', 'webRequest', '<all_urls>', 'accounts.google.com']) {
      expect(all).not.toContain(`"${p}`);
    }
  });

  it('allows only bundled scripts', () => {
    const csp = manifest.content_security_policy.extension_pages;
    expect(csp).toContain("script-src 'self'");
    expect(csp).not.toMatch(/unsafe-eval|unsafe-inline|https?:/);
  });

  it('injects the fail-closed stylesheet before YouTube renders', () => {
    expect(manifest.content_scripts[0]).toMatchObject({ run_at: 'document_start', css: ['content.css'], matches: ['https://www.youtube.com/*'] });
  });
});

describe('content CSS', () => {
  const css = buildContentCss();

  it('hides every item type until it is marked allowed', () => {
    for (const tag of ITEM_TAGS) expect(css).toContain(tag);
    expect(css).toMatch(new RegExp(`:not\\(\\[${STATE_ATTR}="allowed"\\]\\)[^{]*\\{[^}]*visibility:\\s*hidden`));
  });

  it('removes blocked, unknown and errored items from the layout', () => {
    for (const state of ['blocked', 'unknown', 'error']) expect(css).toContain(`[${STATE_ATTR}="${state}"]`);
    expect(css).toMatch(/display:\s*none\s*!important/);
  });

  it('hides ads, guards the player and supports turning Shorts off', () => {
    for (const ad of AD_SELECTORS) expect(css).toContain(ad);
    expect(css).toContain(PLAYER_ATTR);
    expect(css).toContain(`[${SHORTS_ATTR}="block"]`);
  });

  it('keeps blocked players hidden even if YouTube sets visibility on inner elements', () => {
    const guard = css.split('\n').find((r) => r.includes(`:not([${PLAYER_ATTR}="allowed"])`));
    expect(guard).toMatch(/opacity:\s*0\s*!important/);
    expect(guard).toContain('.reel-video-in-sequence-new');
  });

  it('never shows Shorts slots other than the active one', () => {
    expect(css).toMatch(/\.reel-video-in-sequence-new:not\(:has\(ytd-reel-video-renderer\)\) \{ visibility: hidden !important; opacity: 0 !important; \}/);
  });

  it('applies only while filtering is on', () => {
    const rules = css.split('}').map((r) => r.trim()).filter((r) => r && !r.startsWith('/*'));
    for (const rule of rules) expect(rule).toContain(`:not([${OFF_ATTR}])`);
  });
});

describe('YouTube URL helpers', () => {
  it('extracts video ids from every URL form', () => {
    const id = 'dQw4w9WgXcQ';
    for (const url of [
      `/watch?v=${id}`,
      `https://www.youtube.com/watch?v=${id}&list=PL1`,
      `/shorts/${id}`,
      `https://youtu.be/${id}?t=3`,
      `https://www.youtube.com/embed/${id}`,
      `/live/${id}`,
    ]) {
      expect(videoIdFromUrl(url)).toBe(id);
    }
    expect(videoIdFromUrl('/watch?v=short')).toBeNull();
    expect(videoIdFromUrl('https://evil.example/watch?v=dQw4w9WgXcQ')).toBeNull();
    expect(videoIdFromUrl(null)).toBeNull();
  });

  it('recognises Shorts URLs and valid ids', () => {
    expect(isShortsUrl('/shorts/dQw4w9WgXcQ')).toBe(true);
    expect(isShortsUrl('/watch?v=dQw4w9WgXcQ')).toBe(false);
    expect(isVideoId('dQw4w9WgXcQ')).toBe(true);
    expect(isVideoId('dQw4w9WgXc<')).toBe(false);
  });

  it('metadataHash changes when visible metadata changes', () => {
    const a = makeMeta({ title: 'A' });
    expect(metadataHash(a)).toBe(metadataHash({ ...a }));
    expect(metadataHash(a)).not.toBe(metadataHash({ ...a, title: 'B' }));
    expect(metadataHash(a)).not.toBe(metadataHash({ ...a, isShort: true }));
  });
});

describe('oEmbed', () => {
  it('parses and clamps a valid response', () => {
    const meta = parseOEmbed({ title: ' Rocket launch ', author_name: 'NASA', author_url: 'https://www.youtube.com/@NASA' }, vid(1), false, 'watch');
    expect(meta).toMatchObject({ title: 'Rocket launch', channel: { name: 'NASA', handle: '@nasa' } });
  });

  it('rejects malformed responses and ignores foreign author URLs', () => {
    expect(() => parseOEmbed({ author_name: 'x' }, vid(1), false, 'watch')).toThrow(OEmbedError);
    expect(() => parseOEmbed('x', vid(1), false, 'watch')).toThrow(OEmbedError);
    expect(parseOEmbed({ title: 't', author_url: 'https://evil.example/@nasa' }, vid(1), false, 'watch').channel.handle).toBeNull();
  });

  it('fetches without cookies and validates the response', async () => {
    let init: RequestInit | undefined;
    const ok: typeof fetch = (_url, options) => {
      init = options;
      return Promise.resolve(new Response(JSON.stringify({ title: 'T', author_name: 'A' }), { headers: { 'content-type': 'application/json' } }));
    };
    await expect(fetchVideoMetadata(vid(1), false, 'watch', ok)).resolves.toMatchObject({ title: 'T' });
    expect(init?.credentials).toBe('omit');

    const html: typeof fetch = () => Promise.resolve(new Response('<html>', { headers: { 'content-type': 'text/html' } }));
    await expect(fetchVideoMetadata(vid(1), false, 'watch', html)).rejects.toThrow(OEmbedError);
    const notFound: typeof fetch = () => Promise.resolve(new Response('', { status: 404 }));
    await expect(fetchVideoMetadata(vid(1), false, 'watch', notFound)).rejects.toThrow('404');
    await expect(fetchVideoMetadata('bad', false, 'watch', ok)).rejects.toThrow('Invalid');
  });
});

describe('thumbnail analysis', () => {
  const image = (w: number, h: number, pixel: (x: number, y: number) => [number, number, number]): Uint8ClampedArray => {
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const [r, g, b] = pixel(x, y);
        data.set([r, g, b, 255], (y * w + x) * 4);
      }
    return data;
  };
  const SKIN: [number, number, number] = [224, 172, 140];
  const SKY: [number, number, number] = [80, 140, 220];

  it('scores a picture dominated by one skin-coloured region as risky', () => {
    const f = analyzeThumbnailPixels(image(64, 36, () => SKIN), 64, 36);
    expect(f.largestRegionRatio).toBeGreaterThan(0.9);
    expect(thumbnailRisk(f, false).suggestive).toBeGreaterThan(0.6);
  });

  it('scores a face-sized patch low', () => {
    const f = analyzeThumbnailPixels(image(64, 36, (x, y) => (x > 24 && x < 40 && y > 8 && y < 28 ? SKIN : SKY)), 64, 36);
    expect(thumbnailRisk(f, false).suggestive).toBe(0);
  });

  it('ignores letterbox bars and handles empty input', () => {
    const f = analyzeThumbnailPixels(image(64, 36, () => [0, 0, 0]), 64, 36);
    expect(f.contentRatio).toBe(0);
    expect(thumbnailRisk(f, false).suggestive).toBe(0);
    expect(analyzeThumbnailPixels(new Uint8ClampedArray(0), 0, 0).contentRatio).toBe(0);
  });
});
