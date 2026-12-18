/**
 * Instagram content script (content-instagram.js), registered by the service worker only after
 * the user turns Instagram on and grants access to it. Runs at document_start next to
 * content-instagram.css, which hides every video and post picture until it is allowed.
 */
import { startSocialSite } from '../social/main';
import { buildInstagramCss } from './css';
import { INSTAGRAM_ITEMS } from './spec';

startSocialSite(INSTAGRAM_ITEMS, buildInstagramCss);
