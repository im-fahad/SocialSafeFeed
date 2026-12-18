/** Fail-closed stylesheet for TikTok (content-tiktok.css); rules in ../social/css.ts. */
import { buildSocialCss } from '../social/css';
import { TIKTOK_SELECTORS } from './selectors';

export function buildTikTokCss(): string {
  return buildSocialCss('TikTok', 'src/content/tiktok/css.ts', TIKTOK_SELECTORS);
}
