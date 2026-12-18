/**
 * Instagram post and reel identifiers. A post's shortcode (the part after /p/ or /reel/) names
 * the same media whichever path shows it, so both are stored as "ig:<shortcode>", which can
 * never collide with a YouTube or Facebook id.
 */

const INSTAGRAM_ID_RE = /^ig:[A-Za-z0-9_-]{5,40}$/;
const CODE = '([A-Za-z0-9_-]{5,40})';
const USER = '(?:[A-Za-z0-9._]{1,30}/)?';
// /p/CODE/, /reel/CODE/, /tv/CODE/, the same under /<user>/, and comment links /p/CODE/c/123/.
const MEDIA_PATH = new RegExp(`^/${USER}(p|reel|tv)/${CODE}(?:/(?:c/\\d{1,25}/?)?)?$`);
// The Reels tab: /reels/CODE/ (but not /reels/audio/123/ or /<user>/reels/).
const REELS_TAB_PATH = new RegExp(`^/reels/${CODE}/?$`);
/** First path segments that are Instagram's own pages, never a user name. */
const RESERVED_PATHS = new Set(['p', 'reel', 'reels', 'tv', 'explore', 'accounts', 'direct', 'stories', 'about', 'legal', 'developer', 'web', 'emails', 'challenge', 'oauth', 'privacy', 'session', 'api', 'graphql', 'ajax', 'static', 'invites']);
const USER_PATH = /^\/([A-Za-z0-9._]{1,30})\/(?:reels\/|tagged\/)?$/;
const MEDIA_USER_PATH = /^\/([A-Za-z0-9._]{1,30})\/(?:p|reel|tv)\//;
const MAX_THUMBNAIL_URL = 2_048;

export interface InstagramMediaRef {
  /** "ig:<shortcode>" */
  id: string;
  /** A reel (short-form video); posts may be photos or videos. */
  isReel: boolean;
}

export function isInstagramItemId(value: unknown): value is string {
  return typeof value === 'string' && INSTAGRAM_ID_RE.test(value);
}

export function isInstagramHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host === 'instagram.com' || host.endsWith('.instagram.com');
}

function parse(href: string | null | undefined, base: string): URL | null {
  if (!href) return null;
  try {
    const url = new URL(href, base);
    return isInstagramHost(url.hostname) ? url : null;
  } catch {
    return null;
  }
}

/** The post or reel an Instagram link points at; profile, tag and audio links return null. */
export function instagramMediaFromUrl(href: string | null | undefined, base = 'https://www.instagram.com'): InstagramMediaRef | null {
  const url = parse(href, base);
  if (!url) return null;
  const tab = REELS_TAB_PATH.exec(url.pathname);
  if (tab?.[1]) return { id: `ig:${tab[1]}`, isReel: true };
  const media = MEDIA_PATH.exec(url.pathname);
  if (!media?.[2]) return null;
  return { id: `ig:${media[2]}`, isReel: media[1] === 'reel' };
}

/**
 * The account a link names: a profile link (/<user>/, /<user>/reels/) or a post link that
 * carries the account (/<user>/reel/CODE/).
 */
export function instagramUserFromUrl(href: string | null | undefined, base = 'https://www.instagram.com'): string | null {
  const url = parse(href, base);
  const user = url ? (USER_PATH.exec(url.pathname)?.[1] ?? MEDIA_USER_PATH.exec(url.pathname)?.[1]) : undefined;
  return user && !RESERVED_PATHS.has(user.toLowerCase()) ? user.toLowerCase() : null;
}

/**
 * A thumbnail address read from an Instagram page: https images on Instagram's image servers
 * (*.cdninstagram.com, *.fbcdn.net) only.
 */
export function instagramThumbnailUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > MAX_THUMBNAIL_URL) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
  const host = url.hostname.toLowerCase();
  return host.endsWith('.cdninstagram.com') || host.endsWith('.fbcdn.net') ? url.href : null;
}
