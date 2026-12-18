/** Fail-closed stylesheet for Instagram (content-instagram.css); rules in ../social/css.ts. */
import { buildSocialCss } from '../social/css';
import { INSTAGRAM_SELECTORS } from './selectors';

export function buildInstagramCss(): string {
  return buildSocialCss('Instagram', 'src/content/instagram/css.ts', INSTAGRAM_SELECTORS);
}
