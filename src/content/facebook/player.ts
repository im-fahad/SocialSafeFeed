/**
 * The Facebook reel viewer (/reel/ID) and video pages (/watch/?v=ID, /<page>/videos/ID). The
 * binding rules are shared by every social site: see ../social/player.ts.
 */
import type { GuardTarget, PlayerAdapter } from '../watch-guard';
import { socialPlayer, socialTarget, type SocialPlayerOptions } from '../social/player';
import { FACEBOOK_ITEMS } from './items';

export { unbindVideo, visibleArea } from '../social/player';

export function facebookTarget(location: Pick<Location, 'href'>): GuardTarget | null {
  return socialTarget(FACEBOOK_ITEMS, location);
}

/** The video that the links nearest to `video` point at, or null if none or ambiguous. */
export function linkedVideoId(video: Element): string | null {
  return FACEBOOK_ITEMS.linkedItemId(video);
}

export function facebookPlayer(doc: Document = document, options: SocialPlayerOptions = {}): PlayerAdapter {
  return socialPlayer(FACEBOOK_ITEMS, doc, options);
}
