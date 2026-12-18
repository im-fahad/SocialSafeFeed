/**
 * Content scripts for Facebook, Instagram, TikTok and the user's own websites. They are registered at run time
 * (chrome.scripting.registerContentScripts) rather than listed in the manifest, so the
 * extension asks for no access to those sites at install time: each site runs a script only
 * after the user turns it on and grants access from the dashboard.
 *
 * Registration always mirrors settings + granted permissions. It is re-synced when either
 * changes, and when the browser starts or the extension is installed or updated.
 */
import { SOCIAL_ORIGINS, SOCIAL_SITES, YOUTUBE_NOCOOKIE_ORIGIN, siteOrigins } from '../shared/sites';
import type { SiteSettings } from '../shared/types';

export const SCRIPT_PREFIX = 'ysf-';
export const SCRIPT_IDS = {
  facebook: 'ysf-facebook',
  instagram: 'ysf-instagram',
  tiktok: 'ysf-tiktok',
  web: 'ysf-web',
  embed: 'ysf-embed',
} as const;

export const YOUTUBE_EMBED_MATCHES = ['https://www.youtube.com/embed/*'];
export const NOCOOKIE_EMBED_MATCHES = ['https://www.youtube-nocookie.com/embed/*'];

export interface SiteScript {
  id: string;
  matches: string[];
  js: string[];
  css: string[];
  runAt: 'document_start';
  allFrames: boolean;
  persistAcrossSessions: boolean;
}

export type PermissionCheck = (origins: readonly string[]) => Promise<boolean>;

const script = (id: string, file: string, matches: string[], allFrames = false): SiteScript => ({
  id,
  matches,
  js: [`${file}.js`],
  css: [`${file}.css`],
  runAt: 'document_start',
  allFrames,
  persistAcrossSessions: true,
});

/** The scripts that should be registered for these settings and permissions. */
export async function desiredScripts(sites: SiteSettings, has: PermissionCheck): Promise<SiteScript[]> {
  const scripts: SiteScript[] = [];
  for (const site of SOCIAL_SITES) {
    const origins = SOCIAL_ORIGINS[site];
    if (sites[site] && (await has(origins.permission))) {
      scripts.push(script(SCRIPT_IDS[site], `content-${site}`, [...origins.pages]));
    }
  }
  const webMatches: string[] = [];
  for (const host of sites.custom) {
    const origins = siteOrigins(host);
    if (await has(origins)) webMatches.push(...origins);
  }
  if (webMatches.length > 0) {
    scripts.push(script(SCRIPT_IDS.web, 'content-web', webMatches));
    // Inside YouTube players embedded on those sites: hide the suggested videos.
    const embeds = [...YOUTUBE_EMBED_MATCHES, ...((await has([YOUTUBE_NOCOOKIE_ORIGIN])) ? NOCOOKIE_EMBED_MATCHES : [])];
    scripts.push(script(SCRIPT_IDS.embed, 'content-embed', embeds, true));
  }
  return scripts;
}

export interface ScriptingApi {
  getRegisteredContentScripts(filter?: { ids?: string[] }): Promise<{ id: string }[]>;
  unregisterContentScripts(filter?: { ids?: string[] }): Promise<void>;
  registerContentScripts(scripts: SiteScript[]): Promise<void>;
}

export function chromePermissionCheck(): PermissionCheck {
  return (origins) => chrome.permissions.contains({ origins: [...origins] }).catch(() => false);
}

/**
 * Keeps registered scripts in step with settings. Calls are serialized, so overlapping
 * changes (a permission grant and the settings write right after it) cannot interleave.
 */
export class SiteScripts {
  private chain: Promise<unknown> = Promise.resolve();
  private lastKey = '';

  constructor(
    private readonly scripting: ScriptingApi,
    private readonly has: PermissionCheck,
  ) {}

  /** Re-syncs when the site settings changed since the last sync (or `force`). */
  sync(sites: SiteSettings, force = false): Promise<void> {
    const key = JSON.stringify(sites);
    if (!force && key === this.lastKey) return this.chain.then(() => undefined);
    this.lastKey = key;
    const run = this.chain.then(() => this.apply(sites));
    this.chain = run.catch((error: unknown) => {
      this.lastKey = ''; // try again on the next change
      console.error('[YouTube Safe Feed] Could not update website scripts', error);
    });
    return run;
  }

  private async apply(sites: SiteSettings): Promise<void> {
    const wanted = await desiredScripts(sites, this.has);
    const registered = await this.scripting.getRegisteredContentScripts();
    const ours = registered.map((s) => s.id).filter((id) => id.startsWith(SCRIPT_PREFIX));
    if (ours.length > 0) await this.scripting.unregisterContentScripts({ ids: ours });
    if (wanted.length > 0) await this.scripting.registerContentScripts(wanted);
  }
}
