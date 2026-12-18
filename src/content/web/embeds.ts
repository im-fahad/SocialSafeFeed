/**
 * Finds YouTube videos on a website (embedded players, lite-youtube elements, thumbnails),
 * asks the service worker about each, and marks allowed ones with data-ysf="allowed".
 * Everything else stays hidden by content-web.css.
 */
import type { DecisionSummary, VideoMetadata } from '../../shared/types';
import { LruMap } from '../../shared/utils/async';
import { cleanText } from '../../shared/utils/text';
import { isVideoId } from '../../shared/utils/youtube';
import { STATE_ATTR, VIDEO_ATTR } from '../css';
import { ExtensionGoneError } from '../messaging';
import { YOUTUBE_MEDIA_SELECTOR } from './css';

export type EmbedRef = { videoId: string } | { videoId: null; reason: 'playlist' | 'unknown' };

const EMBED_HOSTS = /(^|\.)(youtube\.com|youtube-nocookie\.com)$/;
const THUMB_HOSTS = /^(i\.ytimg\.com|img\.youtube\.com)$/;
/** Titles sites give every player: they say nothing about the video. */
const GENERIC_TITLE = /^(youtube( video)?( player)?|video|embedded (content|video)|play|watch)$/i;

/** The video an embedded player, lite-youtube element or thumbnail shows. */
export function embedRef(el: Element): EmbedRef {
  if (el.localName === 'lite-youtube') {
    if (el.getAttribute('playlistid')) return { videoId: null, reason: 'playlist' };
    const id = el.getAttribute('videoid');
    return isVideoId(id) ? { videoId: id } : { videoId: null, reason: 'unknown' };
  }
  const src = el.getAttribute('src');
  let url: URL;
  try {
    url = new URL(src ?? '', el.ownerDocument.baseURI);
  } catch {
    return { videoId: null, reason: 'unknown' };
  }
  const host = url.hostname.toLowerCase();
  if (el.localName === 'img') {
    const id = /^\/vi(?:_webp)?\/([^/]+)\//.exec(url.pathname)?.[1];
    return THUMB_HOSTS.test(host) && isVideoId(id) ? { videoId: id } : { videoId: null, reason: 'unknown' };
  }
  if (!EMBED_HOSTS.test(host)) return { videoId: null, reason: 'unknown' };
  const id = /^\/embed\/([^/?#]+)/.exec(url.pathname)?.[1];
  // A playlist plays one video after another; only the first could be checked.
  if (id === 'videoseries' || url.searchParams.has('list') || url.searchParams.has('playlist')) {
    return { videoId: null, reason: 'playlist' };
  }
  return isVideoId(id) ? { videoId: id } : { videoId: null, reason: 'unknown' };
}

/** What the page says about the video, used only if YouTube cannot be asked. */
export function embedFallback(el: Element, videoId: string): VideoMetadata | null {
  const title = [el.getAttribute('title'), el.getAttribute('playlabel'), el.getAttribute('alt'), el.getAttribute('aria-label')]
    .map((value) => cleanText(value, 300))
    .find((value) => value !== '' && !GENERIC_TITLE.test(value));
  if (!title) return null;
  return {
    videoId,
    title,
    channel: { name: '', handle: null, id: null },
    description: '',
    extraText: '',
    isShort: false,
    source: 'embed',
  };
}

export interface EmbedFilterDeps {
  classify(videoId: string, fallback: VideoMetadata | null): Promise<DecisionSummary>;
  onExtensionGone(): void;
  doc?: Document;
}

const RETRY_MS = [2_000, 8_000];

export class EmbedFilter {
  private enabled = false;
  private generation = 0;
  private readonly decisions = new LruMap<string, DecisionSummary>(500);
  private readonly inflight = new Map<string, Promise<DecisionSummary | null>>();
  private readonly doc: Document;

  constructor(private readonly deps: EmbedFilterDeps) {
    this.doc = deps.doc ?? document;
  }

  configure(enabled: boolean, rulesChanged: boolean): void {
    if (rulesChanged || enabled !== this.enabled) {
      this.generation++;
      this.decisions.clear();
      this.inflight.clear();
      for (const el of this.doc.querySelectorAll(`[${STATE_ATTR}]`)) {
        el.removeAttribute(STATE_ATTR);
        el.removeAttribute(VIDEO_ATTR);
      }
    }
    this.enabled = enabled;
  }

  /** Checks every YouTube video under `root` that is new or shows another video now. */
  scan(root: ParentNode = this.doc): void {
    if (!this.enabled) return;
    const found = [...root.querySelectorAll(YOUTUBE_MEDIA_SELECTOR)];
    if (root instanceof Element && root.matches(YOUTUBE_MEDIA_SELECTOR)) found.push(root);
    for (const el of found) this.check(el);
  }

  /**
   * Synchronous part, safe in a MutationObserver callback: withdraws a decision if the element
   * now shows another video, then starts the check.
   */
  check(el: Element): void {
    if (!this.enabled) return;
    const ref = embedRef(el);
    const shown = el.getAttribute(VIDEO_ATTR);
    if (ref.videoId === null) {
      el.removeAttribute(VIDEO_ATTR);
      el.setAttribute(STATE_ATTR, 'unknown');
      return;
    }
    if (shown === ref.videoId && el.hasAttribute(STATE_ATTR)) return;
    el.setAttribute(VIDEO_ATTR, ref.videoId);
    el.setAttribute(STATE_ATTR, 'pending');
    void this.decide(el, ref.videoId, 0);
  }

  private async decide(el: Element, videoId: string, attempt: number): Promise<void> {
    const generation = this.generation;
    const decision = this.decisions.get(videoId) ?? (await this.ask(el, videoId));
    if (generation !== this.generation || el.getAttribute(VIDEO_ATTR) !== videoId) return;
    if (!decision || decision.decision === 'ERROR') {
      el.setAttribute(STATE_ATTR, 'error');
      const delay = RETRY_MS[attempt];
      if (delay !== undefined) {
        setTimeout(() => {
          if (el.isConnected && el.getAttribute(VIDEO_ATTR) === videoId) void this.decide(el, videoId, attempt + 1);
        }, delay);
      }
      return;
    }
    el.setAttribute(STATE_ATTR, decision.decision === 'ALLOWED' ? 'allowed' : decision.decision === 'BLOCKED' ? 'blocked' : 'unknown');
  }

  private ask(el: Element, videoId: string): Promise<DecisionSummary | null> {
    let pending = this.inflight.get(videoId);
    if (!pending) {
      const generation = this.generation;
      pending = this.deps
        .classify(videoId, embedFallback(el, videoId))
        .then((decision) => {
          if (generation === this.generation && decision.decision !== 'ERROR') this.decisions.set(videoId, decision);
          return decision;
        })
        .catch((error: unknown) => {
          if (error instanceof ExtensionGoneError) this.deps.onExtensionGone();
          return null;
        })
        .finally(() => {
          if (this.inflight.get(videoId) === pending) this.inflight.delete(videoId);
        });
      this.inflight.set(videoId, pending);
    }
    return pending;
  }

  /** Counts for the popup. */
  stats(): { allowed: number; hidden: number; pending: number } {
    const out = { allowed: 0, hidden: 0, pending: 0 };
    for (const el of this.doc.querySelectorAll(`[${STATE_ATTR}]`)) {
      const state = el.getAttribute(STATE_ATTR);
      if (state === 'allowed') out.allowed++;
      else if (state === 'pending') out.pending++;
      else out.hidden++;
    }
    return out;
  }
}
