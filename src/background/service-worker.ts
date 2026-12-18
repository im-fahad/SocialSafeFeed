/**
 * Service worker entry point. Wires storage, classifiers and messaging together. All
 * listeners are registered synchronously at top level, as MV3 requires.
 */
import { applyLanguage, t } from '../i18n';
import { formatTime } from '../ui/format';
import { ClassificationEngine } from '../classifier/classification-engine';
import { PixelThumbnailAnalyzer } from '../classifier/thumbnail-classifier';
import { IMAGE_MODEL, STORAGE_KEYS, TIMEOUTS } from '../shared/constants';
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
import { canShowOnce, sanitizeGrants, withGrant } from '../shared/show-once';
import { errorMessage, withTimeout } from '../shared/utils/async';
import { IdbClassificationStore } from '../storage/classification-storage';
import type { Settings } from '../shared/types';
import { LockStore } from '../storage/lock-storage';
import { clearApiKey, hasApiKey, setApiKey } from '../storage/secret-storage';
import { chromeLocalArea, ensureSettings, loadSettings, onSettingsChanged } from '../storage/settings-storage';
import { AiProviderFactory, hasAnthropicPermission } from './ai-factory';
import { readAiUsage } from './ai-guard';
import { effectiveRestrictedMode, syncRestrictedMode } from './restricted-mode';
import { ClassificationService } from './classification-service';
import { fetchVideoMetadata } from './oembed';
import { SiteScripts, chromePermissionCheck } from './site-scripts';
import { StatsAccumulator } from './stats-accumulator';
import { TfImageModel } from './image-model-runtime';
import { FetchThumbnailSource } from './thumbnail-loader';
import { ProfileManager } from './profile-manager';
import { UsageTracker } from './usage-tracker';

const area = chromeLocalArea();
const stats = new StatsAccumulator(area);
// Loaded on first use (only while the image model setting is on), from the extension's own files.
const imageModel = new TfImageModel(chrome.runtime.getURL(IMAGE_MODEL.path));
const thumbnails = new PixelThumbnailAnalyzer(new FetchThumbnailSource(), imageModel);
const aiFactory = new AiProviderFactory(area);
const lock = new LockStore();
const usage = new UsageTracker(area);
const profiles = new ProfileManager(area, usage);

async function readGrants(): Promise<Record<string, number>> {
  const raw = await chrome.storage.session.get(STORAGE_KEYS.showOnce);
  return sanitizeGrants(raw[STORAGE_KEYS.showOnce], Date.now());
}

const service = new ClassificationService({
  loadSettings: () => loadSettings(area),
  store: new IdbClassificationStore(),
  stats,
  createEngine: (settings) => new ClassificationEngine(settings, { thumbnail: thumbnails, ai: aiFactory.get(settings) }),
  fetchMetadata: (videoId, isShort, source) => fetchVideoMetadata(videoId, isShort, source),
  isShownOnce: async (videoId) => videoId in (await readGrants()),
});

const siteScripts = new SiteScripts(chrome.scripting, chromePermissionCheck());

/** Registers the Facebook and website scripts the current settings and permissions call for. */
function syncSiteScripts(force: boolean): void {
  void loadSettings(area)
    .then((settings) => siteScripts.sync(settings.sites, force))
    .catch(() => undefined);
}

/** Adds or removes the YouTube-Restrict header rule to match the settings. */
function applyRestrictedMode(settings: Settings): void {
  void syncRestrictedMode(chrome.declarativeNetRequest, effectiveRestrictedMode(settings)).catch((error: unknown) => {
    console.warn('[YouTube Safe Feed] Could not update the Restricted Mode rule:', errorMessage(error));
  });
}

// ---------------------------------------------------------------- lifecycle

chrome.runtime.onInstalled.addListener((details) => {
  void ensureSettings(area).then((settings) => {
    applyRestrictedMode(settings);
    syncSiteScripts(true);
    if (details.reason === 'install') void chrome.tabs.create({ url: chrome.runtime.getURL('dashboard.html#setup') });
  });
});

chrome.runtime.onStartup.addListener(() => {
  void service.ready().then(() => service.maybePrune(true));
  void loadSettings(area).then(applyRestrictedMode);
  syncSiteScripts(true);
});

onSettingsChanged((settings) => {
  service.applySettings(settings);
  applyRestrictedMode(settings);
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
    case 'request-show-once': {
      const query = new URLSearchParams({ v: request.videoId, short: request.isShort ? '1' : '0' });
      if (tabId !== undefined) query.set('tab', String(tabId));
      await chrome.tabs.create({ url: chrome.runtime.getURL(`dashboard.html#show-once?${query.toString()}`), ...(tabId !== undefined ? { openerTabId: tabId } : {}) });
      return null;
    }
    case 'open-settings': {
      // The route is chosen here, never by the page: the setup wizard until it is done, then categories.
      const settings = await loadSettings(area);
      const route = settings.setupDone ? 'categories' : 'setup';
      await chrome.tabs.create({ url: chrome.runtime.getURL(`dashboard.html#${route}`), ...(tabId !== undefined ? { openerTabId: tabId } : {}) });
      return null;
    }
    case 'usage-tick':
      await usage.tick(request.seconds);
      return null;
    case 'short-viewed':
      await usage.shortViewed(request.videoId);
      return null;
    case 'request-more-time': {
      const query = tabId !== undefined ? `?tab=${String(tabId)}` : '';
      await chrome.tabs.create({ url: chrome.runtime.getURL(`dashboard.html#more-time${query}`), ...(tabId !== undefined ? { openerTabId: tabId } : {}) });
      return null;
    }
  }
}

/** Checks the PIN, then gives extra time today; the tab that asked sees it through storage. */
async function grantMoreTime(request: Extract<AdminRequest, { type: 'grant-more-time' }>): Promise<ResponseMap['grant-more-time']> {
  applyLanguage(await loadSettings(area).then((s) => s.uiLanguage, () => 'auto' as const));
  const verified = await lock.verify(request.pin);
  if (!verified.ok) {
    const seconds = Math.ceil(verified.waitMs / 1000);
    return {
      ok: false,
      message:
        verified.reason === 'wait' || seconds > 0
          ? t('Too many wrong PINs. Try again in {wait}.', { wait: t('{n} seconds', { n: seconds }) })
          : t('That PIN is not right.'),
    };
  }
  const next = await usage.grant(request.minutes);
  if (request.tabId !== null) await chrome.tabs.update(request.tabId, { active: true }).catch(() => undefined);
  return { ok: true, message: t('Extra time until {time}.', { time: formatTime(next.overrideUntil) }) };
}

/** Checks the PIN and the video, records the grant, and tells the video's tab to look again. */
async function grantShowOnce(request: Extract<AdminRequest, { type: 'grant-show-once' }>): Promise<ResponseMap['grant-show-once']> {
  // The answer is shown to the parent as is, so write it in their interface language.
  applyLanguage(await loadSettings(area).then((s) => s.uiLanguage, () => 'auto' as const));
  const verified = await lock.verify(request.pin);
  if (!verified.ok) {
    const seconds = Math.ceil(verified.waitMs / 1000);
    return {
      ok: false,
      message:
        verified.reason === 'wait' || seconds > 0
          ? t('Too many wrong PINs. Try again in {wait}.', { wait: t('{n} seconds', { n: seconds }) })
          : t('That PIN is not right.'),
    };
  }
  const decision = await service.currentDecision(request.videoId, request.isShort);
  if (!decision) return { ok: false, message: t('This video was not found. Open it again, then press “Show once” again.') };
  if (decision.decision !== 'ALLOWED') {
    if (!canShowOnce(decision)) {
      return { ok: false, message: t('This video was hidden for a safety reason, so it cannot be shown once. Change the rules instead.') };
    }
    const now = Date.now();
    await chrome.storage.session.set({ [STORAGE_KEYS.showOnce]: withGrant(await readGrants(), request.videoId, now) });
  }
  if (request.tabId !== null) {
    const tabId = request.tabId;
    await chrome.tabs.sendMessage(tabId, { type: 'show-once-granted', videoId: request.videoId }).catch(() => undefined);
    await chrome.tabs.update(tabId, { active: true }).catch(() => undefined);
  }
  return { ok: true, message: t('The video can play now. It stays allowed for the next {n} hours.', { n: 3 }) };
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

/** Admin requests that change or delete data need the parent PIN (when one is set). */
const LOCKED_ADMIN = new Set<AdminRequest['type']>([
  'clear-history',
  'reset-stats',
  'clear-all-data',
  'set-api-key',
  'clear-api-key',
  'end-more-time',
  'profile-create',
  'profile-rename',
  'profile-delete',
  'profile-switch',
]);

/** Profile errors are shown to the parent as they are: write them in the interface language. */
async function inLanguage<T>(work: () => Promise<T>): Promise<T> {
  applyLanguage(await loadSettings(area).then((s) => s.uiLanguage, () => 'auto' as const));
  return work();
}

async function handleAdmin(request: AdminRequest): Promise<AnyResponse> {
  if (LOCKED_ADMIN.has(request.type)) await lock.assertCanEdit();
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
      await Promise.all([service.clearHistory(), stats.reset(), clearApiKey(), usage.clear(), profiles.clearUsage()]);
      aiFactory.invalidate();
      return null;
    case 'ai-status':
      return aiStatus();
    case 'ai-test':
      return aiTest();
    case 'image-model-status':
      return imageModel.status();
    case 'image-model-test':
      return imageModel.test();
    case 'set-api-key':
      await setApiKey(request.key);
      aiFactory.invalidate();
      return null;
    case 'clear-api-key':
      await clearApiKey();
      aiFactory.invalidate();
      return null;
    case 'get-record':
      return service.record(request.videoId);
    case 'grant-show-once':
      return grantShowOnce(request);
    case 'grant-more-time':
      return grantMoreTime(request);
    case 'end-more-time':
      await usage.endExtraTime();
      return null;
    case 'profiles-list':
      return profiles.list();
    case 'profile-create':
      return inLanguage(() => profiles.create(request.name, request.start));
    case 'profile-rename':
      return inLanguage(() => profiles.rename(request.id, request.name));
    case 'profile-delete':
      return inLanguage(() => profiles.remove(request.id));
    case 'profile-switch':
      return inLanguage(() => profiles.switchTo(request.id));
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
