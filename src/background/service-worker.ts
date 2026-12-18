/**
 * Service worker entry point. Wires storage, classifiers and messaging together. All
 * listeners are registered synchronously at top level, as MV3 requires.
 */
import { ClassificationEngine } from '../classifier/classification-engine';
import { PixelThumbnailAnalyzer } from '../classifier/thumbnail-classifier';
import { TIMEOUTS } from '../shared/constants';
import {
  contentSenderSite,
  isContentRequest,
  isExtensionPageSender,
  restrictToSite,
  validateRuntimeRequest,
  type AdminRequest,
  type AiStatus,
  type AiTestResult,
  type ContentRequest,
  type Envelope,
  type ResponseMap,
  type RuntimeRequest,
} from '../shared/messages';
import { errorMessage, withTimeout } from '../shared/utils/async';
import { IdbClassificationStore } from '../storage/classification-storage';
import { clearApiKey, hasApiKey, setApiKey } from '../storage/secret-storage';
import { chromeLocalArea, ensureSettings, loadSettings, onSettingsChanged } from '../storage/settings-storage';
import { AiProviderFactory, hasAnthropicPermission } from './ai-factory';
import { readAiUsage } from './ai-guard';
import { ClassificationService } from './classification-service';
import { fetchVideoMetadata } from './oembed';
import { SiteScripts, chromePermissionCheck } from './site-scripts';
import { StatsAccumulator } from './stats-accumulator';
import { FetchThumbnailSource } from './thumbnail-loader';

const area = chromeLocalArea();
const stats = new StatsAccumulator(area);
const thumbnails = new PixelThumbnailAnalyzer(new FetchThumbnailSource());
const aiFactory = new AiProviderFactory(area);

const service = new ClassificationService({
  loadSettings: () => loadSettings(area),
  store: new IdbClassificationStore(),
  stats,
  createEngine: (settings) => new ClassificationEngine(settings, { thumbnail: thumbnails, ai: aiFactory.get(settings) }),
  fetchMetadata: (videoId, isShort, source) => fetchVideoMetadata(videoId, isShort, source),
});

const siteScripts = new SiteScripts(chrome.scripting, chromePermissionCheck());

/** Registers the Facebook and website scripts the current settings and permissions call for. */
function syncSiteScripts(force: boolean): void {
  void loadSettings(area)
    .then((settings) => siteScripts.sync(settings.sites, force))
    .catch(() => undefined);
}

// ---------------------------------------------------------------- lifecycle

chrome.runtime.onInstalled.addListener((details) => {
  void ensureSettings(area).then(() => {
    syncSiteScripts(true);
    if (details.reason === 'install') void chrome.runtime.openOptionsPage();
  });
});

chrome.runtime.onStartup.addListener(() => {
  void service.ready().then(() => service.maybePrune(true));
  syncSiteScripts(true);
});

onSettingsChanged((settings) => {
  service.applySettings(settings);
  void siteScripts.sync(settings.sites).catch(() => undefined);
});

for (const event of [chrome.permissions.onAdded, chrome.permissions.onRemoved]) {
  event.addListener(() => {
    aiFactory.invalidate();
    syncSiteScripts(true);
  });
}

// ---------------------------------------------------------------- badge

function setBadge(tabId: number, hidden: number): void {
  const text = hidden <= 0 ? '' : hidden > 999 ? '999+' : String(hidden);
  void chrome.action.setBadgeText({ tabId, text }).catch(() => undefined);
  void chrome.action.setBadgeBackgroundColor({ tabId, color: '#3b4252' }).catch(() => undefined);
}

// ---------------------------------------------------------------- handlers

type AnyResponse = ResponseMap[keyof ResponseMap];

async function handleContent(request: ContentRequest, tabId: number | undefined): Promise<AnyResponse> {
  switch (request.type) {
    case 'classify-batch':
      return service.classifyBatch(request.items, request.rulesVersion);
    case 'classify-by-id':
      return service.classifyById(
        { videoId: request.videoId, isShort: request.isShort, source: request.source, fallback: request.fallback },
        request.rulesVersion,
      );
    case 'page-stats':
      if (tabId !== undefined) setBadge(tabId, request.stats.hidden);
      return null;
  }
}

const AI_TEST_SAMPLE = {
  title: 'How volcanoes form | Earth science explained for kids',
  channelName: 'Example Science Channel',
  description: 'A short animated lesson about magma, tectonic plates and eruptions.',
  isShort: false,
};

async function aiStatus(): Promise<AiStatus> {
  const { settings } = await service.ready();
  const provider = aiFactory.get(settings);
  const [availability, keySaved, permitted, usedToday] = await Promise.all([
    provider ? provider.availability() : Promise.resolve('off' as const),
    hasApiKey().catch(() => false),
    hasAnthropicPermission(),
    provider ? provider.usedToday() : readAiUsage(area, Date.now()).then((u) => u.count),
  ]);
  return {
    provider: settings.ai.provider,
    onDevice: provider?.onDevice ?? false,
    availability,
    hasApiKey: keySaved,
    hasHostPermission: permitted,
    usedToday,
    dailyLimit: settings.ai.dailyLimit,
  };
}

async function aiTest(): Promise<AiTestResult> {
  const { settings } = await service.ready();
  const provider = aiFactory.get(settings);
  if (!provider) return { ok: false, message: 'No AI provider is selected.', verdict: null };
  provider.invalidateAvailability();
  try {
    const verdict = await withTimeout('AI test', TIMEOUTS.aiMs + 5_000, (signal) => provider.classify(AI_TEST_SAMPLE, signal));
    return {
      ok: true,
      message: `The model answered: category "${verdict.category}" with confidence ${verdict.confidence.toFixed(2)}.`,
      verdict,
    };
  } catch (error) {
    return { ok: false, message: errorMessage(error), verdict: null };
  }
}

async function handleAdmin(request: AdminRequest): Promise<AnyResponse> {
  switch (request.type) {
    case 'get-history':
      return service.history(request.query);
    case 'clear-history':
      await service.clearHistory();
      return null;
    case 'reset-stats':
      await stats.reset();
      return null;
    case 'clear-all-data':
      await Promise.all([service.clearHistory(), stats.reset(), clearApiKey()]);
      aiFactory.invalidate();
      return null;
    case 'ai-status':
      return aiStatus();
    case 'ai-test':
      return aiTest();
    case 'set-api-key':
      await setApiKey(request.key);
      aiFactory.invalidate();
      return null;
    case 'clear-api-key':
      await clearApiKey();
      aiFactory.invalidate();
      return null;
  }
}

/**
 * Content scripts may only ask about their own site's videos (see restrictToSite); extension
 * pages may send admin requests. Everything else is refused.
 */
function authorize(request: RuntimeRequest, sender: chrome.runtime.MessageSender): RuntimeRequest | null {
  const extensionId = chrome.runtime.id;
  if (!isContentRequest(request)) return isExtensionPageSender(sender, extensionId, chrome.runtime.getURL('')) ? request : null;
  const site = contentSenderSite(sender, extensionId);
  return site ? restrictToSite(request, site) : null;
}

chrome.runtime.onMessage.addListener((raw: unknown, sender, sendResponse: (response: Envelope<AnyResponse>) => void) => {
  const validated = validateRuntimeRequest(raw);
  if (!validated) return false;

  const request = authorize(validated, sender);
  if (!request) {
    sendResponse({ ok: false, error: 'This request is not allowed from here.' });
    return false;
  }

  const work = isContentRequest(request) ? handleContent(request, sender.tab?.id) : handleAdmin(request);
  work.then(
    (data) => sendResponse({ ok: true, data }),
    (error: unknown) => sendResponse({ ok: false, error: errorMessage(error) }),
  );
  return true; // keep the channel open for the async response
});
