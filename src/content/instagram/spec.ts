/**
 * Instagram for the shared social-site filter: Reels (the Reels tab, reel pages), posts in the
 * feed and on profiles, and post pages. Posts are filtered whether they hold a video or photos,
 * since a link does not say which.
 */
import { msg } from '../../i18n';
import { instagramMediaFromUrl, instagramThumbnailUrl, instagramUserFromUrl } from '../../shared/utils/instagram';
import { socialItems } from '../social/items';
import type { SocialSpec } from '../social/spec';
import { channelFromLinks } from '../social/text';
import { CARD_BOUNDARY_SELECTOR, INSTAGRAM_SELECTORS, NATURAL_CARD_SELECTOR, NEXT_REEL_SELECTOR } from './selectors';

export const INSTAGRAM_SPEC: SocialSpec = {
  ...INSTAGRAM_SELECTORS,
  site: 'instagram',
  siteName: 'Instagram',
  homeUrl: 'https://www.instagram.com/',
  idAttributes: ['href'],
  itemOf: (el, base) => instagramMediaFromUrl(el.getAttribute('href'), base),
  targetOf: (href) => instagramMediaFromUrl(href),
  boundarySelector: CARD_BOUNDARY_SELECTOR,
  naturalCardSelector: NATURAL_CARD_SELECTOR,
  nextSelector: NEXT_REEL_SELECTOR,
  channelOf: (container, itemElements, base) => channelFromLinks(container, itemElements, base, instagramUserFromUrl),
  thumbnailUrl: instagramThumbnailUrl,
  sources: { feed: 'instagram-feed', player: 'instagram-player' },
  nouns: { video: msg('post'), short: msg('reel'), shorts: msg('reels') },
};

export const INSTAGRAM_ITEMS = socialItems(INSTAGRAM_SPEC);
