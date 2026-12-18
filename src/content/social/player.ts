/**
 * The reel viewer and video pages of a social site (Facebook /reel/ID, Instagram /reels/CODE/,
 * TikTok /@user/video/ID, …).
 *
 * These sites play everything through blob: URLs, so a <video> element does not say which
 * video it shows. The adapter "binds" one element at a time to the video in the URL
 * (data-ysf-player-video="fb:ID"), and the stylesheet shows only a bound element, only while
 * <html data-ysf-player="allowed">. Every other video on the page stays hidden unless it sits
 * in an allowed card.
 *
 * Binding rules, so an element is never shown under another video's approval:
 * - Only the most visible large video is bound, and binding it unbinds every other element.
 * - If elements around it name a video (links, player ids), that must be the URL's video.
 * - Otherwise an element is bound at most once per visit of a URL: a second, new element
 *   appearing while the URL still names the old video (in-app navigation that renders before
 *   the URL changes) waits for the new URL.
 * - An element that loads a new source loses its binding (see unbindVideo).
 */
import { STATE_ATTR } from '../css';
import type { GuardTarget, PlayerAdapter } from '../watch-guard';
import { CARD_ATTR, PLAYER_PAGE_ATTR, PLAYER_VIDEO_ATTR } from './css';
import type { SocialItems } from './items';

/** A video smaller than this (in visible CSS pixels) is a preview, not the player. */
const MIN_PLAYER_AREA = 200 * 150;

/** The video a page address shows, as a guard target. */
export function socialTarget(items: SocialItems, location: Pick<Location, 'href'>): GuardTarget | null {
  const ref = items.spec.targetOf(location.href);
  return ref ? { videoId: ref.id, isShort: ref.isReel, source: items.spec.sources.player } : null;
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

/** A bound player video loaded a new source: it may show another video now. */
export function unbindVideo(video: Element): boolean {
  if (!video.hasAttribute(PLAYER_VIDEO_ATTR)) return false;
  video.removeAttribute(PLAYER_VIDEO_ATTR);
  return true;
}

/** Presses the site's "next" button, or null when there is none or it is disabled. */
export function nextControlOf(doc: Document, selector: string): (() => void) | null {
  const button = doc.querySelector<HTMLElement>(selector);
  const disabled = button?.getAttribute('aria-disabled') === 'true' || (button instanceof HTMLButtonElement && button.disabled);
  if (button && !disabled) return () => button.click();
  return null;
}

export interface SocialPlayerOptions {
  visibleArea?: (el: Element) => number;
}

export function socialPlayer(items: SocialItems, doc: Document = document, options: SocialPlayerOptions = {}): PlayerAdapter {
  const { spec } = items;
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
      const target = socialTarget(items, location);
      // Side effect on purpose: the stylesheet hides the page around the player until its video
      // is allowed, and this is called on every URL change.
      const root = doc.documentElement;
      if (target) root.setAttribute(PLAYER_PAGE_ATTR, target.isShort ? 'reel' : 'video');
      else root.removeAttribute(PLAYER_PAGE_ATTR);
      if (target && (visit?.videoId !== target.videoId || visit.href !== location.href)) {
        visit = { videoId: target.videoId, href: location.href, bound: false };
      }
      return target;
    },

    playerShows(target) {
      const video = mostVisibleVideo();
      if (!video) return true; // nothing on screen; a video that appears later starts unbound (hidden)
      const bound = video.getAttribute(PLAYER_VIDEO_ATTR);
      const linked = items.linkedItemId(video);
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
      return items.metadataNear(video, target.videoId, target.isShort);
    },

    mainVideo: (target) => boundTo(target.videoId),

    nextControl: () => nextControlOf(doc, spec.nextSelector),

    mayPlay(media, playerAllowed) {
      const bound = media.getAttribute(PLAYER_VIDEO_ATTR);
      if (bound !== null) return playerAllowed && socialTarget(items, doc.location)?.videoId === bound;
      return media.closest(`[${CARD_ATTR}][${STATE_ATTR}="allowed"]`) !== null;
    },

    nouns: spec.nouns,
  };
}
