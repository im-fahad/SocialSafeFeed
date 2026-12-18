/**
 * Fail-closed stylesheet for Facebook, injected at document_start (content-facebook.css).
 * The rules are shared by every social site: see ../social/css.ts.
 */
import { buildSocialCss } from '../social/css';
import { FACEBOOK_SELECTORS } from './selectors';

export { CARD_ATTR, PLAYER_VIDEO_ATTR, PLAYER_PAGE_ATTR as FB_PLAYER_PAGE_ATTR } from '../social/css';

export function buildFacebookCss(): string {
  return buildSocialCss('Facebook', 'src/content/facebook/css.ts', FACEBOOK_SELECTORS);
}
