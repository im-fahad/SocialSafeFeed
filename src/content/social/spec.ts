/**
 * What the shared social-site filter (Facebook, Instagram, TikTok) needs to know about one site.
 *
 * These sites have no item elements of their own, so an item ("card") is derived from the
 * elements that name a video: links to it, and on some sites the player elements themselves.
 * Everything else (finding cards, the stylesheet, the player on reel and video pages) is shared.
 */
import type { SocialSite } from '../../shared/sites';
import type { ChannelRef, MetadataSource } from '../../shared/types';

/** The item an element names. */
export interface ItemRef {
  /** Prefixed id: "fb:…", "ig:…", "tt:…". */
  id: string;
  /** Short-form video (a reel). */
  isReel: boolean;
}

/**
 * The selectors the stylesheet is built from. Kept free of browser APIs, so the stylesheet can
 * be generated at build time.
 */
export interface SocialSelectors {
  /** Elements that name one item: links, and on some sites player elements. */
  idSelector: string;
  /** Item pictures, hidden anywhere on the page until their item is allowed. */
  thumbnailSelector: string;
  /** Hidden on a reel or video page until its video is allowed (caption, comments). */
  playerPageSelector: string;
  /**
   * Page chrome that describes whichever item is on screen, outside the item itself (TikTok's
   * caption and buttons). Shown only while the item most in view is allowed.
   */
  currentChromeSelector?: string;
  /**
   * Items of a feed that shows one item per screen (TikTok's For You). One that is not allowed
   * keeps its space (hidden) instead of being removed, so the site can still scroll past it and
   * load more, and it is skipped while it is the item in view.
   */
  scrollItemSelector?: string;
}

export interface SocialSpec extends SocialSelectors {
  site: SocialSite;
  siteName: string;
  /** Base for relative links in documents without an https address (parsed fragments). */
  homeUrl: string;
  /** Attributes whose change can make an element name another item. */
  idAttributes: readonly string[];
  /** The item an element matching idSelector names, or null. */
  itemOf(el: Element, base: string): ItemRef | null;
  /** The item a page address shows (reel and video pages), or null for any other page. */
  targetOf(href: string): ItemRef | null;
  /** Regions a card never extends past: feeds, lists, the page frame, dialogs. */
  boundarySelector: string;
  /** Elements that are a whole item by themselves: climbing stops at (and includes) them. */
  naturalCardSelector: string;
  /** Images whose alt text is the item's caption, anywhere in the card (TikTok's poster). */
  captionImageSelector?: string;
  /** A post's own text, if the site marks it. */
  postTextSelector?: string;
  /** The button that moves the reel viewer on to the next reel. */
  nextSelector: string;
  /** Who posted the item, from the card or the container around a video. */
  channelOf(container: Element, itemElements: readonly Element[], base: string): ChannelRef;
  /** A thumbnail address on the site's own image servers, or null. */
  thumbnailUrl(raw: unknown): string | null;
  /**
   * Caption and author the site shows outside the card for the item on screen (TikTok), when
   * they belong to `card`: `caption` is what the card itself says.
   */
  sharedDetails?(card: Element, caption: string): { description: string; channel: ChannelRef } | null;
  sources: { feed: MetadataSource; player: MetadataSource };
  /** Names used in messages, in English (translated where shown). */
  nouns: { video: string; short: string; shorts: string };
}
