/**
 * Guards the watch page and the Shorts player. The stylesheet keeps the player, title,
 * description and comments hidden unless <html data-ysf-player="allowed">; this class sets
 * that attribute only after the service worker allows the exact video in the URL, removes it
 * the moment the video changes, and pauses playback that starts while the video is not
 * allowed (autoplay, keyboard shortcuts, in-app navigation).
 *
 * In the Shorts player a Short that is not approved is skipped: the guard presses YouTube's own
 * "Next video" button. The player stays hidden throughout, so skipping never shows the Short.
 * The usual "not on your approved list" card appears only when the next Short cannot be
 * reached, or after SKIP_LIMIT Shorts in a row were not approved.
 *
 * Pausing during the check would otherwise stop autoplay for good, so the guard remembers the
 * videos it paused itself and resumes the main player once the video is allowed. A video the
 * user paused is never started.
 */
import type { DecisionSummary, MetadataSource, VideoMetadata } from '../shared/types';
import { LruMap } from '../shared/utils/async';
import { videoIdFromUrl } from '../shared/utils/youtube';
import { PLAYER_ATTR } from './css';
import { ExtensionGoneError } from './messaging';
import type { Overlay, OverlayAction } from './overlay';
import { MAIN_VIDEO_SELECTORS, SHORTS_NEXT_BUTTON_SELECTOR } from './selectors';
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
/** Shorts in a row that may be skipped before the guard stops and asks. */
export const SKIP_LIMIT = 20;
/** How long to wait for YouTube to move to the next Short before pressing again. */
export const SKIP_CONFIRM_MS = 2_500;
const SKIP_PRESSES = 2;

export class WatchGuard {
  private enabled = false;
  private state: GuardState = 'idle';
  private current: GuardTarget | null = null;
  private generation = 0;
  private retries = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private skipTimer: ReturnType<typeof setTimeout> | null = null;
  private skips = 0;
  private readonly pausedByGuard = new Set<HTMLMediaElement>();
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
    this.cancelTimers();
  }

  configure(options: { enabled: boolean; rulesChanged: boolean }): void {
    this.enabled = options.enabled;
    if (options.rulesChanged) {
      this.decisions.clear();
      this.state = 'idle';
      this.current = null;
      this.skips = 0;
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
      this.skips = 0;
      this.pausedByGuard.clear();
      this.cancelTimers();
      this.deps.overlay.hide();
      return;
    }
    if (!target.isShort) this.skips = 0;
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
    this.cancelTimers();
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
      this.skips = 0;
      const shows = this.playerShows(target);
      this.setAllowedAttr(shows);
      this.deps.overlay.hide();
      if (shows) this.resumePlayback(target);
      return;
    }
    this.state = 'blocked';
    this.setAllowedAttr(false);
    this.pauseAll();
    if (decision.decision === 'ERROR') {
      const what = target.isShort ? 'Short' : 'video';
      this.deps.overlay.showBlocked(`This ${what} is hidden for now`, `${decision.reason}. Trying again…`, this.leaveActions());
      this.scheduleRetry(target);
      return;
    }
    if (target.isShort && decision.reasonCode !== 'shorts-disabled') {
      this.skipShort(decision);
      return;
    }
    this.showNotApproved(target, decision);
  }

  private showNotApproved(target: GuardTarget, decision: DecisionSummary): void {
    const title =
      decision.reasonCode === 'shorts-disabled'
        ? 'Shorts are turned off'
        : `This ${target.isShort ? 'Short' : 'video'} is not on your approved list`;
    this.deps.overlay.showBlocked(title, decision.reason, this.leaveActions());
  }

  private leaveActions(): OverlayAction[] {
    return [
      { label: 'Go back', primary: true, run: () => this.doc.defaultView?.history.back() },
      { label: 'Home', run: () => this.doc.location.assign('/') },
    ];
  }

  /** Moves past a Short that is not approved, without ever showing it. */
  private skipShort(decision: DecisionSummary): void {
    if (this.skips >= SKIP_LIMIT) {
      this.deps.overlay.showBlocked(
        'No approved Shorts nearby',
        `The last ${String(SKIP_LIMIT)} Shorts were not on your approved list.`,
        [
          {
            label: 'Keep looking',
            primary: true,
            run: () => {
              this.skips = 0;
              this.skipShort(decision);
            },
          },
          { label: 'Home', run: () => this.doc.location.assign('/') },
        ],
      );
      return;
    }
    this.skips++;
    this.pressNext(decision, SKIP_PRESSES);
  }

  private pressNext(decision: DecisionSummary, pressesLeft: number): void {
    const target = this.current;
    const button = this.doc.querySelector<HTMLButtonElement>(SHORTS_NEXT_BUTTON_SELECTOR);
    if (!target || !button || button.disabled || pressesLeft <= 0) {
      if (target) this.showNotApproved(target, decision);
      return;
    }
    this.deps.overlay.showPending('Skipping a Short that isn’t approved…');
    button.click();
    // If YouTube does not move on (end of the feed, a swallowed click), press once more, then
    // fall back to the card. A new URL bumps the generation and makes this a no-op.
    const generation = this.generation;
    this.skipTimer = setTimeout(() => {
      this.skipTimer = null;
      if (generation === this.generation) this.pressNext(decision, pressesLeft - 1);
    }, SKIP_CONFIRM_MS);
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

  private cancelTimers(): void {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    if (this.skipTimer) clearTimeout(this.skipTimer);
    this.retryTimer = null;
    this.skipTimer = null;
  }

  private setAllowedAttr(allowed: boolean): void {
    const root = this.doc.documentElement;
    if (allowed) root.setAttribute(PLAYER_ATTR, 'allowed');
    else root.removeAttribute(PLAYER_ATTR);
  }

  private pauseAll(): void {
    for (const video of this.doc.querySelectorAll('video')) {
      if (!video.paused) this.pause(video);
    }
  }

  private pause(media: HTMLMediaElement): void {
    this.pausedByGuard.add(media);
    media.pause();
  }

  /** Restarts the main player if the guard paused it, as YouTube's own autoplay would have. */
  private resumePlayback(target: GuardTarget): void {
    const video = this.doc.querySelector<HTMLVideoElement>(MAIN_VIDEO_SELECTORS[target.isShort ? 'shorts' : 'watch']);
    const resume = video !== null && video.paused && this.pausedByGuard.has(video);
    this.pausedByGuard.clear();
    if (resume) video.play().catch(() => undefined);
  }

  private readonly onPlay = (event: Event): void => {
    if (!this.enabled || !(event.target instanceof HTMLMediaElement)) return;
    const target = guardTarget(this.doc.location);
    if (!target) return; // feed pages: hover previews belong to items that are already allowed
    const allowed = this.state === 'allowed' && this.current?.videoId === target.videoId;
    if (!allowed) {
      this.pause(event.target);
      this.check();
    }
  };
}
