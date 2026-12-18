/**
 * TikTok video identifiers, stored as "tt:<digits>" so they can never collide with another
 * platform's ids. TikTok names a video in its links (/@user/video/ID) and on the player
 * elements themselves (data-player-item-id, id="xgwrapper-N-ID").
 */

const TIKTOK_ID_RE = /^tt:\d{10,25}$/;
const DIGITS = /^\d{10,25}$/;
// /@user/video/ID and /@user/photo/ID (photo slideshows).
const ITEM_PATH = /^\/@[A-Za-z0-9._-]{1,40}\/(video|photo)\/(\d{10,25})\/?$/;
const USER_PATH = /^\/@([A-Za-z0-9._]{2,30})(?:\/(?:video|photo)\/\d{10,25})?\/?$/;
const WRAPPER_ID = /^xgwrapper-\d{1,4}-(\d{10,25})$/;
const MAX_THUMBNAIL_URL = 2_048;

export interface TikTokVideoRef {
  /** "tt:<digits>" */
  id: string;
  /** A video (photo slideshows are not). */
  isReel: boolean;
}

export function isTikTokItemId(value: unknown): value is string {
  return typeof value === 'string' && TIKTOK_ID_RE.test(value);
}

export function isTikTokHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host === 'tiktok.com' || host.endsWith('.tiktok.com');
}

function parse(href: string | null | undefined, base: string): URL | null {
  if (!href) return null;
  try {
    const url = new URL(href, base);
    return isTikTokHost(url.hostname) ? url : null;
  } catch {
    return null;
  }
}

/** The video or photo post a TikTok link points at. */
export function tiktokVideoFromUrl(href: string | null | undefined, base = 'https://www.tiktok.com'): TikTokVideoRef | null {
  const url = parse(href, base);
  const match = url ? ITEM_PATH.exec(url.pathname) : null;
  return match?.[2] ? { id: `tt:${match[2]}`, isReel: match[1] === 'video' } : null;
}

/** The video a player element names: data-player-item-id="ID" or id="xgwrapper-N-ID". */
export function tiktokVideoFromElement(el: Element): TikTokVideoRef | null {
  const item = el.getAttribute('data-player-item-id');
  if (item !== null) return DIGITS.test(item) ? { id: `tt:${item}`, isReel: true } : null;
  const wrapper = WRAPPER_ID.exec(el.id);
  return wrapper?.[1] ? { id: `tt:${wrapper[1]}`, isReel: true } : null;
}

/** The account a link names: a profile link (/@user) or a video link (/@user/video/ID). */
export function tiktokUserFromUrl(href: string | null | undefined, base = 'https://www.tiktok.com'): string | null {
  const url = parse(href, base);
  return url ? (USER_PATH.exec(url.pathname)?.[1]?.toLowerCase() ?? null) : null;
}

/** A thumbnail address read from a TikTok page: https images on TikTok's image servers only. */
export function tiktokThumbnailUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > MAX_THUMBNAIL_URL) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
  const host = url.hostname.toLowerCase();
  return host.endsWith('.tiktokcdn.com') || host.endsWith('.tiktokcdn-us.com') ? url.href : null;
}
