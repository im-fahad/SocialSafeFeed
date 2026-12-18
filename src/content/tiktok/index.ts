/**
 * TikTok content script (content-tiktok.js), registered by the service worker only after the
 * user turns TikTok on and grants access to it. Runs at document_start next to
 * content-tiktok.css, which hides every video and video thumbnail until it is allowed.
 */
import { startSocialSite } from '../social/main';
import { buildTikTokCss } from './css';
import { TIKTOK_ITEMS } from './spec';

startSocialSite(TIKTOK_ITEMS, buildTikTokCss);
