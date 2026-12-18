/**
 * Facebook video and reel identifiers. They are stored as "fb:<digits>" so they can never
 * collide with an 11-character YouTube id in caches, history or messages.
 */

const FACEBOOK_ID_RE = /^fb:\d{5,25}$/;
const DIGITS = '(\\d{5,25})';
const REEL_PATH = new RegExp(`^/reel/${DIGITS}/?$`);
// /<page>/videos/<id>/, /videos/<id>/ and /<page>/videos/<title-slug>/<id>/
const VIDEOS_PATH = new RegExp(`/videos/(?:[^/]+/)?${DIGITS}/?$`);
const WATCH_PATH = /^\/watch(?:\/live)?\/?$/;
const NUMERIC = /^\d{5,25}$/;
const MAX_THUMBNAIL_URL = 2_048;

export interface FacebookVideoRef {
  /** "fb:<digits>" */
  id: string;
  isReel: boolean;
}

export function isFacebookItemId(value: unknown): value is string {
  return typeof value === 'string' && FACEBOOK_ID_RE.test(value);
}

export function isFacebookHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host === 'facebook.com' || host.endsWith('.facebook.com');
}

/**
 * The video a Facebook link points at: /reel/ID, /watch/?v=ID, /watch/live/?v=ID or
 * …/videos/ID. Page, profile, photo and hashtag links return null.
 */
export function facebookVideoFromUrl(href: string | null | undefined, base = 'https://www.facebook.com'): FacebookVideoRef | null {
  if (!href) return null;
  let url: URL;
  try {
    url = new URL(href, base);
  } catch {
    return null;
  }
  if (!isFacebookHost(url.hostname)) return null;
  const path = url.pathname;
  const reel = REEL_PATH.exec(path);
  if (reel?.[1]) return { id: `fb:${reel[1]}`, isReel: true };
  if (WATCH_PATH.test(path)) {
    const v = url.searchParams.get('v');
    return v && NUMERIC.test(v) ? { id: `fb:${v}`, isReel: false } : null;
  }
  const video = VIDEOS_PATH.exec(path);
  return video?.[1] ? { id: `fb:${video[1]}`, isReel: false } : null;
}

/**
 * A thumbnail address read from a Facebook page. Only https images on Facebook's own image
 * CDN (*.fbcdn.net) are accepted; anything else is dropped.
 */
export function facebookThumbnailUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > MAX_THUMBNAIL_URL) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
  return url.hostname.toLowerCase().endsWith('.fbcdn.net') ? url.href : null;
}
