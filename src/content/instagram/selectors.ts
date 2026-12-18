/**
 * Instagram markup hooks. Class names are generated, so items are found through their links
 * (/p/CODE/, /reel/CODE/, /reels/CODE/), ARIA labels and <video> elements.
 */
import type { SocialSelectors } from '../social/spec';

/** Links to a post or reel. instagramMediaFromUrl() confirms each match. */
export const MEDIA_LINK_SELECTOR = ['a[href*="/p/"]', 'a[href*="/reel/"]', 'a[href*="/reels/"]', 'a[href*="/tv/"]'].join(', ');

const PICTURE = 'img, video, picture, [style*="background-image"]';

export const CARD_BOUNDARY_SELECTOR = [
  'body',
  'main',
  'nav',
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

/** A feed post is an <article>. */
export const NATURAL_CARD_SELECTOR = 'article, [role="article"], [role="listitem"], [role="gridcell"]';

/** The Reels tab's own button for the next reel. */
export const NEXT_REEL_SELECTOR = '[aria-label="Navigate to next Reel" i]';

export const INSTAGRAM_SELECTORS: SocialSelectors = {
  idSelector: MEDIA_LINK_SELECTOR,
  // Grid tiles are links; feed posts are <article> elements whose pictures are not links.
  thumbnailSelector: `:is(${MEDIA_LINK_SELECTOR}):has(${PICTURE}), article :is(img, video, picture)`,
  // Reel and post pages, and a post opened over the feed (a dialog).
  playerPageSelector: 'main, [role="main"], [role="dialog"]',
};
