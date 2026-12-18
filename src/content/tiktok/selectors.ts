/**
 * TikTok markup hooks. TikTok marks its own elements with data-e2e attributes (kept stable for
 * its tests) and names each video on its player elements (data-player-item-id,
 * id="xgwrapper-N-ID"), so a video is known even where nothing links to it (the For You feed).
 */
import type { SocialSelectors } from '../social/spec';

/** Links to a video or photo post (/@user/video/ID). tiktokVideoFromUrl() confirms each match. */
export const VIDEO_LINK_SELECTOR = 'a[href*="/video/"], a[href*="/photo/"]';
/** Player elements that carry the video's id. tiktokVideoFromElement() confirms each match. */
export const PLAYER_ID_SELECTOR = '[data-player-item-id], [id^="xgwrapper-"]';
/** One video of the For You feed. */
export const FEED_ITEM_SELECTOR = '[data-e2e="recommend-list-item-container"]';
/** Caption, account and buttons drawn over the feed for the video in view. */
export const CHROME_SELECTOR = '[data-e2e="anchoring-chrome-host"]';
export const DESCRIPTION_LAYER_SELECTOR = '[data-e2e="anchoring-description-layer"]';
export const DESCRIPTION_SELECTOR = '[data-e2e="video-desc"]';

export const CARD_BOUNDARY_SELECTOR = [
  'body',
  'main',
  'nav',
  '[role="main"]',
  '[role="feed"]',
  '[role="list"]',
  '[role="grid"]',
  '[role="navigation"]',
  '[role="banner"]',
  '[role="complementary"]',
  '[role="contentinfo"]',
].join(', ');

export const NATURAL_CARD_SELECTOR = [
  'article',
  FEED_ITEM_SELECTOR,
  '[data-e2e="explore-item"]',
  '[data-e2e="user-post-item"]',
  '[role="article"]',
  '[role="listitem"]',
].join(', ');

/** "Next video" in the For You feed and on video pages. */
export const NEXT_VIDEO_SELECTOR = '[data-e2e="feed-navigation-next"], [aria-label="Go to next video" i], button[aria-label="Next video" i]';

export const TIKTOK_SELECTORS: SocialSelectors = {
  idSelector: `${VIDEO_LINK_SELECTOR}, ${PLAYER_ID_SELECTOR}`,
  thumbnailSelector: `:is(${VIDEO_LINK_SELECTOR}):has(img, video, picture, [style*="background-image"]), ${FEED_ITEM_SELECTOR} :is(img, picture)`,
  playerPageSelector: CHROME_SELECTOR,
  currentChromeSelector: CHROME_SELECTOR,
  scrollItemSelector: FEED_ITEM_SELECTOR,
};
