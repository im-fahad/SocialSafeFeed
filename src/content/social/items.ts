/**
 * Finds and reads social-site items: a feed post with a video, a reel or video tile.
 *
 * An item ("card") is derived from the elements that name a video (see SocialSpec.idSelector):
 * starting at one, the card is the highest ancestor whose id elements all name that same
 * video. Climbing stops at feeds, lists, the page frame and dialogs, and at elements that are
 * a whole item by themselves (role=article, …). A card therefore never holds two videos, which
 * is what lets the stylesheet show everything inside an allowed card.
 *
 * Everything read here is plain text from attributes and textContent; no HTML is copied.
 */
import { LIMITS } from '../../shared/constants';
import type { VideoMetadata } from '../../shared/types';
import { cleanText } from '../../shared/utils/text';
import { STATE_ATTR, VIDEO_ATTR } from '../css';
import type { Extraction, ItemAdapter } from '../feed-filter';
import { CARD_ATTR } from './css';
import type { ItemRef, SocialSpec } from './spec';
import { longest, meaningful, text } from './text';

export const CARD_SELECTOR = `[${CARD_ATTR}]`;
/** How far above an id element a card may extend. */
export const MAX_CARD_DEPTH = 16;
/** Where the text around a player video stops. */
const PLAYER_BOUNDARY = 'body, main, [role="main"], [role="feed"], [role="list"]';

export interface CardChanges {
  /** Cards that were marked or re-pointed: they need (re)classification. */
  marked: Element[];
  /** Elements that stopped being cards. */
  cleared: Element[];
}

export interface SocialItems {
  readonly spec: SocialSpec;
  /** The item an element names (null unless it matches the spec's idSelector and names one). */
  readonly itemOf: (el: Element, base?: string) => ItemRef | null;
  /** Base for relative links: the page address, or the site's home for parsed documents. */
  readonly baseOf: (el: Element) => string;
  /** The one item an element's id elements name: null when none, or more than one. */
  readonly singleItemId: (el: Element) => string | null;
  /** The card an id element belongs to (the element itself when nothing above it qualifies). */
  readonly cardFor: (idElement: Element, id: string) => Element;
  /**
   * Marks the card of every id element under `root`. Synchronous and cheap enough to run in
   * the MutationObserver callback, so a new item is hidden before it is first painted.
   */
  readonly markCards: (root: Element | Document, changes?: CardChanges) => CardChanges;
  /**
   * Re-reads a marked card after its content changed: it keeps its item, now names another one
   * (recycled element), or stopped being a card. Returns the card if it is still one.
   */
  readonly verifyCard: (card: Element, changes?: CardChanges) => Element | null;
  /** Reads a card's metadata. */
  readonly extractCard: (card: Element) => Extraction;
  /**
   * Metadata around a video element that is not in a card (the reel viewer, a video page): the
   * text of the largest container around it that holds no other video. Used as the player's
   * fallback, since these ids cannot be looked up.
   */
  readonly metadataNear: (video: Element, id: string, isShort: boolean) => VideoMetadata | null;
  /** The item the elements nearest to `video` name, or null if none or ambiguous. */
  readonly linkedItemId: (video: Element) => string | null;
  /** Items for FeedFilter. */
  readonly adapter: () => ItemAdapter;
}

export function socialItems(spec: SocialSpec): SocialItems {
  const baseOf = (el: Element): string => {
    const url = el.ownerDocument.URL;
    return url.startsWith('https://') ? url : spec.homeUrl;
  };

  const itemOf = (el: Element, base = baseOf(el)): ItemRef | null => spec.itemOf(el, base);

  const idElementsIn = (root: Element): Element[] => {
    const found = [...root.querySelectorAll(spec.idSelector)];
    if (root.matches(spec.idSelector)) found.unshift(root);
    return found;
  };

  const singleItemId = (el: Element): string | null => {
    const base = baseOf(el);
    let id: string | null = null;
    for (const source of idElementsIn(el)) {
      const ref = itemOf(source, base);
      if (!ref) continue;
      if (id === null) id = ref.id;
      else if (id !== ref.id) return null;
    }
    return id;
  };

  /** True if every id element inside `el` names `id` (an element with none qualifies). */
  const onlyNames = (el: Element, id: string, base: string): boolean => {
    for (const source of idElementsIn(el)) {
      const ref = itemOf(source, base);
      if (ref && ref.id !== id) return false;
    }
    return true;
  };

  const cardFor = (idElement: Element, id: string): Element => {
    const base = baseOf(idElement);
    let card: Element = idElement;
    let el = idElement.parentElement;
    for (let depth = 0; el && depth < MAX_CARD_DEPTH; depth++, el = el.parentElement) {
      if (el.matches(spec.boundarySelector) || !onlyNames(el, id, base)) break;
      card = el;
      if (el.matches(spec.naturalCardSelector)) break;
    }
    return card;
  };

  const clearCard = (el: Element): void => {
    el.removeAttribute(CARD_ATTR);
    el.removeAttribute(STATE_ATTR);
    el.removeAttribute(VIDEO_ATTR);
  };

  const verifyCard = (card: Element, changes: CardChanges = { marked: [], cleared: [] }): Element | null => {
    const id = singleItemId(card);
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
  };

  const markCards = (root: Element | Document, changes: CardChanges = { marked: [], cleared: [] }): CardChanges => {
    const scope = root instanceof Document ? root.documentElement : root;
    const base = baseOf(scope);
    for (const source of idElementsIn(scope)) {
      const ref = itemOf(source, base);
      if (!ref) continue;
      const owner = source.closest(CARD_SELECTOR);
      if (owner?.getAttribute(CARD_ATTR) === ref.id) continue;
      if (owner) verifyCard(owner, changes);
      if (source.closest(CARD_SELECTOR)?.getAttribute(CARD_ATTR) === ref.id) continue;
      const card = cardFor(source, ref.id);
      // A smaller card of the same item may already sit inside: the new one replaces it.
      for (const inner of card.querySelectorAll(CARD_SELECTOR)) {
        clearCard(inner);
        changes.cleared.push(inner);
      }
      card.setAttribute(CARD_ATTR, ref.id);
      changes.marked.push(card);
    }
    return changes;
  };

  const thumbnailOf = (container: Element, sources: readonly Element[]): string | null => {
    const images = [...sources.flatMap((source) => [...source.querySelectorAll('img')]), ...container.querySelectorAll('img')];
    for (const img of images) {
      const url = spec.thumbnailUrl(img.getAttribute('src'));
      if (url) return url;
    }
    return spec.thumbnailUrl(container.querySelector('video[poster]')?.getAttribute('poster'));
  };

  const altTexts = (root: Element, selector: string): string[] => [...root.querySelectorAll(selector)].map((img) => img.getAttribute('alt') ?? '');

  const extractCard = (card: Element): Extraction => {
    const id = singleItemId(card);
    if (!id) return { kind: 'incomplete', meta: null };
    const base = baseOf(card);
    const sources = idElementsIn(card).filter((source) => itemOf(source, base)?.id === id);
    const isShort = sources.some((source) => itemOf(source, base)?.isReel === true);

    let title = longest(sources.flatMap((source) => [source.getAttribute('aria-label') ?? '', text(source), ...altTexts(source, 'img[alt]')]));
    if (!title && spec.captionImageSelector) title = longest(altTexts(card, spec.captionImageSelector));
    const shared = spec.sharedDetails?.(card, title) ?? null;
    let description = spec.postTextSelector ? text(card.querySelector(spec.postTextSelector)) : '';
    if (!description && shared) description = shared.description;
    let channel = spec.channelOf(card, sources, base);
    if (!channel.name && shared) channel = shared.channel;
    // Without a caption the rest of the card (account name, labels) is all there is to go on.
    const extraText = title ? '' : text(card);
    const thumbnailUrl = thumbnailOf(card, sources);

    const meta: VideoMetadata = {
      videoId: id,
      title: cleanText(title, LIMITS.titleMax),
      channel,
      description: cleanText(description === title ? '' : description, LIMITS.descriptionMax),
      extraText: cleanText(extraText, LIMITS.extraTextMax),
      isShort,
      source: spec.sources.feed,
      ...(thumbnailUrl ? { thumbnailUrl } : {}),
    };
    return { kind: 'video', meta };
  };

  const metadataNear = (video: Element, id: string, isShort: boolean): VideoMetadata | null => {
    const card = video.closest(CARD_SELECTOR);
    if (card?.getAttribute(CARD_ATTR) === id) {
      const extraction = extractCard(card);
      if (extraction.meta) return { ...extraction.meta, isShort, source: spec.sources.player };
    }
    const base = baseOf(video);
    let container: Element | null = null;
    let el = video.parentElement;
    for (let depth = 0; el && depth < MAX_CARD_DEPTH; depth++, el = el.parentElement) {
      if (el.matches(PLAYER_BOUNDARY)) break;
      if (el.querySelectorAll('video').length > 1 || !onlyNames(el, id, base)) break;
      container = el;
    }
    if (!container) return null;
    const sources = idElementsIn(container).filter((source) => itemOf(source, base)?.id === id);
    const caption = longest([
      ...sources.flatMap((source) => [source.getAttribute('aria-label') ?? '', text(source)]),
      ...(spec.captionImageSelector ? altTexts(container, spec.captionImageSelector) : []),
      spec.postTextSelector ? text(container.querySelector(spec.postTextSelector)) : '',
    ]);
    const all = text(container);
    if (!caption && !meaningful(all)) return null;
    const shared = spec.sharedDetails?.(container, caption) ?? null;
    let channel = spec.channelOf(container, sources, base);
    if (!channel.name && shared) channel = shared.channel;
    const thumbnailUrl = spec.thumbnailUrl(video.getAttribute('poster'));
    return {
      videoId: id,
      title: cleanText(caption, LIMITS.titleMax),
      channel,
      description: cleanText(caption ? [all, shared?.description ?? ''].filter((part) => part && part !== caption).join(' ') : '', LIMITS.descriptionMax),
      extraText: cleanText(caption ? '' : all, LIMITS.extraTextMax),
      isShort,
      source: spec.sources.player,
      ...(thumbnailUrl ? { thumbnailUrl } : {}),
    };
  };

  const linkedItemId = (video: Element): string | null => {
    const base = baseOf(video);
    let el = video.parentElement;
    for (let depth = 0; el && depth < MAX_CARD_DEPTH; depth++, el = el.parentElement) {
      if (el.matches('body, main, [role="main"]')) return null;
      const ids = new Set<string>();
      for (const source of idElementsIn(el)) {
        const ref = itemOf(source, base);
        if (ref) ids.add(ref.id);
      }
      if (ids.size === 1) return [...ids][0] ?? null;
      if (ids.size > 1) return null;
    }
    return null;
  };

  return {
    spec,
    itemOf,
    baseOf,
    singleItemId,
    cardFor,
    markCards,
    verifyCard,
    extractCard,
    metadataNear,
    linkedItemId,
    adapter: () => ({ extract: extractCard, idOf: singleItemId }),
  };
}
