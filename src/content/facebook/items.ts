/**
 * Finds and reads Facebook items: a Watch tile, a reel tile, a feed post with a video.
 *
 * Facebook's markup has no item elements of its own, so an item ("card") is derived from its
 * links: starting at a video link, the card is the highest ancestor whose video links all point
 * at that same video. Climbing stops at feeds, lists, the page frame and dialogs, and at
 * elements that are a whole item by themselves (role=article, role=listitem). A card therefore
 * never holds two videos, which is what lets the stylesheet show everything inside an allowed
 * card.
 *
 * Everything read here is plain text from attributes and textContent; no HTML is copied.
 */
import { LIMITS } from '../../shared/constants';
import type { ChannelRef, VideoMetadata } from '../../shared/types';
import { facebookThumbnailUrl, facebookVideoFromUrl, type FacebookVideoRef } from '../../shared/utils/facebook';
import { cleanText } from '../../shared/utils/text';
import { STATE_ATTR, VIDEO_ATTR } from '../css';
import type { Extraction, ItemAdapter } from '../feed-filter';
import { CARD_ATTR } from './css';
import { CARD_BOUNDARY_SELECTOR, MAX_CARD_DEPTH, NATURAL_CARD_SELECTOR, NON_CHANNEL_LINK, VIDEO_LINK_SELECTOR } from './selectors';

export const CARD_SELECTOR = `[${CARD_ATTR}]`;

/** The video a link points at. Links into comments are ignored: they belong to the post. */
export function linkVideo(link: Element, base: string): FacebookVideoRef | null {
  const href = link.getAttribute('href');
  if (!href || /[?&](comment_id|reply_comment_id)=/.test(href)) return null;
  return facebookVideoFromUrl(href, base);
}

/** Base for relative links: the page address (documents without one, such as parsed ones, use Facebook's). */
export function baseOf(el: Element): string {
  const url = el.ownerDocument.URL;
  return url.startsWith('https://') ? url : 'https://www.facebook.com/';
}

function videoLinksIn(root: Element): Element[] {
  const links = [...root.querySelectorAll(VIDEO_LINK_SELECTOR)];
  if (root.matches(VIDEO_LINK_SELECTOR)) links.unshift(root);
  return links;
}

/**
 * The one video an element's links point at: null when it has no video link, or links to
 * more than one video.
 */
export function singleVideoId(el: Element): string | null {
  const base = baseOf(el);
  let id: string | null = null;
  for (const link of videoLinksIn(el)) {
    const ref = linkVideo(link, base);
    if (!ref) continue;
    if (id === null) id = ref.id;
    else if (id !== ref.id) return null;
  }
  return id;
}

/** True if every video link inside `el` points at `id` (an element with none qualifies). */
function onlyLinksTo(el: Element, id: string, base: string): boolean {
  for (const link of el.querySelectorAll(VIDEO_LINK_SELECTOR)) {
    const ref = linkVideo(link, base);
    if (ref && ref.id !== id) return false;
  }
  return true;
}

/** The card a video link belongs to (the link itself when nothing above it qualifies). */
export function cardFor(link: Element, id: string): Element {
  const base = baseOf(link);
  let card: Element = link;
  let el = link.parentElement;
  for (let depth = 0; el && depth < MAX_CARD_DEPTH; depth++, el = el.parentElement) {
    if (el.matches(CARD_BOUNDARY_SELECTOR) || !onlyLinksTo(el, id, base)) break;
    card = el;
    if (el.matches(NATURAL_CARD_SELECTOR)) break;
  }
  return card;
}

function clearCard(el: Element): void {
  el.removeAttribute(CARD_ATTR);
  el.removeAttribute(STATE_ATTR);
  el.removeAttribute(VIDEO_ATTR);
}

export interface CardChanges {
  /** Cards that were marked or re-pointed: they need (re)classification. */
  marked: Element[];
  /** Elements that stopped being cards. */
  cleared: Element[];
}

/**
 * Marks the card of every video link under `root`. Synchronous and cheap enough to run in the
 * MutationObserver callback, so a new item is hidden before it is first painted.
 */
export function markCards(root: Element | Document, changes: CardChanges = { marked: [], cleared: [] }): CardChanges {
  const scope = root instanceof Document ? root.documentElement : root;
  const base = baseOf(scope);
  for (const link of videoLinksIn(scope)) {
    const ref = linkVideo(link, base);
    if (!ref) continue;
    const owner = link.closest(CARD_SELECTOR);
    if (owner?.getAttribute(CARD_ATTR) === ref.id) continue;
    if (owner) verifyCard(owner, changes);
    if (link.closest(CARD_SELECTOR)?.getAttribute(CARD_ATTR) === ref.id) continue;
    const card = cardFor(link, ref.id);
    // A smaller card of the same video may already sit inside: the new one replaces it.
    for (const inner of card.querySelectorAll(CARD_SELECTOR)) {
      clearCard(inner);
      changes.cleared.push(inner);
    }
    card.setAttribute(CARD_ATTR, ref.id);
    changes.marked.push(card);
  }
  return changes;
}

/**
 * Re-reads a marked card after its content changed: it keeps its video, now points at another
 * one (recycled element), or stopped being a card (no video link, or links to two videos).
 * Returns the card if it is still one.
 */
export function verifyCard(card: Element, changes: CardChanges = { marked: [], cleared: [] }): Element | null {
  const id = singleVideoId(card);
  if (id === null) {
    clearCard(card);
    changes.cleared.push(card);
    return null;
  }
  if (card.getAttribute(CARD_ATTR) !== id) {
    card.setAttribute(CARD_ATTR, id);
    changes.marked.push(card);
  }
  return card;
}

// ------------------------------------------------------------------ extraction

const DURATION = /^\d{1,2}(:\d{2}){1,2}$/;
const COUNT = /^[\d.,]+\s*[KMB]?(\s*(views?|plays?|reactions?|comments?|shares?))?$/i;
const TIME_AGO = /^(\d+\s*[smhdwy]|\d+\s*(sec|min|hr|hour|day|week|month|year)s?(\s*ago)?|just now|yesterday)$/i;
const GENERIC = /^(reels?|videos?|watch|play|live|see more|follow|share|like|comment)$/i;
const TRAILING_COUNT = /\s+[\d.,]+\s*[KMB]?(\s*(views?|plays?))?$/i;
const POST_TEXT = '[data-ad-preview="message"], [data-ad-comet-preview="message"]';
const AUTHOR_LINKS = 'h2 a[href], h3 a[href], h4 a[href], strong a[href]';

function text(el: Element | null | undefined): string {
  return el?.textContent.replace(/\s+/g, ' ').trim() ?? '';
}

function meaningful(value: string): boolean {
  return value.length >= 3 && !DURATION.test(value) && !COUNT.test(value) && !TIME_AGO.test(value) && !GENERIC.test(value);
}

function longest(values: Iterable<string>): string {
  let best = '';
  for (const value of values) if (meaningful(value) && value.length > best.length) best = value;
  return best;
}

function isChannelLink(link: Element, base: string): boolean {
  const href = link.getAttribute('href');
  if (!href || linkVideo(link, base) || NON_CHANNEL_LINK.test(href)) return false;
  try {
    const url = new URL(href, base);
    return url.hostname.endsWith('facebook.com') && url.pathname !== '/';
  } catch {
    return false;
  }
}

function channelOf(card: Element, sameVideoLinks: Element[], base: string): ChannelRef {
  const candidates = [...card.querySelectorAll(AUTHOR_LINKS), ...card.querySelectorAll('a[href]')];
  let name = '';
  for (const link of candidates) {
    if (!isChannelLink(link, base)) continue;
    const value = text(link);
    if (value && value.length <= LIMITS.channelNameMax && meaningful(value)) {
      name = value;
      break;
    }
  }
  if (!name) name = reelTileName(sameVideoLinks);
  return { name: cleanText(name, LIMITS.channelNameMax), handle: null, id: null };
}

/**
 * Reel tiles: the only text is the page name and a play count inside the reel link. They are
 * often separate spans with no space between them ("Page name" + "2.9K" reads as
 * "Page name2.9K"), so look at each text node on its own.
 */
function reelTileName(sameVideoLinks: Element[]): string {
  for (const link of sameVideoLinks) {
    const label = link.getAttribute('aria-label');
    const walker = link.ownerDocument.createTreeWalker(link, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const value = (node.textContent ?? '').replace(/\s+/g, ' ').trim().replace(TRAILING_COUNT, '').trim();
      if (value && value !== label && meaningful(value) && value.length <= 80) return value;
    }
  }
  return '';
}

function thumbnailOf(card: Element, sameVideoLinks: Element[]): string | null {
  const images = [...sameVideoLinks.flatMap((link) => [...link.querySelectorAll('img')]), ...card.querySelectorAll('img')];
  for (const img of images) {
    const url = facebookThumbnailUrl(img.getAttribute('src'));
    if (url) return url;
  }
  const poster = card.querySelector('video[poster]')?.getAttribute('poster');
  return facebookThumbnailUrl(poster);
}

/** Reads a card's metadata. */
export function extractCard(card: Element): Extraction {
  const id = singleVideoId(card);
  if (!id) return { kind: 'incomplete', meta: null };
  const base = baseOf(card);
  const links = videoLinksIn(card).filter((link) => linkVideo(link, base)?.id === id);
  const isShort = links.some((link) => linkVideo(link, base)?.isReel === true);

  const title = longest(
    links.flatMap((link) => [link.getAttribute('aria-label') ?? '', text(link), ...[...link.querySelectorAll('img[alt]')].map((img) => img.getAttribute('alt') ?? '')]),
  );
  const description = text(card.querySelector(POST_TEXT));
  const channel = channelOf(card, links, base);
  // Without a caption the rest of the card (page name, labels) is all there is to go on.
  const extraText = title ? '' : text(card);
  const thumbnailUrl = thumbnailOf(card, links);

  const meta: VideoMetadata = {
    videoId: id,
    title: cleanText(title, LIMITS.titleMax),
    channel,
    description: cleanText(description === title ? '' : description, LIMITS.descriptionMax),
    extraText: cleanText(extraText, LIMITS.extraTextMax),
    isShort,
    source: 'facebook-feed',
    ...(thumbnailUrl ? { thumbnailUrl } : {}),
  };
  return { kind: 'video', meta };
}

/** Facebook items for FeedFilter. */
export function facebookItems(): ItemAdapter {
  return {
    extract: extractCard,
    idOf: singleVideoId,
  };
}

/**
 * Metadata around a video element that is not in a card (the reel viewer, a video page):
 * the text of the largest container around it that holds no other video. Used as the
 * player's fallback, since Facebook ids cannot be looked up.
 */
export function metadataNear(video: Element, id: string, isShort: boolean): VideoMetadata | null {
  const card = video.closest(CARD_SELECTOR);
  if (card?.getAttribute(CARD_ATTR) === id) {
    const extraction = extractCard(card);
    if (extraction.meta) return { ...extraction.meta, isShort, source: 'facebook-player' };
  }
  const base = baseOf(video);
  let container: Element | null = null;
  let el = video.parentElement;
  for (let depth = 0; el && depth < MAX_CARD_DEPTH; depth++, el = el.parentElement) {
    if (el.matches('body, [role="main"], [role="feed"], [role="list"]')) break;
    if (el.querySelectorAll('video').length > 1 || !onlyLinksTo(el, id, base)) break;
    container = el;
  }
  if (!container) return null;
  const links = videoLinksIn(container).filter((link) => linkVideo(link, base)?.id === id);
  const caption = longest([...links.flatMap((link) => [link.getAttribute('aria-label') ?? '', text(link)]), text(container.querySelector(POST_TEXT))]);
  const all = text(container);
  if (!caption && !meaningful(all)) return null;
  const thumbnailUrl = facebookThumbnailUrl(video.getAttribute('poster'));
  return {
    videoId: id,
    title: cleanText(caption, LIMITS.titleMax),
    channel: channelOf(container, links, base),
    description: cleanText(caption ? all : '', LIMITS.descriptionMax),
    extraText: cleanText(caption ? '' : all, LIMITS.extraTextMax),
    isShort,
    source: 'facebook-player',
    ...(thumbnailUrl ? { thumbnailUrl } : {}),
  };
}
