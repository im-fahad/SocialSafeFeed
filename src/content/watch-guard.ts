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
import { msg, reasonText, t } from '../i18n';
import { canShowOnce } from '../shared/show-once';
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
  /** Short-form player (YouTube Shorts, Facebook Reels): items that are not approved are skipped. */
  isShort: boolean;
  source: MetadataSource;
}

/** What the guard needs to know about one site's player. */
export interface PlayerAdapter {
  /** The video the URL points at, or null when the page has no player to guard. */
  target(location: Pick<Location, 'href' | 'pathname'>): GuardTarget | null;
  /**
   * Whether the visible player shows `target` right now. Adapters that must find the player
   * element first also attach the target to it here.
   */
  playerShows(target: GuardTarget): boolean;
  /** Page metadata for the target, used when the video cannot be looked up by id. */
  fallback(target: GuardTarget): VideoMetadata | null;
  mainVideo(target: GuardTarget): HTMLVideoElement | null;
  /** A way to move to the next short-form video, or null if there is none right now. */
  nextControl(target: GuardTarget): (() => void) | null;
  /**
   * Optional: whether a media element may play, on any page. Without it, only the guarded
   * player is controlled and feed previews are left alone.
   */
  mayPlay?(media: HTMLMediaElement, playerAllowed: boolean): boolean;
  /** Names used in messages, in English (they are translated where shown), e.g. { video: 'video', short: 'Short', shorts: 'Shorts' }. */
  readonly nouns: { video: string; short: string; shorts: string };
}

export function guardTarget(location: Pick<Location, 'href' | 'pathname'>): GuardTarget | null {
  const isShort = location.pathname.startsWith('/shorts/');
  if (!isShort && location.pathname !== '/watch') return null;
  const videoId = videoIdFromUrl(location.href);
  return videoId ? { videoId, isShort, source: isShort ? 'shorts-player' : 'watch' } : null;
}

/** The YouTube watch page and Shorts player. */
export function youtubePlayer(doc: Document = document): PlayerAdapter {
  return {
    target: guardTarget,
    playerShows(target) {
      if (target.isShort) return true;
      const shown = doc.querySelector('ytd-watch-flexy')?.getAttribute('video-id');
      return !shown || shown === target.videoId;
    },
    fallback: (target) => (target.isShort ? null : watchPageMetadata(target.videoId, doc)),
    mainVideo: (target) => doc.querySelector<HTMLVideoElement>(MAIN_VIDEO_SELECTORS[target.isShort ? 'shorts' : 'watch']),
    nextControl() {
      const button = doc.querySelector<HTMLButtonElement>(SHORTS_NEXT_BUTTON_SELECTOR);
      return button && !button.disabled ? () => button.click() : null;
    },
    nouns: { video: msg('video'), short: msg('Short'), shorts: msg('Shorts') },
  };
}

/** The daily cap on Shorts and reels (see limit-guard.ts). */
export interface ShortsCap {
  /** The day's cap when it stops this Short (reached, and this one not watched today), else null. */
  stops(target: GuardTarget): number | null;
  /** This Short or reel was allowed and shown. */
  viewed(target: GuardTarget): void;
  requestMoreTime(): void;
}

export interface WatchGuardDeps {
  classifyById(target: GuardTarget, fallback: VideoMetadata | null): Promise<DecisionSummary>;
  onExtensionGone(): void;
  overlay: Overlay;
  /** The site's player; YouTube when omitted. */
  player?: PlayerAdapter;
  /**
   * Asks a parent to let this video play once. Offered only for videos hidden because they are
   * not in an approved category, never for safety reasons.
   */
  requestShowOnce?: (target: GuardTarget) => void;
  /** Optional daily cap on Shorts and reels. */
  shortsCap?: ShortsCap;
  doc?: Document;
}

const capitalize = (word: string): string => word.charAt(0).toUpperCase() + word.slice(1);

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
  /** The current Short is stopped by the daily cap (not by its own decision). */
  private capped = false;
  private readonly pausedByGuard = new Set<HTMLMediaElement>();
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private lastHref = '';
  private readonly decisions = new LruMap<string, DecisionSummary>(200);
  private readonly doc: Document;
  private readonly player: PlayerAdapter;

  constructor(private readonly deps: WatchGuardDeps) {
    this.doc = deps.doc ?? document;
    this.player = deps.player ?? youtubePlayer(this.doc);
  }

  /** The kind of video, in the interface language. */
  private noun(target: GuardTarget): string {
    return t(target.isShort ? this.player.nouns.short : this.player.nouns.video);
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
   * The player element changed what it shows (ytd-watch-flexy's video-id, or a new source on
   * a reused video element). Sites can swap the video before they update the URL, so withdraw
   * permission synchronously if the player no longer shows the allowed video.
   */
  watchVideoChanged(): void {
    if (!this.enabled || !this.current) return;
    if (!this.playerShows(this.current)) this.setAllowedAttr(false);
    this.check();
  }

  private playerShows(target: GuardTarget): boolean {
    return this.player.playerShows(target);
  }

  /**
   * A parent granted "show once" for a video: forget the cached answer and ask again, so the
   * service worker's answer (with the grant applied) decides.
   */
  recheck(videoId: string): void {
    for (const isShort of [false, true]) this.decisions.delete(`${videoId}|${String(isShort)}`);
    if (this.current?.videoId !== videoId) return;
    this.state = 'idle';
    this.current = null;
    this.check();
  }

  /**
   * The Shorts cap or extra time changed: a Short stopped by the cap may play now. Its cached
   * decision is applied again, so this never asks the service worker.
   */
  limitsChanged(): void {
    if (!this.enabled || !this.capped || !this.current) return;
    this.capped = false;
    this.state = 'idle';
    this.current = null;
    this.check();
  }

  /** Navigation is starting: withdraw permission until the destination is checked. */
  navigationStarted(): void {
    if (!this.enabled) return;
    this.setAllowedAttr(false);
  }

  /** Re-evaluates the current URL. Safe to call often. */
  check(): void {
    if (!this.enabled) return;
    const target = this.player.target(this.doc.location);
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
    this.capped = false;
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
    this.deps.overlay.showPending(t('Checking this {noun}…', { noun: this.noun(target) }));
    void this.classify(target, this.generation);
  }

  private async classify(target: GuardTarget, generation: number): Promise<void> {
    let decision: DecisionSummary;
    try {
      decision = await this.deps.classifyById(target, this.player.fallback(target));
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
      const cap = target.isShort ? this.deps.shortsCap : undefined;
      const capNumber = cap?.stops(target) ?? null;
      if (cap && capNumber !== null) {
        this.showShortsCap(cap, capNumber);
        return;
      }
      this.state = 'allowed';
      this.skips = 0;
      const shows = this.playerShows(target);
      this.setAllowedAttr(shows);
      this.deps.overlay.hide();
      if (shows) this.resumePlayback(target);
      cap?.viewed(target);
      return;
    }
    this.state = 'blocked';
    this.setAllowedAttr(false);
    this.pauseAll();
    if (decision.decision === 'ERROR') {
      this.deps.overlay.showBlocked(
        t('This {noun} is hidden for now', { noun: this.noun(target) }),
        `${reasonText(decision)}. ${t('Trying again…')}`,
        this.leaveActions(),
      );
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
        ? t('{nouns} are turned off', { nouns: capitalize(t(this.player.nouns.shorts)) })
        : t('This {noun} is not on your approved list', { noun: this.noun(target) });
    const actions = this.leaveActions();
    const ask = this.deps.requestShowOnce;
    if (ask && canShowOnce(decision)) actions.push({ label: t('Show once (parent)'), run: () => ask(target) });
    this.deps.overlay.showBlocked(title, reasonText(decision), actions);
  }

  /** An approved Short, but today's cap is reached: it stays hidden until tomorrow or extra time. */
  private showShortsCap(cap: ShortsCap, capNumber: number): void {
    this.state = 'blocked';
    this.capped = true;
    this.setAllowedAttr(false);
    this.pauseAll();
    const nouns = t(this.player.nouns.shorts);
    this.deps.overlay.showBlocked(
      t('That’s all the {nouns} for today', { nouns }),
      t('The daily limit is {n} {nouns}. Other videos can still be watched.', {
        n: capNumber,
        nouns: capNumber === 1 ? t(this.player.nouns.short) : nouns,
      }),
      [...this.leaveActions(), { label: t('Ask a parent for more time'), run: () => cap.requestMoreTime() }],
    );
  }

  private leaveActions(): OverlayAction[] {
    return [
      { label: t('Go back'), primary: true, run: () => this.doc.defaultView?.history.back() },
      { label: t('Home'), run: () => this.doc.location.assign('/') },
    ];
  }

  /** Moves past a Short that is not approved, without ever showing it. */
  private skipShort(decision: DecisionSummary): void {
    if (this.skips >= SKIP_LIMIT) {
      const plural = t(this.player.nouns.shorts);
      this.deps.overlay.showBlocked(
        t('No approved {nouns} nearby', { nouns: plural }),
        t('The last {n} {nouns} were not on your approved list.', { n: SKIP_LIMIT, nouns: plural }),
        [
          {
            label: t('Keep looking'),
            primary: true,
            run: () => {
              this.skips = 0;
              this.skipShort(decision);
            },
          },
          { label: t('Home'), run: () => this.doc.location.assign('/') },
        ],
      );
      return;
    }
    this.skips++;
    this.pressNext(decision, SKIP_PRESSES);
  }

  private pressNext(decision: DecisionSummary, pressesLeft: number): void {
    const target = this.current;
    const press = target && pressesLeft > 0 ? this.player.nextControl(target) : null;
    if (!target || !press) {
      if (target) this.showNotApproved(target, decision);
      return;
    }
    this.deps.overlay.showPending(t('Skipping a {noun} that isn’t approved…', { noun: t(this.player.nouns.short) }));
    press();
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

  /**
   * A feed item was allowed after the guard paused its video (TikTok's feed starts the item in
   * view before it is checked): start it again, as the site's own autoplay would have. Only a
   * video the guard paused itself, and only if it may play now.
   */
  resumeInFeed(media: HTMLMediaElement): void {
    if (!this.enabled || !media.paused || !this.pausedByGuard.has(media)) return;
    if (this.player.mayPlay && !this.player.mayPlay(media, false)) return;
    this.pausedByGuard.delete(media);
    media.play().catch(() => undefined);
  }

  /** Restarts the main player if the guard paused it, as YouTube's own autoplay would have. */
  private resumePlayback(target: GuardTarget): void {
    const video = this.player.mainVideo(target);
    const resume = video !== null && video.paused && this.pausedByGuard.has(video);
    this.pausedByGuard.clear();
    if (resume) video.play().catch(() => undefined);
    this.enforcePlayback();
  }

  /**
   * Pauses media already playing where it may not (only with an adapter that has mayPlay).
   * TikTok hands a video that is playing on to the next item without a new "play" event, so
   * its item may no longer be allowed; the video is hidden, but its sound would go on.
   */
  enforcePlayback(): void {
    if (!this.enabled || !this.player.mayPlay) return;
    let allowed: boolean | null = null;
    for (const media of this.doc.querySelectorAll<HTMLMediaElement>('video, audio')) {
      if (media.paused) continue;
      allowed ??= this.playerAllowed();
      if (!this.player.mayPlay(media, allowed)) this.pause(media);
    }
  }

  private playerAllowed(): boolean {
    const target = this.player.target(this.doc.location);
    return target !== null && this.state === 'allowed' && this.current?.videoId === target.videoId;
  }

  private readonly onPlay = (event: Event): void => {
    if (!this.enabled || !(event.target instanceof HTMLMediaElement)) return;
    const media = event.target;
    const target = this.player.target(this.doc.location);
    const allowed = target !== null && this.state === 'allowed' && this.current?.videoId === target.videoId;
    if (this.player.mayPlay) {
      if (this.player.mayPlay(media, allowed)) return;
      this.pause(media);
      if (target) this.check();
      return;
    }
    if (!target) return; // feed pages: hover previews belong to items that are already allowed
    if (!allowed) {
      this.pause(media);
      this.check();
    }
  };
}
