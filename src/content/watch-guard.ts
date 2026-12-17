/**
 * Guards the watch page and the Shorts player. The stylesheet keeps the player, title,
 * description and comments hidden unless <html data-ysf-player="allowed">; this class sets
 * that attribute only after the service worker allows the exact video in the URL, removes it
 * the moment the video changes, and pauses playback that starts while the video is not
 * allowed (autoplay, keyboard shortcuts, in-app navigation).
 */
import type { DecisionSummary, MetadataSource, VideoMetadata } from '../shared/types';
import { LruMap } from '../shared/utils/async';
import { videoIdFromUrl } from '../shared/utils/youtube';
import { PLAYER_ATTR } from './css';
import { ExtensionGoneError } from './messaging';
import type { Overlay } from './overlay';
import { watchPageMetadata } from './video-extractor';

export interface GuardTarget {
  videoId: string;
  isShort: boolean;
  source: MetadataSource;
}

export function guardTarget(location: Pick<Location, 'href' | 'pathname'>): GuardTarget | null {
  const isShort = location.pathname.startsWith('/shorts/');
  if (!isShort && location.pathname !== '/watch') return null;
  const videoId = videoIdFromUrl(location.href);
  return videoId ? { videoId, isShort, source: isShort ? 'shorts-player' : 'watch' } : null;
}

export interface WatchGuardDeps {
  classifyById(target: GuardTarget, fallback: VideoMetadata | null): Promise<DecisionSummary>;
  onExtensionGone(): void;
  overlay: Overlay;
  doc?: Document;
}

type GuardState = 'idle' | 'pending' | 'allowed' | 'blocked';

const RETRY_DELAYS_MS = [1_500, 5_000, 15_000];
const URL_POLL_MS = 300;

export class WatchGuard {
  private enabled = false;
  private state: GuardState = 'idle';
  private current: GuardTarget | null = null;
  private generation = 0;
  private retries = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private lastHref = '';
  private readonly decisions = new LruMap<string, DecisionSummary>(200);
  private readonly doc: Document;

  constructor(private readonly deps: WatchGuardDeps) {
    this.doc = deps.doc ?? document;
  }

  start(): void {
    // Capture phase on the document sees every media element's play event first.
    this.doc.addEventListener('play', this.onPlay, true);
    this.lastHref = this.doc.location.href;
    this.pollTimer = setInterval(() => {
      if (this.doc.location.href !== this.lastHref) {
        this.lastHref = this.doc.location.href;
        this.check();
      }
    }, URL_POLL_MS);
    this.check();
  }

  stop(): void {
    this.doc.removeEventListener('play', this.onPlay, true);
    if (this.pollTimer) clearInterval(this.pollTimer);
    if (this.retryTimer) clearTimeout(this.retryTimer);
  }

  configure(options: { enabled: boolean; rulesChanged: boolean }): void {
    this.enabled = options.enabled;
    if (options.rulesChanged) {
      this.decisions.clear();
      this.state = 'idle';
      this.current = null;
    }
    if (!this.enabled) {
      this.setAllowedAttr(true);
      this.deps.overlay.hide();
      return;
    }
    this.check();
  }

  /**
   * ytd-watch-flexy's video-id changed. YouTube can swap the video before it updates the URL,
   * so withdraw permission synchronously if the player no longer shows the allowed video.
   */
  watchVideoChanged(): void {
    if (!this.enabled || !this.current || this.current.isShort) return;
    if (!this.playerShows(this.current)) this.setAllowedAttr(false);
    this.check();
  }

  private playerShows(target: GuardTarget): boolean {
    if (target.isShort) return true;
    const shown = this.doc.querySelector('ytd-watch-flexy')?.getAttribute('video-id');
    return !shown || shown === target.videoId;
  }

  /** Navigation is starting: withdraw permission until the destination is checked. */
  navigationStarted(): void {
    if (!this.enabled) return;
    this.setAllowedAttr(false);
  }

  /** Re-evaluates the current URL. Safe to call often. */
  check(): void {
    if (!this.enabled) return;
    const target = guardTarget(this.doc.location);
    if (!target) {
      this.state = 'idle';
      this.current = null;
      this.cancelRetry();
      this.deps.overlay.hide();
      return;
    }
    const same = this.current?.videoId === target.videoId && this.current.isShort === target.isShort;
    if (same && this.state !== 'idle') {
      // Same video (e.g. a timestamp link): restore the attribute if it was withdrawn, but
      // only while the player really shows that video.
      if (this.state === 'allowed') this.setAllowedAttr(this.playerShows(target));
      return;
    }
    this.current = target;
    this.generation++;
    this.retries = 0;
    this.cancelRetry();
    const cached = this.decisions.get(`${target.videoId}|${String(target.isShort)}`);
    if (cached) {
      this.apply(target, cached);
      return;
    }
    this.state = 'pending';
    this.setAllowedAttr(false);
    this.pauseAll();
    this.deps.overlay.showPending(target.isShort ? 'Checking this Short…' : 'Checking this video…');
    void this.classify(target, this.generation);
  }

  private async classify(target: GuardTarget, generation: number): Promise<void> {
    let decision: DecisionSummary;
    try {
      const fallback = target.isShort ? null : watchPageMetadata(target.videoId, this.doc);
      decision = await this.deps.classifyById(target, fallback);
    } catch (error) {
      if (generation !== this.generation) return;
      if (error instanceof ExtensionGoneError) {
        this.deps.onExtensionGone();
        return;
      }
      decision = {
        videoId: target.videoId,
        decision: 'ERROR',
        category: null,
        confidence: 0,
        reasonCode: 'classifier-error',
        reason: 'The video could not be checked',
      };
    }
    if (generation !== this.generation) return;
    if (decision.decision !== 'ERROR') this.decisions.set(`${target.videoId}|${String(target.isShort)}`, decision);
    this.apply(target, decision);
  }

  private apply(target: GuardTarget, decision: DecisionSummary): void {
    if (decision.decision === 'ALLOWED') {
      this.state = 'allowed';
      this.setAllowedAttr(this.playerShows(target));
      this.deps.overlay.hide();
      return;
    }
    this.state = 'blocked';
    this.setAllowedAttr(false);
    this.pauseAll();
    const what = target.isShort ? 'Short' : 'video';
    const actions = [
      { label: 'Go back', primary: true, run: () => this.doc.defaultView?.history.back() },
      { label: 'Home', run: () => this.doc.location.assign('/') },
    ];
    if (decision.decision === 'ERROR') {
      this.deps.overlay.showBlocked(`This ${what} is hidden for now`, `${decision.reason}. Trying again…`, actions);
      this.scheduleRetry(target);
      return;
    }
    const title =
      decision.reasonCode === 'shorts-disabled' ? 'Shorts are turned off' : `This ${what} is not on your approved list`;
    this.deps.overlay.showBlocked(title, decision.reason, actions);
  }

  private scheduleRetry(target: GuardTarget): void {
    const delay = RETRY_DELAYS_MS[this.retries];
    if (delay === undefined || this.retryTimer) return;
    this.retries++;
    const generation = this.generation;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (generation === this.generation) void this.classify(target, generation);
    }, delay);
  }

  private cancelRetry(): void {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
  }

  private setAllowedAttr(allowed: boolean): void {
    const root = this.doc.documentElement;
    if (allowed) root.setAttribute(PLAYER_ATTR, 'allowed');
    else root.removeAttribute(PLAYER_ATTR);
  }

  private pauseAll(): void {
    for (const video of this.doc.querySelectorAll('video')) {
      if (!video.paused) video.pause();
    }
  }

  private readonly onPlay = (event: Event): void => {
    if (!this.enabled || !(event.target instanceof HTMLMediaElement)) return;
    const target = guardTarget(this.doc.location);
    if (!target) return; // feed pages: hover previews belong to items that are already allowed
    const allowed = this.state === 'allowed' && this.current?.videoId === target.videoId;
    if (!allowed) {
      event.target.pause();
      this.check();
    }
  };
}
