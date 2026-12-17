import type { VideoMetadata } from '../types';
import { fnv1a, stableStringify } from './hash';

const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;

export function isVideoId(value: unknown): value is string {
  return typeof value === 'string' && VIDEO_ID_RE.test(value);
}

/**
 * Extracts the video id from a YouTube link: /watch?v=ID, /shorts/ID, youtu.be/ID or
 * /embed/ID. Returns null for anything else (channels, playlists without v=, other hosts).
 */
export function videoIdFromUrl(href: string | null | undefined, base = 'https://www.youtube.com'): string | null {
  if (!href) return null;
  let url: URL;
  try {
    url = new URL(href, base);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  if (host === 'youtu.be') {
    const id = url.pathname.slice(1).split('/')[0];
    return isVideoId(id) ? id : null;
  }
  if (host !== 'youtube.com' && !host.endsWith('.youtube.com')) return null;
  if (url.pathname === '/watch') {
    const id = url.searchParams.get('v');
    return isVideoId(id) ? id : null;
  }
  const match = /^\/(?:shorts|embed|live)\/([^/?#]+)/.exec(url.pathname);
  return match && isVideoId(match[1]) ? match[1] : null;
}

export function isShortsUrl(href: string): boolean {
  try {
    return new URL(href, 'https://www.youtube.com').pathname.startsWith('/shorts/');
  } catch {
    return false;
  }
}

/**
 * Fingerprint of the metadata a decision was made from. A video seen again with different
 * metadata (e.g. its title loaded late, or a search snippet adds a description) is
 * re-classified rather than served from cache.
 */
export function metadataHash(meta: VideoMetadata): string {
  return fnv1a(
    stableStringify({
      t: meta.title,
      c: [meta.channel.name, meta.channel.handle, meta.channel.id],
      d: meta.description,
      e: meta.title ? '' : meta.extraText,
      s: meta.isShort,
    }),
  );
}
