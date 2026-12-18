/**
 * Facebook items: a Watch tile, a reel tile, a feed post with a video. The card logic is shared
 * by every social site (../social/items.ts).
 */
import type { ItemAdapter } from '../feed-filter';
import { socialItems } from '../social/items';
import { FACEBOOK_SPEC } from './spec';

export { CARD_SELECTOR, type CardChanges } from '../social/items';
export { linkVideo } from './spec';

export const FACEBOOK_ITEMS = socialItems(FACEBOOK_SPEC);

export const { baseOf, cardFor, markCards, verifyCard, extractCard, metadataNear } = FACEBOOK_ITEMS;

/** The one video an element's links point at: null when none, or more than one. */
export const singleVideoId = FACEBOOK_ITEMS.singleItemId;

/** Facebook items for FeedFilter. */
export function facebookItems(): ItemAdapter {
  return FACEBOOK_ITEMS.adapter();
}
