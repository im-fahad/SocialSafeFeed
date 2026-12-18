/**
 * Facebook content script (content-facebook.js), registered by the service worker only after
 * the user turns Facebook on and grants access to it. Runs at document_start next to
 * content-facebook.css, which hides every video and video thumbnail until it is allowed.
 */
import { startSocialSite } from '../social/main';
import { buildFacebookCss } from './css';
import { FACEBOOK_ITEMS } from './items';

startSocialSite(FACEBOOK_ITEMS, buildFacebookCss);
