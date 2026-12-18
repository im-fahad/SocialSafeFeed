/**
 * Reads video metadata out of YouTube item markup. Several generations of YouTube markup are
 * live at once, so each field has a list of candidate selectors tried in order. Everything
 * read here is plain text (textContent / attributes); no HTML is ever copied.
 */
import { channelFromHref, normalizeHandle } from '../rules/channel-identity';
import { LIMITS } from '../shared/constants';
import type { ChannelRef, MetadataSource, VideoMetadata } from '../shared/types';
import { cleanText } from '../shared/utils/text';
import { videoIdFromUrl } from '../shared/utils/youtube';
import {
  ITEM_SELECTOR,
  PLAYLIST_CONTEXT_TAGS,
  SHORTS_ITEM_TAGS,
  UNSUPPORTED_SELECTOR,
  VIDEO_LINK_SELECTOR,
} from './selectors';
import { STATE_ATTR } from './css';
import type { Extraction, ItemAdapter } from './feed-filter';

export type { Extraction, ItemKind } from './feed-filter';

const TITLE_ATTR_CANDIDATES = ['#video-title', '#video-title-link', 'h3[title]', 'a[title][href*="/watch?"]', 'a[title][href^="/shorts/"]'];
const TITLE_TEXT_CANDIDATES = [
  '#video-title',
  '[class*="lockup-metadata-view-model"][class*="__title"]',
  '[class*="MetadataTitle"]',
  '[class*="metadata-title"]',
  'h3',
  'yt-formatted-string.message',
];
const ARIA_CANDIDATES = ['#video-title-link', 'a#video-title', '#video-title', `a[aria-label][href*="/watch?"]`, 'a[aria-label][href^="/shorts/"]'];
const CHANNEL_NAME_CANDIDATES = [
  'ytd-channel-name #text',
  '#channel-name #text',
  'ytd-channel-name a',
  '#byline',
  '[class*="content-metadata-view-model"] a[href^="/@"]',
  '[class*="content-metadata-view-model"] a[href^="/channel/"]',
  '[class*="content-metadata-view-model"][class*="metadata-row"] span',
];
const CHANNEL_LINK = 'a[href^="/@"], a[href^="/channel/"], a[href*="youtube.com/@"], a[href*="youtube.com/channel/"]';
const DESCRIPTION_CANDIDATES = ['#description-text', '.metadata-snippet-text', '[class*="metadata-snippet"]', '#description'];

function text(el: Element | null): string {
  return el?.textContent.replace(/\s+/g, ' ').trim() ?? '';
}

function firstText(root: Element, selectors: readonly string[]): string {
  for (const selector of selectors) {
    const value = text(root.querySelector(selector));
    if (value) return value;
  }
  return '';
}

function firstAttr(root: Element, selectors: readonly string[], attr: string): string {
  for (const selector of selectors) {
    const value = root.querySelector(selector)?.getAttribute(attr)?.trim();
    if (value) return value;
  }
  return '';
}

/** Video id of an item from its links, or from YouTube's "content-id-…" class on lockups. */
export function findVideoId(item: Element): { videoId: string | null; href: string | null } {
  const links = item.querySelectorAll<HTMLAnchorElement>(VIDEO_LINK_SELECTOR);
  for (const link of links) {
    const href = link.getAttribute('href');
    const id = videoIdFromUrl(href);
    if (id) return { videoId: id, href };
  }
  const classMatch = /\bcontent-id-([A-Za-z0-9_-]{11})\b/.exec(item.querySelector('[class*="content-id-"]')?.className ?? '');
  if (classMatch?.[1]) return { videoId: classMatch[1], href: null };
  return { videoId: null, href: null };
}

/** Channel shown in the header of a channel page, used for items that omit the channel. */
export function pageChannel(doc: Document = document): ChannelRef | null {
  const fromUrl = channelFromHref(doc.location.pathname);
  if (!fromUrl.handle && !fromUrl.id) return null;
  const name =
    text(doc.querySelector('yt-page-header-view-model h1')) ||
    text(doc.querySelector('ytd-c4-tabbed-header-renderer #channel-name #text')) ||
    fromUrl.handle ||
    fromUrl.id ||
    '';
  return { name: cleanText(name, LIMITS.channelNameMax), handle: fromUrl.handle, id: fromUrl.id };
}

function extractChannel(item: Element, fallback: ChannelRef | null): ChannelRef {
  const link = item.querySelector<HTMLAnchorElement>(CHANNEL_LINK);
  const { handle, id } = channelFromHref(link?.getAttribute('href'));
  let name = firstText(item, CHANNEL_NAME_CANDIDATES);
  if (!name && link) name = text(link);
  if (!name && !handle && !id && fallback) return fallback;
  return {
    name: cleanText(name, LIMITS.channelNameMax),
    handle: normalizeHandle(handle),
    id,
  };
}

function isPlaylistOrMix(item: Element, href: string | null): boolean {
  if (!href || PLAYLIST_CONTEXT_TAGS.has(item.localName)) return false;
  try {
    const url = new URL(href, 'https://www.youtube.com');
    // Outside playlist pages, a list= link is a playlist or mix tile, not a single video.
    return url.searchParams.has('list');
  } catch {
    return false;
  }
}

/**
 * Extracts metadata from an outermost item element.
 * - "unsupported": not a single video (playlist, mix, channel card, post) → hidden.
 * - "incomplete": markup not hydrated yet (no video id) → stays pending; re-checked later.
 */
export function extractItem(item: Element, context: { pageChannel: ChannelRef | null; source?: MetadataSource }): Extraction {
  if (item.matches(UNSUPPORTED_SELECTOR) || item.querySelector(UNSUPPORTED_SELECTOR)) return { kind: 'unsupported', meta: null };

  const { videoId, href } = findVideoId(item);
  if (!videoId) return { kind: 'incomplete', meta: null };
  if (isPlaylistOrMix(item, href)) return { kind: 'unsupported', meta: null };

  const tag = item.localName;
  const shortsChild = [...SHORTS_ITEM_TAGS].some((t) => item.querySelector(t) !== null);
  const isShort = SHORTS_ITEM_TAGS.has(tag) || shortsChild || (href?.includes('/shorts/') ?? false);

  const title = firstAttr(item, TITLE_ATTR_CANDIDATES, 'title') || firstText(item, TITLE_TEXT_CANDIDATES);
  const extraText = title ? '' : firstAttr(item, ARIA_CANDIDATES, 'aria-label');
  const description = firstText(item, DESCRIPTION_CANDIDATES);

  return {
    kind: 'video',
    meta: {
      videoId,
      title: cleanText(title, LIMITS.titleMax),
      channel: extractChannel(item, context.pageChannel),
      description: cleanText(description, LIMITS.descriptionMax),
      extraText: cleanText(extraText, LIMITS.extraTextMax),
      isShort,
      source: context.source ?? 'feed',
    },
  };
}

/** YouTube feed, search, sidebar and shelf items. */
export function youtubeItems(doc: Document = document): ItemAdapter {
  let cache: { path: string; channel: ChannelRef | null } | null = null;
  const currentPageChannel = (): ChannelRef | null => {
    const path = doc.location.pathname;
    if (cache?.path !== path) cache = { path, channel: pageChannel(doc) };
    return cache.channel;
  };
  return {
    extract: (el) => extractItem(el, { pageChannel: currentPageChannel() }),
    idOf: (el) => findVideoId(el).videoId,
    invalidate: () => {
      cache = null;
    },
  };
}

/** The outermost item element containing `node`, if any. */
export function outermostItem(node: Node | null): Element | null {
  let el: Element | null = node instanceof Element ? node : (node?.parentElement ?? null);
  let found: Element | null = null;
  while (el) {
    const hit: Element | null = el.closest(ITEM_SELECTOR);
    if (!hit) break;
    found = hit;
    el = hit.parentElement;
  }
  return found;
}

/**
 * All outermost items inside `root` (including root itself). With `unprocessedOnly`, only
 * items that have never been given a state.
 */
export function collectItems(root: ParentNode, unprocessedOnly = false): Element[] {
  const out: Element[] = [];
  if (root instanceof Element && root.matches(ITEM_SELECTOR)) {
    if (!root.parentElement?.closest(ITEM_SELECTOR)) out.push(root);
    return out;
  }
  const selector = unprocessedOnly ? `:is(${ITEM_SELECTOR}):not([${STATE_ATTR}])` : ITEM_SELECTOR;
  for (const el of root.querySelectorAll(selector)) {
    if (!el.parentElement?.closest(ITEM_SELECTOR)) out.push(el);
  }
  return out;
}

/** Title and channel of the watch page, only if the page shows the expected video. */
export function watchPageMetadata(expectedVideoId: string, doc: Document = document): VideoMetadata | null {
  const flexy = doc.querySelector('ytd-watch-flexy');
  if (flexy?.getAttribute('video-id') !== expectedVideoId) return null;
  const meta = doc.querySelector('ytd-watch-metadata');
  if (!meta) return null;
  const title = text(meta.querySelector('h1'));
  if (!title) return null;
  const owner = meta.querySelector('ytd-video-owner-renderer') ?? meta;
  const link = owner.querySelector<HTMLAnchorElement>(CHANNEL_LINK);
  const { handle, id } = channelFromHref(link?.getAttribute('href'));
  return {
    videoId: expectedVideoId,
    title: cleanText(title, LIMITS.titleMax),
    channel: { name: cleanText(text(owner.querySelector('ytd-channel-name a, ytd-channel-name #text')), LIMITS.channelNameMax), handle, id },
    description: '',
    extraText: '',
    isShort: false,
    source: 'watch',
  };
}
