/**
 * The Facebook reel viewer (/reel/ID) and video pages (/watch/?v=ID, /<page>/videos/ID).
 *
 * Facebook plays everything through blob: URLs, so a <video> element does not say which video
 * it shows. The adapter "binds" one element at a time to the video in the URL
 * (data-ysf-player-video="fb:ID"), and the stylesheet shows only a bound element, only while
 * <html data-ysf-player="allowed">. Every other video on the page stays hidden unless it sits
 * in an allowed card.
 *
 * Binding rules, so an element is never shown under another video's approval:
 * - Only the most visible large video is bound, and binding it unbinds every other element.
 * - If links around the element point at a video, that must be the URL's video.
 * - Otherwise an element is bound at most once per visit of a URL: a second, new element
 *   appearing while the URL still names the old video (in-app navigation that renders before
 *   the URL changes) waits for the new URL.
 * - An element that loads a new source loses its binding (see unbindVideo).
 */
import { msg } from '../../i18n';
import type { MetadataSource } from '../../shared/types';
import { facebookVideoFromUrl } from '../../shared/utils/facebook';
import { STATE_ATTR } from '../css';
import type { GuardTarget, PlayerAdapter } from '../watch-guard';
import { CARD_ATTR, FB_PLAYER_PAGE_ATTR, PLAYER_VIDEO_ATTR } from './css';
import { baseOf, linkVideo, metadataNear } from './items';
import { MAX_CARD_DEPTH, NEXT_REEL_SELECTOR, VIDEO_LINK_SELECTOR } from './selectors';

/** A video smaller than this (in visible CSS pixels) is a preview, not the player. */
const MIN_PLAYER_AREA = 200 * 150;
const SOURCE: MetadataSource = 'facebook-player';

export function facebookTarget(location: Pick<Location, 'href' | 'pathname'>): GuardTarget | null {
  const ref = facebookVideoFromUrl(location.href);
  return ref ? { videoId: ref.id, isShort: ref.isReel, source: SOURCE } : null;
}

/** Visible area of an element in CSS pixels (replaceable in tests, where there is no layout). */
export function visibleArea(el: Element): number {
  const rect = el.getBoundingClientRect();
  const view = el.ownerDocument.defaultView;
  if (!view || rect.width === 0 || rect.height === 0) return 0;
  const width = Math.min(rect.right, view.innerWidth) - Math.max(rect.left, 0);
  const height = Math.min(rect.bottom, view.innerHeight) - Math.max(rect.top, 0);
  if (width <= 0 || height <= 0) return 0;
  // Less than half on screen: not the one being watched.
  return width * height >= (rect.width * rect.height) / 2 ? width * height : 0;
}

/** The video that the links nearest to `video` point at, or null if none or ambiguous. */
export function linkedVideoId(video: Element): string | null {
  const base = baseOf(video);
  let el = video.parentElement;
  for (let depth = 0; el && depth < MAX_CARD_DEPTH; depth++, el = el.parentElement) {
    if (el.matches('body, [role="main"]')) return null;
    const ids = new Set<string>();
    for (const link of el.querySelectorAll(VIDEO_LINK_SELECTOR)) {
      const ref = linkVideo(link, base);
      if (ref) ids.add(ref.id);
    }
    if (ids.size === 1) return [...ids][0] ?? null;
    if (ids.size > 1) return null;
  }
  return null;
}

/** A bound player video loaded a new source: it may show another video now. */
export function unbindVideo(video: Element): boolean {
  if (!video.hasAttribute(PLAYER_VIDEO_ATTR)) return false;
  video.removeAttribute(PLAYER_VIDEO_ATTR);
  return true;
}

export interface FacebookPlayerOptions {
  visibleArea?: (el: Element) => number;
}

export function facebookPlayer(doc: Document = document, options: FacebookPlayerOptions = {}): PlayerAdapter {
  const area = options.visibleArea ?? visibleArea;
  // The visit whose single "first come" binding has been used.
  let visit: { videoId: string; href: string; bound: boolean } | null = null;

  const mostVisibleVideo = (): HTMLVideoElement | null => {
    let best: HTMLVideoElement | null = null;
    let bestArea = MIN_PLAYER_AREA - 1;
    for (const video of doc.querySelectorAll('video')) {
      const a = area(video);
      if (a > bestArea) {
        best = video;
        bestArea = a;
      }
    }
    return best;
  };

  const bind = (video: Element, videoId: string): void => {
    for (const other of doc.querySelectorAll(`[${PLAYER_VIDEO_ATTR}]`)) if (other !== video) other.removeAttribute(PLAYER_VIDEO_ATTR);
    video.setAttribute(PLAYER_VIDEO_ATTR, videoId);
  };

  const boundTo = (videoId: string): HTMLVideoElement | null =>
    doc.querySelector<HTMLVideoElement>(`video[${PLAYER_VIDEO_ATTR}="${videoId}"]`);

  return {
    target(location) {
      const target = facebookTarget(location);
      // Side effect on purpose: the stylesheet hides the page body of a player page until its
      // video is allowed, and this is called on every URL change.
      const root = doc.documentElement;
      if (target) root.setAttribute(FB_PLAYER_PAGE_ATTR, target.isShort ? 'reel' : 'video');
      else root.removeAttribute(FB_PLAYER_PAGE_ATTR);
      if (target && (visit?.videoId !== target.videoId || visit.href !== location.href)) {
        visit = { videoId: target.videoId, href: location.href, bound: false };
      }
      return target;
    },

    playerShows(target) {
      const video = mostVisibleVideo();
      if (!video) return true; // nothing on screen; a video that appears later starts unbound (hidden)
      const bound = video.getAttribute(PLAYER_VIDEO_ATTR);
      const linked = linkedVideoId(video);
      if (bound === target.videoId) return linked === null || linked === target.videoId;
      if (linked !== null) {
        if (linked !== target.videoId) return false;
        bind(video, target.videoId);
        return true;
      }
      if (bound !== null) return false; // still bound to the previous video: wait for the next URL
      if (visit?.videoId !== target.videoId || visit.bound) return false;
      visit.bound = true;
      bind(video, target.videoId);
      return true;
    },

    fallback(target) {
      const video = boundTo(target.videoId) ?? mostVisibleVideo();
      if (!video) return null;
      return metadataNear(video, target.videoId, target.isShort);
    },

    mainVideo: (target) => boundTo(target.videoId),

    nextControl() {
      const button = doc.querySelector<HTMLElement>(NEXT_REEL_SELECTOR);
      if (button && button.getAttribute('aria-disabled') !== 'true') return () => button.click();
      return null;
    },

    mayPlay(media, playerAllowed) {
      const bound = media.getAttribute(PLAYER_VIDEO_ATTR);
      if (bound !== null) return playerAllowed && facebookTarget(doc.location)?.videoId === bound;
      return media.closest(`[${CARD_ATTR}][${STATE_ATTR}="allowed"]`) !== null;
    },

    nouns: { video: msg('video'), short: msg('reel'), shorts: msg('reels') },
  };
}

