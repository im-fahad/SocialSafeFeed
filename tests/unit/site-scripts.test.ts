import { describe, expect, it, vi } from 'vitest';
import {
  NOCOOKIE_EMBED_MATCHES,
  SCRIPT_IDS,
  SiteScripts,
  YOUTUBE_EMBED_MATCHES,
  desiredScripts,
  type ScriptingApi,
  type SiteScript,
} from '../../src/background/site-scripts';
import { FACEBOOK_ORIGINS, FACEBOOK_PERMISSION_ORIGINS, YOUTUBE_NOCOOKIE_ORIGIN, siteOrigins } from '../../src/shared/sites';
import type { SiteSettings } from '../../src/shared/types';

function permissions(granted: readonly string[]) {
  const set = new Set(granted);
  return (origins: readonly string[]) => Promise.resolve(origins.every((o) => set.has(o)));
}

const sites = (facebook: boolean, custom: string[] = [], more: Partial<SiteSettings> = {}): SiteSettings => ({
  facebook,
  instagram: false,
  tiktok: false,
  custom,
  ...more,
});

describe('desiredScripts', () => {
  it('registers nothing until a site is turned on', async () => {
    expect(await desiredScripts(sites(false), permissions([...FACEBOOK_PERMISSION_ORIGINS]))).toEqual([]);
  });

  it('needs every Facebook permission before registering the Facebook script', async () => {
    expect(await desiredScripts(sites(true), permissions([...FACEBOOK_ORIGINS]))).toEqual([]);
    const [script, ...rest] = await desiredScripts(sites(true), permissions([...FACEBOOK_PERMISSION_ORIGINS]));
    expect(rest).toEqual([]);
    expect(script).toEqual({
      id: SCRIPT_IDS.facebook,
      matches: [...FACEBOOK_ORIGINS],
      js: ['content-facebook.js'],
      css: ['content-facebook.css'],
      runAt: 'document_start',
      allFrames: false,
      persistAcrossSessions: true,
    });
  });

  it('registers websites the user granted, plus the guard inside their YouTube players', async () => {
    const scripts = await desiredScripts(sites(false, ['example.com', 'denied.org']), permissions(siteOrigins('example.com')));
    expect(scripts.map((s) => s.id)).toEqual([SCRIPT_IDS.web, SCRIPT_IDS.embed]);
    expect(scripts[0]?.matches).toEqual(siteOrigins('example.com'));
    expect(scripts[1]).toMatchObject({ matches: YOUTUBE_EMBED_MATCHES, allFrames: true, css: ['content-embed.css'] });
  });

  it('covers the privacy-enhanced player only with its permission', async () => {
    const scripts = await desiredScripts(sites(false, ['example.com']), permissions([...siteOrigins('example.com'), YOUTUBE_NOCOOKIE_ORIGIN]));
    expect(scripts[1]?.matches).toEqual([...YOUTUBE_EMBED_MATCHES, ...NOCOOKIE_EMBED_MATCHES]);
  });

  it('registers no embed guard without any website', async () => {
    const scripts = await desiredScripts(sites(false, ['example.com']), permissions([YOUTUBE_NOCOOKIE_ORIGIN]));
    expect(scripts).toEqual([]);
  });
});

function fakeScripting(initial: string[] = []) {
  const registered = new Map<string, SiteScript | null>(initial.map((id) => [id, null]));
  const api: ScriptingApi & { registered: typeof registered } = {
    registered,
    getRegisteredContentScripts: vi.fn(() => Promise.resolve([...registered.keys()].map((id) => ({ id })))),
    unregisterContentScripts: vi.fn((filter?: { ids?: string[] }) => {
      for (const id of filter?.ids ?? []) registered.delete(id);
      return Promise.resolve();
    }),
    registerContentScripts: vi.fn((scripts: SiteScript[]) => {
      for (const s of scripts) {
        if (registered.has(s.id)) return Promise.reject(new Error(`Duplicate script ID '${s.id}'`));
        registered.set(s.id, s);
      }
      return Promise.resolve();
    }),
  };
  return api;
}

describe('SiteScripts', () => {
  it('replaces its own scripts and leaves any others alone', async () => {
    const api = fakeScripting(['ysf-facebook', 'someone-else']);
    const scripts = new SiteScripts(api, permissions(siteOrigins('example.com')));
    await scripts.sync(sites(false, ['example.com']));
    expect([...api.registered.keys()].sort()).toEqual(['someone-else', 'ysf-embed', 'ysf-web']);
  });

  it('unregisters everything when the sites are turned off', async () => {
    const api = fakeScripting();
    const scripts = new SiteScripts(api, permissions([...FACEBOOK_PERMISSION_ORIGINS]));
    await scripts.sync(sites(true));
    expect([...api.registered.keys()]).toEqual(['ysf-facebook']);
    await scripts.sync(sites(false));
    expect([...api.registered.keys()]).toEqual([]);
  });

  it('skips unchanged settings unless forced (a permission changed)', async () => {
    const api = fakeScripting();
    const scripts = new SiteScripts(api, permissions([]));
    await scripts.sync(sites(true));
    await scripts.sync(sites(true));
    expect(api.getRegisteredContentScripts).toHaveBeenCalledTimes(1);
    await scripts.sync(sites(true), true);
    expect(api.getRegisteredContentScripts).toHaveBeenCalledTimes(2);
  });

  it('runs overlapping syncs one after another', async () => {
    const api = fakeScripting();
    const scripts = new SiteScripts(api, permissions([...FACEBOOK_PERMISSION_ORIGINS, ...siteOrigins('example.com')]));
    await Promise.all([scripts.sync(sites(true)), scripts.sync(sites(true, ['example.com'])), scripts.sync(sites(false, ['example.com']))]);
    expect([...api.registered.keys()].sort()).toEqual(['ysf-embed', 'ysf-web']);
  });

  it('tries again after a failure', async () => {
    const api = fakeScripting();
    vi.mocked(api.registerContentScripts).mockRejectedValueOnce(new Error('boom'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const scripts = new SiteScripts(api, permissions([...FACEBOOK_PERMISSION_ORIGINS]));
    await expect(scripts.sync(sites(true))).rejects.toThrow('boom');
    await scripts.sync(sites(true));
    expect([...api.registered.keys()]).toEqual(['ysf-facebook']);
  });
});
