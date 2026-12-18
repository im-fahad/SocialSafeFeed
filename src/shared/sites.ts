/**
 * Websites other than YouTube: Facebook, Instagram, TikTok, and any site the user adds. Each
 * needs an optional host permission that the user grants from the dashboard; nothing runs on a
 * site before that.
 */
import { msg } from '../i18n';
import type { SiteSettings } from './types';

/** Facebook pages the Facebook filter runs on. */
export const FACEBOOK_ORIGINS = ['https://www.facebook.com/*', 'https://web.facebook.com/*'] as const;
/** Facebook's image CDN, for checking reel and video thumbnails. */
export const FACEBOOK_MEDIA_ORIGIN = 'https://*.fbcdn.net/*';
/** Every origin the Facebook filter asks for, in one permission prompt. */
export const FACEBOOK_PERMISSION_ORIGINS: readonly string[] = [...FACEBOOK_ORIGINS, FACEBOOK_MEDIA_ORIGIN];

/** Instagram pages the Instagram filter runs on. */
export const INSTAGRAM_ORIGINS = ['https://www.instagram.com/*'] as const;
/** Instagram's image servers (some images come from Facebook's CDN). */
export const INSTAGRAM_PERMISSION_ORIGINS: readonly string[] = [...INSTAGRAM_ORIGINS, 'https://*.cdninstagram.com/*', FACEBOOK_MEDIA_ORIGIN];

/** TikTok pages the TikTok filter runs on. */
export const TIKTOK_ORIGINS = ['https://www.tiktok.com/*'] as const;
/** TikTok's image servers. */
export const TIKTOK_PERMISSION_ORIGINS: readonly string[] = [...TIKTOK_ORIGINS, 'https://*.tiktokcdn.com/*', 'https://*.tiktokcdn-us.com/*'];

/** The social sites with a filter of their own, each turned on separately. */
export type SocialSite = 'facebook' | 'instagram' | 'tiktok';
export const SOCIAL_SITES: readonly SocialSite[] = ['facebook', 'instagram', 'tiktok'];

/** Per social site: the pages its script runs on, and every origin it asks for in one prompt. */
export const SOCIAL_ORIGINS: Readonly<Record<SocialSite, { pages: readonly string[]; permission: readonly string[] }>> = {
  facebook: { pages: FACEBOOK_ORIGINS, permission: FACEBOOK_PERMISSION_ORIGINS },
  instagram: { pages: INSTAGRAM_ORIGINS, permission: INSTAGRAM_PERMISSION_ORIGINS },
  tiktok: { pages: TIKTOK_ORIGINS, permission: TIKTOK_PERMISSION_ORIGINS },
};

/**
 * Origins to give back when `site` is turned off: those no other site that is still on needs
 * (Instagram also loads images from Facebook's image servers).
 */
export function originsToRelease(site: SocialSite, sites: Pick<SiteSettings, SocialSite>): string[] {
  const stillNeeded = new Set(SOCIAL_SITES.filter((other) => other !== site && sites[other]).flatMap((other) => SOCIAL_ORIGINS[other].permission));
  return SOCIAL_ORIGINS[site].permission.filter((origin) => !stillNeeded.has(origin));
}

/** YouTube's privacy-enhanced embed host, used by some sites instead of youtube.com/embed. */
export const YOUTUBE_NOCOOKIE_ORIGIN = 'https://www.youtube-nocookie.com/*';

export const MAX_CUSTOM_SITES = 50;

/** Hosts with their own filter (or no videos of their own): adding them as a custom site makes no sense. */
const RESERVED_HOSTS = ['youtube.com', 'youtu.be', 'youtube-nocookie.com', 'facebook.com', 'fb.com', 'fb.watch', 'instagram.com', 'tiktok.com'];
const HOSTNAME = /^(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/;
const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;

export type SiteInput = { ok: true; host: string } | { ok: false; error: string };

/**
 * Reads what the user typed ("example.com", "https://www.example.com/videos") as a bare host.
 * "www." is dropped because the permission covers every subdomain anyway.
 */
export function parseSiteInput(raw: unknown): SiteInput {
  const text = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (!text) return { ok: false, error: msg('Enter a website address, such as example.com.') };
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//.test(text) ? text : `https://${text}`);
  } catch {
    return { ok: false, error: msg('That does not look like a website address.') };
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return { ok: false, error: msg('Only web pages (https) can be filtered.') };
  const host = url.hostname.replace(/^www\./, '');
  if (IPV4.test(host) || host.startsWith('[')) return { ok: false, error: msg('Use the site’s name, not an IP address.') };
  if (!HOSTNAME.test(host)) return { ok: false, error: msg('That does not look like a website address.') };
  if (RESERVED_HOSTS.some((r) => host === r || host.endsWith(`.${r}`))) {
    return { ok: false, error: msg('YouTube, Facebook, Instagram and TikTok have their own settings on this page.') };
  }
  return { ok: true, host };
}

export function normalizeSiteHost(raw: unknown): string | null {
  const parsed = parseSiteInput(raw);
  return parsed.ok ? parsed.host : null;
}

/** The host permission patterns for a custom site: the site and all its subdomains. */
export function siteOrigins(host: string): string[] {
  return [`https://${host}/*`, `https://*.${host}/*`];
}

/** Whether a page host belongs to one of the custom sites. */
export function matchesCustomSite(hostname: string, sites: readonly string[]): boolean {
  const host = hostname.toLowerCase();
  return sites.some((site) => host === site || host.endsWith(`.${site}`));
}
