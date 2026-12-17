import type { ChannelRef } from '../shared/types';
import { LIMITS } from '../shared/constants';
import { cleanText, normalizeName } from '../shared/utils/text';

const HANDLE_RE = /^@[\p{L}\p{N}._-]{3,100}$/u;
const CHANNEL_ID_RE = /^UC[A-Za-z0-9_-]{22}$/;

export function normalizeHandle(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let h = raw.trim();
  try {
    h = decodeURIComponent(h);
  } catch {
    // keep raw value
  }
  if (!h.startsWith('@')) h = `@${h}`;
  h = h.toLowerCase();
  return HANDLE_RE.test(h) ? h : null;
}

export function normalizeChannelId(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const id = raw.trim();
  return CHANNEL_ID_RE.test(id) ? id : null;
}

/** Extracts handle / channel id from a YouTube channel URL or path ("/@foo/videos", "/channel/UC…"). */
export function channelFromHref(href: string | null | undefined): Pick<ChannelRef, 'handle' | 'id'> {
  if (!href) return { handle: null, id: null };
  let path: string;
  try {
    path = new URL(href, 'https://www.youtube.com').pathname;
  } catch {
    return { handle: null, id: null };
  }
  const handleMatch = /^\/(@[^/]+)/.exec(path);
  if (handleMatch?.[1]) return { handle: normalizeHandle(handleMatch[1]), id: null };
  const idMatch = /^\/channel\/([^/]+)/.exec(path);
  if (idMatch?.[1]) return { handle: null, id: normalizeChannelId(idMatch[1]) };
  return { handle: null, id: null };
}

/**
 * Parses what a user typed into the "add channel" box: a channel URL, an @handle, a UC… id,
 * or a display name.
 */
function parseChannelUrl(text: string): ChannelRef | null {
  const url = text.startsWith('http') ? text : `https://${text}`;
  let host: string;
  try {
    host = new URL(url).hostname;
  } catch {
    return null;
  }
  if (!/(^|\.)youtube\.com$/.test(host)) return null;
  const { handle, id } = channelFromHref(url);
  if (!handle && !id) return null;
  return { name: handle ?? id ?? '', handle, id };
}

export function parseChannelInput(input: string): ChannelRef | null {
  const text = cleanText(input, 300);
  if (!text) return null;
  if (/^https?:\/\//i.test(text) || text.startsWith('youtube.com') || text.startsWith('www.youtube.com')) {
    return parseChannelUrl(text);
  }
  const id = normalizeChannelId(text);
  if (id) return { name: id, handle: null, id };
  if (text.startsWith('@')) {
    const handle = normalizeHandle(text);
    return handle ? { name: handle, handle, id: null } : null;
  }
  const name = cleanText(text, LIMITS.channelNameMax);
  return normalizeName(name) ? { name, handle: null, id: null } : null;
}

/** Stable key used to de-duplicate list entries. */
export function channelKey(ref: Pick<ChannelRef, 'name' | 'handle' | 'id'>): string {
  if (ref.id) return `id:${ref.id}`;
  if (ref.handle) return `handle:${ref.handle}`;
  return `name:${normalizeName(ref.name)}`;
}

/**
 * Whether a channel seen on the page matches a stored entry.
 * - If the entry has an id or handle, it must match by id or handle (names can be spoofed).
 * - Name-only entries match by normalised display name.
 */
export function channelMatches(
  entry: Pick<ChannelRef, 'name' | 'handle' | 'id'>,
  seen: ChannelRef,
): boolean {
  if (entry.id && seen.id && entry.id === seen.id) return true;
  if (entry.handle && seen.handle && entry.handle === seen.handle) return true;
  if ((entry.id || entry.handle) && (seen.id || seen.handle)) {
    // Both sides are strongly identified and they differ: a look-alike display name must not match.
    return false;
  }
  // Feed items often expose only a display name, so fall back to comparing names.
  const name = normalizeName(entry.name);
  return name !== '' && name === normalizeName(seen.name);
}
