/**
 * Content script for websites the user added (content-web.js). content-web.css already hides
 * every video on the page; this script shows embedded YouTube videos that are allowed and
 * stops any hidden video from playing.
 */
import { applyLanguage } from '../../i18n';
import { TIMEOUTS } from '../../shared/constants';
import { parseTabRequest } from '../../shared/messages';
import { rulesFingerprint } from '../../shared/settings';
import { matchesCustomSite } from '../../shared/sites';
import type { PageStats, Settings } from '../../shared/types';
import { loadSettings, onSettingsChanged } from '../../storage/settings-storage';
import { OFF_ATTR, STATE_ATTR } from '../css';
import { extensionAlive, notify, request } from '../messaging';
import { buildWebCss } from './css';
import { EmbedFilter } from './embeds';

function main(): void {
  const root = document.documentElement;
  let rulesVersion = '';
  let active = false;
  let orphaned = false;
  let settings: Settings | null = null;

  const goOrphan = (): void => {
    if (orphaned) return;
    orphaned = true;
    const style = document.createElement('style');
    style.textContent = buildWebCss();
    (document.querySelector('head') ?? root).append(style);
  };

  const filter = new EmbedFilter({
    onExtensionGone: goOrphan,
    classify: async (videoId, fallback) => {
      const response = await request(
        { type: 'classify-by-id', rulesVersion, videoId, isShort: false, source: 'embed', fallback },
        TIMEOUTS.oembedMs + TIMEOUTS.thumbnailMs + (settings?.ai.provider === 'none' ? 2_000 : TIMEOUTS.aiMs),
      );
      if (response.rulesVersion !== rulesVersion) void loadSettings().then(apply);
      return response.decision;
    },
  });

  const pageStats = (): PageStats => ({ ...filter.stats(), url: location.href });

  const apply = (next: Settings): void => {
    const version = rulesFingerprint(next);
    const enabled = next.enabled && matchesCustomSite(location.hostname, next.sites.custom);
    const changed = version !== rulesVersion || enabled !== active;
    settings = next;
    applyLanguage(next.uiLanguage);
    rulesVersion = version;
    active = enabled;
    if (enabled) root.removeAttribute(OFF_ATTR);
    else root.setAttribute(OFF_ATTR, '');
    filter.configure(enabled, changed);
    if (changed) filter.scan();
  };

  // New and changed players are checked as they appear; the stylesheet hides them meanwhile.
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === 'attributes') filter.check(record.target as Element);
      else for (const node of record.addedNodes) if (node.nodeType === Node.ELEMENT_NODE) filter.scan(node as Element);
    }
  });
  observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['src', 'videoid', 'playlistid'] });

  // Hidden videos must not be heard either.
  document.addEventListener(
    'play',
    (event) => {
      if (!active || !(event.target instanceof HTMLMediaElement) || event.target instanceof HTMLAudioElement) return;
      if (event.target.closest(`[${STATE_ATTR}="allowed"]`)) return;
      event.target.pause();
    },
    true,
  );

  setInterval(() => {
    if (!orphaned && !extensionAlive()) goOrphan();
    else if (active) notify({ type: 'page-stats', stats: pageStats() });
  }, 5_000);

  chrome.runtime.onMessage.addListener((message: unknown, sender, sendResponse) => {
    if (sender.id !== chrome.runtime.id || parseTabRequest(message)?.type !== 'get-page-stats') return false;
    sendResponse(pageStats());
    return false;
  });

  onSettingsChanged(apply);
  void loadSettings().then(apply);
}

try {
  main();
} catch (error) {
  console.error('[YouTube Safe Feed] Website content script failed to start', error);
}
