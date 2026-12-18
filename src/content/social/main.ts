/**
 * The content script of a social site (content-facebook.js, content-instagram.js,
 * content-tiktok.js), registered by the service worker only after the user turns that site on
 * and grants access to it. Runs at document_start next to the site's stylesheet, which hides
 * every video and video thumbnail until it is allowed; this script only ever grants visibility.
 */
import { applyLanguage } from '../../i18n';
import { CONTENT_TIMING, TIMEOUTS } from '../../shared/constants';
import { parseTabRequest } from '../../shared/messages';
import { defaultSettings, rulesFingerprint } from '../../shared/settings';
import type { Settings, VideoMetadata } from '../../shared/types';
import { sleep } from '../../shared/utils/async';
import { loadSettings, onSettingsChanged } from '../../storage/settings-storage';
import { loadUsage, onUsageChanged } from '../../storage/usage-storage';
import { OFF_ATTR, STATE_ATTR } from '../css';
import { FeedFilter } from '../feed-filter';
import { LimitGuard, anyMediaPlaying } from '../limit-guard';
import { extensionAlive, notify, request } from '../messaging';
import { Overlay } from '../overlay';
import { WatchGuard, type GuardTarget } from '../watch-guard';
import { CURRENT_ATTR } from './css';
import { FeedSkipper } from './feed-skipper';
import { CARD_SELECTOR, type SocialItems } from './items';
import { SocialObserver } from './observer';
import { nextControlOf, socialPlayer, socialTarget, unbindVideo, visibleArea } from './player';

const BATCH_TIMEOUT_WITH_AI_MS = 45_000;
/** Reel captions load a moment after the URL changes; wait this long for some text. */
const METADATA_WAIT_MS = 2_000;
const METADATA_POLL_MS = 150;
/** How often the player is re-checked on reel and video pages (scrolling between reels). */
const PLAYER_TICK_MS = 250;

function hasText(meta: VideoMetadata | null): meta is VideoMetadata {
  return meta !== null && (meta.title !== '' || meta.extraText !== '' || meta.description !== '');
}

/**
 * The card most in view among those with a video (and one-per-screen feed items, which may not
 * have their video yet), or null when none is.
 */
export function currentCard(doc: Document, area: (el: Element) => number = visibleArea, scrollItemSelector?: string): Element | null {
  let best: Element | null = null;
  let bestArea = 0;
  for (const card of doc.querySelectorAll(CARD_SELECTOR)) {
    if (!card.querySelector('video') && !(scrollItemSelector && card.matches(scrollItemSelector))) continue;
    const a = area(card);
    if (a > bestArea) {
      best = card;
      bestArea = a;
    }
  }
  return best;
}

/**
 * Starts the filter for one social site. `buildCss` is the site's stylesheet, injected again by
 * hand if the extension goes away (the registered one is removed with it).
 */
export function runSocialSite(items: SocialItems, buildCss: () => string): void {
  const { spec } = items;
  const root = document.documentElement;
  let settings: Settings = defaultSettings();
  let rulesVersion = rulesFingerprint(settings);
  let active = false;
  let orphaned = false;
  let statsTimer: ReturnType<typeof setTimeout> | null = null;

  const overlay = new Overlay();
  const player = socialPlayer(items, document);

  const onVideoPage = (): boolean => player.target(document.location) !== null;
  const limits: LimitGuard = new LimitGuard({
    scope: 'video',
    siteName: spec.siteName,
    // Only video counts on these sites: muted feed autoplay does not, a reel or video page does.
    inUse: () => anyMediaPlaying(document, !onVideoPage()),
    onVideoPage,
    sendTick: (seconds) => notify({ type: 'usage-tick', seconds }),
    sendShortViewed: (videoId) => notify({ type: 'short-viewed', videoId }),
    requestMoreTime: () => notify({ type: 'request-more-time' }),
    onChange: () => guard.limitsChanged(),
  });

  const goOrphan = (): void => {
    if (orphaned) return;
    orphaned = true;
    limits.configure({ active: false, limits: settings.limits });
    const style = document.createElement('style');
    style.textContent = buildCss();
    (document.querySelector('head') ?? root).append(style);
    overlay.showOrphan();
  };

  let batchTimeoutMs: number = TIMEOUTS.batchMs;
  const filter: FeedFilter = new FeedFilter({
    items: items.adapter(),
    classify: (batch, version) => request({ type: 'classify-batch', rulesVersion: version, items: batch }, batchTimeoutMs + 1_000),
    onRulesMismatch: () => void refreshSettings(),
    onExtensionGone: goOrphan,
    onStatsChanged: () => {
      if (statsTimer) return;
      statsTimer = setTimeout(() => {
        statsTimer = null;
        notify({ type: 'page-stats', stats: filter.pageStats() });
      }, CONTENT_TIMING.pageStatsDebounceMs);
    },
  });

  /** These ids cannot be looked up, so the page text is all there is: give it time to load. */
  const pageMetadata = async (target: GuardTarget, initial: VideoMetadata | null): Promise<VideoMetadata | null> => {
    let meta = initial;
    for (let waited = 0; !hasText(meta) && waited < METADATA_WAIT_MS; waited += METADATA_POLL_MS) {
      await sleep(METADATA_POLL_MS);
      if (player.target(document.location)?.videoId !== target.videoId) return meta;
      meta = player.fallback(target);
    }
    return meta;
  };

  const guard = new WatchGuard({
    overlay,
    player,
    onExtensionGone: goOrphan,
    classifyById: async (target, fallback) => {
      const meta = await pageMetadata(target, fallback);
      const response = await request(
        { type: 'classify-by-id', rulesVersion, videoId: target.videoId, isShort: target.isShort, source: target.source, fallback: meta },
        TIMEOUTS.thumbnailMs + (settings.ai.provider === 'none' ? 2_000 : TIMEOUTS.aiMs),
      );
      if (response.rulesVersion !== rulesVersion) void refreshSettings();
      return response.decision;
    },
    requestShowOnce: (target) => notify({ type: 'request-show-once', videoId: target.videoId, isShort: target.isShort }),
    shortsCap: limits.shortsCap,
  });

  const observer = new SocialObserver(items, filter, {
    onVideoChanged: () => guard.watchVideoChanged(),
    onTick: () => {
      if (!orphaned && !extensionAlive()) goOrphan();
    },
  });

  // A reused <video> that loads a new source may show another video: withdraw its binding.
  for (const type of ['loadstart', 'emptied'] as const) {
    document.addEventListener(
      type,
      (event) => {
        if (event.target instanceof HTMLVideoElement && unbindVideo(event.target)) guard.watchVideoChanged();
      },
      true,
    );
  }

  const skipper = spec.scrollItemSelector
    ? new FeedSkipper({
        overlay,
        nextControl: () => nextControlOf(document, spec.nextSelector),
        nouns: spec.nouns.shorts,
        home: () => document.location.assign('/'),
      })
    : null;

  // Chrome outside the items (TikTok's caption and buttons) follows the item most in view, and
  // that item's video starts again once it is allowed if the guard held it paused. In a
  // one-per-screen feed, an item in view that is not allowed is skipped.
  const trackCurrent = (): void => {
    if (!spec.currentChromeSelector && !skipper) return;
    const card = active ? currentCard(document, visibleArea, spec.scrollItemSelector) : null;
    const state = card?.getAttribute(STATE_ATTR) ?? null;
    if (spec.currentChromeSelector) {
      if (state) root.setAttribute(CURRENT_ATTR, state);
      else root.removeAttribute(CURRENT_ATTR);
    }
    if (card && state === 'allowed') for (const video of card.querySelectorAll('video')) guard.resumeInFeed(video);
    if (!skipper) return;
    // Reel and video pages are the guard's: it skips there itself.
    if (!active || orphaned || socialTarget(items, document.location)) skipper.leave();
    else skipper.update(spec.scrollItemSelector && card?.matches(spec.scrollItemSelector) ? card : null, document.location.href);
  };

  // URL changes (these sites have no navigation events for content scripts) and reel scrolling.
  setInterval(() => {
    if (!active) return;
    observer.navigated();
    if (player.target(document.location)) guard.watchVideoChanged();
    trackCurrent();
    guard.enforcePlayback();
  }, PLAYER_TICK_MS);
  window.addEventListener('popstate', () => {
    observer.navigated();
    guard.check();
  });

  const apply = (next: Settings): void => {
    const nextVersion = rulesFingerprint(next);
    const rulesChanged = nextVersion !== rulesVersion;
    const enabled = next.enabled && next.sites[spec.site];
    const enabledChanged = enabled !== active;
    settings = next;
    applyLanguage(next.uiLanguage);
    rulesVersion = nextVersion;
    active = enabled;
    if (enabled) root.removeAttribute(OFF_ATTR);
    else root.setAttribute(OFF_ATTR, '');
    batchTimeoutMs = next.ai.provider === 'none' ? TIMEOUTS.batchMs : BATCH_TIMEOUT_WITH_AI_MS;
    filter.configure({ enabled, rulesVersion: nextVersion, batchTimeoutMs });
    guard.configure({ enabled, rulesChanged });
    limits.configure({ active: enabled && !orphaned, limits: next.limits });
    trackCurrent();
    if (rulesChanged || enabledChanged) observer.requestFullScan();
  };

  let refreshing: Promise<void> | null = null;
  const refreshSettings = (): Promise<void> => {
    refreshing ??= loadSettings()
      .then(apply)
      .finally(() => {
        refreshing = null;
      });
    return refreshing;
  };

  chrome.runtime.onMessage.addListener((message: unknown, sender, sendResponse) => {
    const tabRequest = sender.id === chrome.runtime.id ? parseTabRequest(message) : null;
    if (!tabRequest) return false;
    if (tabRequest.type === 'show-once-granted') guard.recheck(tabRequest.videoId);
    else sendResponse(filter.pageStats());
    return false;
  });

  onSettingsChanged(apply);
  onUsageChanged((usage) => limits.setUsage(usage));

  void Promise.all([loadSettings(), loadUsage()])
    .then(([loaded, usage]) => {
      limits.setUsage(usage);
      rulesVersion = ''; // force the first configure even if stored settings equal the defaults
      apply(loaded);
    })
    .finally(() => {
      observer.start();
      guard.start();
      limits.start();
    });
}

/** Entry point of a site's script: the stylesheet keeps every video hidden even if this fails. */
export function startSocialSite(items: SocialItems, buildCss: () => string): void {
  try {
    runSocialSite(items, buildCss);
  } catch (error) {
    console.error(`[YouTube Safe Feed] ${items.spec.siteName} content script failed to start`, error);
  }
}
