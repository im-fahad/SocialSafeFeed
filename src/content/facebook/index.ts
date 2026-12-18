/**
 * Facebook content script (content-facebook.js), registered by the service worker only after
 * the user turns Facebook on and grants access to it. Runs at document_start next to
 * content-facebook.css, which hides every video and video thumbnail until it is allowed; this
 * script only ever grants visibility.
 */
import { applyLanguage } from '../../i18n';
import { CONTENT_TIMING, TIMEOUTS } from '../../shared/constants';
import { parseTabRequest } from '../../shared/messages';
import { defaultSettings, rulesFingerprint } from '../../shared/settings';
import type { Settings, VideoMetadata } from '../../shared/types';
import { sleep } from '../../shared/utils/async';
import { loadSettings, onSettingsChanged } from '../../storage/settings-storage';
import { loadUsage, onUsageChanged } from '../../storage/usage-storage';
import { OFF_ATTR } from '../css';
import { FeedFilter } from '../feed-filter';
import { LimitGuard, anyMediaPlaying } from '../limit-guard';
import { extensionAlive, notify, request } from '../messaging';
import { Overlay } from '../overlay';
import { WatchGuard, type GuardTarget } from '../watch-guard';
import { buildFacebookCss } from './css';
import { facebookItems } from './items';
import { FacebookObserver } from './observer';
import { facebookPlayer, unbindVideo } from './player';

const BATCH_TIMEOUT_WITH_AI_MS = 45_000;
/** Reel captions load a moment after the URL changes; wait this long for some text. */
const METADATA_WAIT_MS = 2_000;
const METADATA_POLL_MS = 150;
/** How often the player is re-checked on reel and video pages (scrolling between reels). */
const PLAYER_TICK_MS = 250;

function hasText(meta: VideoMetadata | null): meta is VideoMetadata {
  return meta !== null && (meta.title !== '' || meta.extraText !== '' || meta.description !== '');
}

function main(): void {
  const root = document.documentElement;
  let settings: Settings = defaultSettings();
  let rulesVersion = rulesFingerprint(settings);
  let active = false;
  let orphaned = false;
  let statsTimer: ReturnType<typeof setTimeout> | null = null;

  const overlay = new Overlay();
  const player = facebookPlayer(document);

  const onVideoPage = (): boolean => player.target(document.location) !== null;
  const limits: LimitGuard = new LimitGuard({
    scope: 'video',
    siteName: 'Facebook',
    // Only video counts on Facebook: muted feed autoplay does not, a reel or video page does.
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
    style.textContent = buildFacebookCss();
    (document.querySelector('head') ?? root).append(style);
    overlay.showOrphan();
  };

  let batchTimeoutMs: number = TIMEOUTS.batchMs;
  const filter: FeedFilter = new FeedFilter({
    items: facebookItems(),
    classify: (items, version) => request({ type: 'classify-batch', rulesVersion: version, items }, batchTimeoutMs + 1_000),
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

  /** Facebook ids cannot be looked up, so the page text is all there is: give it time to load. */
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

  const observer = new FacebookObserver(filter, {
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

  // URL changes (Facebook has no navigation events for content scripts) and reel scrolling.
  setInterval(() => {
    if (!active) return;
    observer.navigated();
    if (player.target(document.location)) guard.watchVideoChanged();
  }, PLAYER_TICK_MS);
  window.addEventListener('popstate', () => {
    observer.navigated();
    guard.check();
  });

  const apply = (next: Settings): void => {
    const nextVersion = rulesFingerprint(next);
    const rulesChanged = nextVersion !== rulesVersion;
    const enabled = next.enabled && next.sites.facebook;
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

try {
  main();
} catch (error) {
  // The stylesheet keeps every video hidden even if this script fails to start.
  console.error('[YouTube Safe Feed] Facebook content script failed to start', error);
}
