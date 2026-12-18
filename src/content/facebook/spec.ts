/**
 * Facebook for the shared social-site filter: Watch, reels, videos in the feed and the reel
 * viewer. Items are found through their links (/reel/ID, …/videos/ID, /watch/?v=ID).
 */
import { msg } from '../../i18n';
import { LIMITS } from '../../shared/constants';
import type { ChannelRef } from '../../shared/types';
import { facebookThumbnailUrl, facebookVideoFromUrl, type FacebookVideoRef } from '../../shared/utils/facebook';
import type { SocialSpec } from '../social/spec';
import { TRAILING_COUNT, channelNamed, meaningful, text } from '../social/text';
import { CARD_BOUNDARY_SELECTOR, FACEBOOK_SELECTORS, NATURAL_CARD_SELECTOR, NEXT_REEL_SELECTOR, NON_CHANNEL_LINK } from './selectors';

const POST_TEXT = '[data-ad-preview="message"], [data-ad-comet-preview="message"]';
const AUTHOR_LINKS = 'h2 a[href], h3 a[href], h4 a[href], strong a[href]';
const COMMENT_LINK = /[?&](comment_id|reply_comment_id)=/;

/** The video a link points at. Links into comments are ignored: they belong to the post. */
export function linkVideo(link: Element, base: string): FacebookVideoRef | null {
  const href = link.getAttribute('href');
  if (!href || COMMENT_LINK.test(href)) return null;
  return facebookVideoFromUrl(href, base);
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

/**
 * Reel tiles: the only text is the page name and a play count inside the reel link. They are
 * often separate spans with no space between them ("Page name" + "2.9K" reads as
 * "Page name2.9K"), so look at each text node on its own.
 */
function reelTileName(sameVideoLinks: readonly Element[]): string {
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

function channelOf(card: Element, sameVideoLinks: readonly Element[], base: string): ChannelRef {
  const candidates = [...card.querySelectorAll(AUTHOR_LINKS), ...card.querySelectorAll('a[href]')];
  for (const link of candidates) {
    if (!isChannelLink(link, base)) continue;
    const value = text(link);
    if (value && value.length <= LIMITS.channelNameMax && meaningful(value)) return channelNamed(value);
  }
  return channelNamed(reelTileName(sameVideoLinks));
}

export const FACEBOOK_SPEC: SocialSpec = {
  ...FACEBOOK_SELECTORS,
  site: 'facebook',
  siteName: 'Facebook',
  homeUrl: 'https://www.facebook.com/',
  idAttributes: ['href'],
  itemOf: linkVideo,
  targetOf: (href) => facebookVideoFromUrl(href),
  boundarySelector: CARD_BOUNDARY_SELECTOR,
  naturalCardSelector: NATURAL_CARD_SELECTOR,
  postTextSelector: POST_TEXT,
  nextSelector: NEXT_REEL_SELECTOR,
  channelOf,
  thumbnailUrl: facebookThumbnailUrl,
  sources: { feed: 'facebook-feed', player: 'facebook-player' },
  nouns: { video: msg('video'), short: msg('reel'), shorts: msg('reels') },
};
