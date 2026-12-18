/**
 * TikTok for the shared social-site filter: the For You feed, Explore and profile grids, and
 * video pages. Every TikTok video counts as a short video.
 *
 * In the feed TikTok draws one caption layer over whichever video is in view, outside that
 * video's own element. Its text is used for a video only when it is that video's caption (the
 * video's poster image carries the same text), so it is never credited to the wrong video.
 */
import { msg } from '../../i18n';
import type { ChannelRef } from '../../shared/types';
import { tiktokThumbnailUrl, tiktokUserFromUrl, tiktokVideoFromElement, tiktokVideoFromUrl } from '../../shared/utils/tiktok';
import { socialItems } from '../social/items';
import type { SocialSpec } from '../social/spec';
import { channelFromLinks, text } from '../social/text';
import {
  CARD_BOUNDARY_SELECTOR,
  DESCRIPTION_LAYER_SELECTOR,
  DESCRIPTION_SELECTOR,
  NATURAL_CARD_SELECTOR,
  NEXT_VIDEO_SELECTOR,
  TIKTOK_SELECTORS,
} from './selectors';

/** Captions this short could belong to many videos: they must match exactly. */
const MIN_PREFIX_MATCH = 12;

const normalize = (value: string): string => value.replace(/\s+/g, ' ').trim().toLowerCase();

/** Whether two captions are the same text (one may be cut short with "…"). */
export function sameCaption(a: string, b: string): boolean {
  const x = normalize(a).replace(/…$/, '');
  const y = normalize(b).replace(/…$/, '');
  if (!x || !y) return false;
  if (x === y) return true;
  const [shorter, longer] = x.length <= y.length ? [x, y] : [y, x];
  return shorter.length >= MIN_PREFIX_MATCH && longer.startsWith(shorter);
}

function sharedDetails(card: Element, caption: string): { description: string; channel: ChannelRef } | null {
  const layer = card.ownerDocument.querySelector(DESCRIPTION_LAYER_SELECTOR);
  if (!layer || !caption) return null;
  const description = text(layer.querySelector(DESCRIPTION_SELECTOR));
  if (!sameCaption(description, caption)) return null;
  return { description, channel: channelFromLinks(layer, [], 'https://www.tiktok.com/', tiktokUserFromUrl) };
}

export const TIKTOK_SPEC: SocialSpec = {
  ...TIKTOK_SELECTORS,
  site: 'tiktok',
  siteName: 'TikTok',
  homeUrl: 'https://www.tiktok.com/',
  idAttributes: ['href', 'id', 'data-player-item-id'],
  itemOf: (el, base) => (el.hasAttribute('href') ? tiktokVideoFromUrl(el.getAttribute('href'), base) : tiktokVideoFromElement(el)),
  targetOf: (href) => tiktokVideoFromUrl(href),
  boundarySelector: CARD_BOUNDARY_SELECTOR,
  naturalCardSelector: NATURAL_CARD_SELECTOR,
  // The poster image's alt text is the caption.
  captionImageSelector: 'img[alt]',
  nextSelector: NEXT_VIDEO_SELECTOR,
  channelOf: (container, itemElements, base) => channelFromLinks(container, itemElements, base, tiktokUserFromUrl),
  thumbnailUrl: tiktokThumbnailUrl,
  sharedDetails,
  sources: { feed: 'tiktok-feed', player: 'tiktok-player' },
  nouns: { video: msg('video'), short: msg('video'), shorts: msg('videos') },
};

export const TIKTOK_ITEMS = socialItems(TIKTOK_SPEC);
