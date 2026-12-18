import type { SocialSelectors } from '../social/spec';

/**
 * Facebook markup hooks. Facebook's class names are generated and change constantly, so
 * nothing here relies on them: items are found through their links (/reel/ID, …/videos/ID,
 * /watch/?v=ID), ARIA roles and <video> elements, which Facebook keeps stable for
 * accessibility and sharing.
 */

/** Links to a single video or reel. facebookVideoFromUrl() confirms each match. */
export const VIDEO_LINK_SELECTOR = [
  'a[href*="/reel/"]',
  'a[href*="/videos/"]',
  'a[href*="/watch/?v="]',
  'a[href*="/watch?v="]',
  'a[href*="/watch/live/?v="]',
].join(', ');

/** A thumbnail inside a video link: an image, a video, an SVG image or a CSS background. */
export const THUMBNAIL_CONTENT = 'img, video, image, [style*="background-image"]';

/**
 * Regions an item never extends past: the feed or list holding many items, the page frame,
 * and dialogs.
 */
export const CARD_BOUNDARY_SELECTOR = [
  'body',
  '[role="main"]',
  '[role="feed"]',
  '[role="list"]',
  '[role="grid"]',
  '[role="dialog"]',
  '[role="navigation"]',
  '[role="banner"]',
  '[role="complementary"]',
  '[role="contentinfo"]',
].join(', ');

/** Elements that are a whole item by themselves: climbing stops at (and includes) them. */
export const NATURAL_CARD_SELECTOR = '[role="article"], [role="listitem"], [role="gridcell"], [aria-posinset]';

/** Buttons that move the reel viewer to the next reel. */
export const NEXT_REEL_SELECTOR = [
  '[aria-label="Next card" i]',
  '[aria-label="Next reel" i]',
  '[aria-label="Next video" i]',
  '[aria-label="Next" i][role="button"]',
].join(', ');

/** Facebook's own page and profile links that are never a channel name. */
export const NON_CHANNEL_LINK = /\/(hashtag|reel|watch\/?\?|videos|photo|photos|stories|groups\/[^/]+\/posts|events|share|sharer|login|help|privacy|policies|ads)\b|[?&](comment_id|reply_comment_id)=/;

/** What the stylesheet hides until it is allowed. */
export const FACEBOOK_SELECTORS: SocialSelectors = {
  idSelector: VIDEO_LINK_SELECTOR,
  thumbnailSelector: `:is(${VIDEO_LINK_SELECTOR}):has(${THUMBNAIL_CONTENT})`,
  playerPageSelector: '[role="main"]',
};
