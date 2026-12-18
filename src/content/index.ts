/**
 * Content script entry point (runs at document_start on www.youtube.com).
 *
 * The manifest stylesheet already hides every item and the player before YouTube renders,
 * so nothing here is on the critical path for safety: this script only grants visibility
 * once the service worker has allowed something.
 */
import { applyLanguage } from '../i18n';
import { CONTENT_TIMING, TIMEOUTS } from '../shared/constants';
import { parseTabRequest } from '../shared/messages';
import { defaultSettings, rulesFingerprint } from '../shared/settings';
import type { Settings } from '../shared/types';
import { loadSettings, onSettingsChanged } from '../storage/settings-storage';
import { OFF_ATTR, SHORTS_ATTR, buildContentCss } from './css';
import { EmptyFeedNotice } from './empty-notice';
import { FeedFilter } from './feed-filter';
import { extensionAlive, notify, request } from './messaging';
import { Overlay } from './overlay';
import { WatchGuard } from './watch-guard';
import { YouTubeObserver } from './youtube-observer';

const BATCH_TIMEOUT_WITH_AI_MS = 45_000;

function main(): void {
  const root = document.documentElement;
  let settings: Settings = defaultSettings();
  let rulesVersion = rulesFingerprint(settings);
  let orphaned = false;
  let statsTimer: ReturnType<typeof setTimeout> | null = null;

  const overlay = new Overlay();

  const goOrphan = (): void => {
    if (orphaned) return;
    orphaned = true;
    // Chrome removes the manifest stylesheet when the extension unloads; keep the page
    // fail-closed with an equivalent inline copy until the user reloads.
    const style = document.createElement('style');
    style.textContent = buildContentCss();
    (document.querySelector('head') ?? root).append(style);
    overlay.showOrphan();
    emptyNotice.configure(false);
  };

  let batchTimeoutMs: number = TIMEOUTS.batchMs;
  const filter: FeedFilter = new FeedFilter({
    classify: (items, version) => request({ type: 'classify-batch', rulesVersion: version, items }, batchTimeoutMs + 1_000),
    onRulesMismatch: () => void refreshSettings(),
    onExtensionGone: goOrphan,
    onStatsChanged: () => {
      if (statsTimer) return;
      statsTimer = setTimeout(() => {
        statsTimer = null;
        notify({ type: 'page-stats', stats: filter.pageStats() });
        emptyNotice.check();
      }, CONTENT_TIMING.pageStatsDebounceMs);
    },
  });

  const emptyNotice = new EmptyFeedNotice({
    getStats: () => filter.pageStats(true),
    openSettings: () => notify({ type: 'open-settings' }),
  });

  const guard = new WatchGuard({
    overlay,
    onExtensionGone: goOrphan,
    classifyById: async (target, fallback) => {
      const response = await request(
        { type: 'classify-by-id', rulesVersion, videoId: target.videoId, isShort: target.isShort, source: target.source, fallback },
        TIMEOUTS.oembedMs + TIMEOUTS.thumbnailMs + (settings.ai.provider === 'none' ? 2_000 : TIMEOUTS.aiMs),
      );
      if (response.rulesVersion !== rulesVersion) void refreshSettings();
      return response.decision;
    },
    requestShowOnce: (target) => notify({ type: 'request-show-once', videoId: target.videoId, isShort: target.isShort }),
  });

  const observer = new YouTubeObserver(filter, {
    onWatchVideoChanged: () => guard.watchVideoChanged(),
    onNavigate: (phase) => {
      if (phase === 'start') guard.navigationStarted();
      else guard.check();
      emptyNotice.check();
    },
    onTick: () => {
      if (!orphaned && !extensionAlive()) goOrphan();
      emptyNotice.check();
    },
  });

  const apply = (next: Settings): void => {
    const nextVersion = rulesFingerprint(next);
    const rulesChanged = nextVersion !== rulesVersion;
    const enabledChanged = next.enabled !== settings.enabled;
    settings = next;
    applyLanguage(next.uiLanguage);
    rulesVersion = nextVersion;
    if (next.enabled) root.removeAttribute(OFF_ATTR);
    else root.setAttribute(OFF_ATTR, '');
    root.setAttribute(SHORTS_ATTR, next.shortsMode === 'block-all' ? 'block' : 'approved');
    batchTimeoutMs = next.ai.provider === 'none' ? TIMEOUTS.batchMs : BATCH_TIMEOUT_WITH_AI_MS;
    filter.configure({ enabled: next.enabled, rulesVersion: nextVersion, batchTimeoutMs });
    guard.configure({ enabled: next.enabled, rulesChanged });
    emptyNotice.configure(next.enabled && !orphaned);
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

  // Shorts default ("approved only") until settings load; filtering is on by default.
  root.setAttribute(SHORTS_ATTR, 'approved');

  chrome.runtime.onMessage.addListener((message: unknown, sender, sendResponse) => {
    const tabRequest = sender.id === chrome.runtime.id ? parseTabRequest(message) : null;
    if (!tabRequest) return false;
    if (tabRequest.type === 'show-once-granted') guard.recheck(tabRequest.videoId);
    else sendResponse(filter.pageStats());
    return false;
  });

  onSettingsChanged(apply);

  void loadSettings()
    .then((loaded) => {
      rulesVersion = ''; // force the first configure even if stored settings equal the defaults
      apply(loaded);
    })
    .finally(() => {
      observer.start();
      guard.start();
    });
}

try {
  main();
} catch (error) {
  // Never leave the page in an unfiltered state because of a startup error: the manifest
  // stylesheet keeps everything hidden. Log for debugging.
  console.error('[YouTube Safe Feed] Content script failed to start', error);
}
