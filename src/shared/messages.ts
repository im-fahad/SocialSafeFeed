/**
 * Typed runtime messages. Every message that crosses a context boundary is validated here:
 * content scripts run next to an untrusted page, so the service worker treats everything they
 * send as untrusted data and clamps it before use.
 */
import { normalizeChannelId, normalizeHandle } from '../rules/channel-identity';
import type { AiAvailability, AiVerdict } from '../classifier/classifier.interface';
import type { HistoryQuery } from '../storage/classification-storage';
import { LIMITS } from './constants';
import { LIMIT_OPTIONS, MAX_TICK_SECONDS, type ExtraMinutes } from './limits';
import { isProfileId, type ProfileList, type ProfileStart } from './profiles';
import type {
  AiProviderId,
  DecisionSummary,
  FinalDecision,
  MetadataSource,
  PageStats,
  VideoMetadata,
  VideoRecord,
} from './types';
import { isFacebookHost } from './utils/facebook';
import { isInstagramHost } from './utils/instagram';
import { isItemId, itemThumbnailUrl, platformOfId, type Platform } from './utils/platform';
import { isTikTokHost } from './utils/tiktok';
import { cleanText } from './utils/text';

// ---------------------------------------------------------------- requests to the service worker

/** Sent by content scripts (YouTube, Facebook, and websites the user chose to filter). */
export type ContentRequest =
  | { type: 'classify-batch'; rulesVersion: string; items: VideoMetadata[] }
  | {
      type: 'classify-by-id';
      rulesVersion: string;
      videoId: string;
      isShort: boolean;
      source: MetadataSource;
      /** Metadata read from the page, used only if YouTube's oEmbed lookup fails. */
      fallback: VideoMetadata | null;
    }
  | { type: 'page-stats'; stats: PageStats }
  /** The user pressed "Show once" on a blocked video: open the parent's confirmation page. */
  | { type: 'request-show-once'; videoId: string; isShort: boolean }
  /** The user pressed "Open settings" on the empty-page notice. The service worker picks the page. */
  | { type: 'open-settings' }
  /** Seconds this tab counted towards the daily limit since its last report. */
  | { type: 'usage-tick'; seconds: number }
  /** A Short or reel started playing in the player. */
  | { type: 'short-viewed'; videoId: string }
  /** The user pressed "Ask for more time" on the time-limit screen: open the parent's page. */
  | { type: 'request-more-time' };

/** Sent only by the extension's own pages (popup, dashboard). */
export type AdminRequest =
  | { type: 'get-history'; query: HistoryQuery }
  | { type: 'clear-history' }
  | { type: 'reset-stats' }
  | { type: 'clear-all-data' }
  | { type: 'ai-status' }
  | { type: 'ai-test' }
  | { type: 'image-model-status' }
  /** Loads the image model if needed and times one run. */
  | { type: 'image-model-test' }
  | { type: 'set-api-key'; key: string }
  | { type: 'clear-api-key' }
  | { type: 'get-record'; videoId: string }
  /** Checked in the service worker: the PIN (if one is set) and that the video qualifies. */
  | { type: 'grant-show-once'; videoId: string; isShort: boolean; pin: string; tabId: number | null }
  /** Extra time today, checked against the PIN (if one is set). */
  | { type: 'grant-more-time'; minutes: ExtraMinutes; pin: string; tabId: number | null }
  | { type: 'end-more-time' }
  | { type: 'profiles-list' }
  /** The name is cleaned and checked in the service worker. */
  | { type: 'profile-create'; name: string; start: ProfileStart }
  | { type: 'profile-rename'; id: string; name: string }
  | { type: 'profile-delete'; id: string }
  | { type: 'profile-switch'; id: string };

export type RuntimeRequest = ContentRequest | AdminRequest;

export interface AiStatus {
  provider: AiProviderId;
  onDevice: boolean;
  availability: AiAvailability | 'off';
  hasApiKey: boolean;
  hasHostPermission: boolean;
  usedToday: number;
  dailyLimit: number;
}

export type ImageModelBackend = 'webgl' | 'cpu';

export interface ImageModelStatus {
  /** The model loads on first use, so 'not-loaded' is normal until a video needs it. */
  state: 'not-loaded' | 'loading' | 'ready' | 'failed';
  backend: ImageModelBackend | null;
  /** Average time per picture over recent runs, in milliseconds. */
  averageMs: number | null;
  runs: number;
  error: string | null;
}

export interface AiTestResult {
  ok: boolean;
  message: string;
  verdict: AiVerdict | null;
}

export interface ResponseMap {
  'classify-batch': { rulesVersion: string; decisions: DecisionSummary[] };
  'classify-by-id': { rulesVersion: string; decision: DecisionSummary };
  'page-stats': null;
  'get-history': { records: VideoRecord[]; persisted: boolean };
  'clear-history': null;
  'reset-stats': null;
  'clear-all-data': null;
  'ai-status': AiStatus;
  'ai-test': AiTestResult;
  'image-model-status': ImageModelStatus;
  'image-model-test': ImageModelStatus;
  'set-api-key': null;
  'clear-api-key': null;
  'request-show-once': null;
  'open-settings': null;
  'get-record': VideoRecord | null;
  'grant-show-once': { ok: boolean; message: string };
  'usage-tick': null;
  'short-viewed': null;
  'request-more-time': null;
  'grant-more-time': { ok: boolean; message: string };
  'end-more-time': null;
  'profiles-list': ProfileList;
  'profile-create': ProfileList;
  'profile-rename': ProfileList;
  'profile-delete': ProfileList;
  'profile-switch': ProfileList;
}

export type Envelope<T> = { ok: true; data: T } | { ok: false; error: string };

// ---------------------------------------------------------------- requests to a content script

export type TabRequest = { type: 'get-page-stats' } | { type: 'show-once-granted'; videoId: string };

/** Messages to a tab arrive untyped; only these exact shapes are accepted. */
export function parseTabRequest(raw: unknown): TabRequest | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (r['type'] === 'get-page-stats') return { type: 'get-page-stats' };
  if (r['type'] === 'show-once-granted' && isItemId(r['videoId'])) return { type: 'show-once-granted', videoId: r['videoId'] };
  return null;
}

// ---------------------------------------------------------------- validation

// Records rather than lists, so the compiler reports a request type that is missing here.
const CONTENT_TYPE_TABLE: Readonly<Record<ContentRequest['type'], true>> = {
  'classify-batch': true,
  'classify-by-id': true,
  'page-stats': true,
  'request-show-once': true,
  'open-settings': true,
  'usage-tick': true,
  'short-viewed': true,
  'request-more-time': true,
};
const ADMIN_TYPE_TABLE: Readonly<Record<AdminRequest['type'], true>> = {
  'get-history': true,
  'clear-history': true,
  'reset-stats': true,
  'clear-all-data': true,
  'ai-status': true,
  'ai-test': true,
  'image-model-status': true,
  'image-model-test': true,
  'set-api-key': true,
  'clear-api-key': true,
  'get-record': true,
  'grant-show-once': true,
  'grant-more-time': true,
  'end-more-time': true,
  'profiles-list': true,
  'profile-create': true,
  'profile-rename': true,
  'profile-delete': true,
  'profile-switch': true,
};
const CONTENT_TYPES: ReadonlySet<string> = new Set(Object.keys(CONTENT_TYPE_TABLE));
const ADMIN_TYPES: ReadonlySet<string> = new Set(Object.keys(ADMIN_TYPE_TABLE));
const SOURCES: readonly MetadataSource[] = [
  'feed',
  'watch',
  'shorts-player',
  'facebook-feed',
  'facebook-player',
  'instagram-feed',
  'instagram-player',
  'tiktok-feed',
  'tiktok-player',
  'embed',
];
const DECISIONS: readonly FinalDecision[] = ['ALLOWED', 'BLOCKED', 'UNKNOWN', 'ERROR'];

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function str(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

function count(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.min(Math.floor(v), 1_000_000) : 0;
}

function rulesVersion(v: unknown): string {
  const s = str(v);
  return /^[A-Za-z0-9-]{1,64}$/.test(s) ? s : '';
}

export function sanitizeVideoMetadata(raw: unknown): VideoMetadata | null {
  if (!isRecord(raw) || !isItemId(raw['videoId'])) return null;
  const videoId = raw['videoId'];
  const channel = isRecord(raw['channel']) ? raw['channel'] : {};
  const source = SOURCES.includes(raw['source'] as MetadataSource) ? (raw['source'] as MetadataSource) : 'feed';
  // Only Facebook, Instagram and TikTok items carry a thumbnail address, and only one on that
  // platform's own image servers.
  const thumbnailUrl = itemThumbnailUrl(videoId, raw['thumbnailUrl']);
  return {
    videoId,
    title: cleanText(raw['title'], LIMITS.titleMax),
    channel: {
      name: cleanText(channel['name'], LIMITS.channelNameMax),
      handle: normalizeHandle(str(channel['handle']) || null),
      id: normalizeChannelId(str(channel['id']) || null),
    },
    description: cleanText(raw['description'], LIMITS.descriptionMax),
    extraText: cleanText(raw['extraText'], LIMITS.extraTextMax),
    isShort: raw['isShort'] === true,
    source,
    ...(thumbnailUrl ? { thumbnailUrl } : {}),
  };
}

function sanitizeHistoryQuery(raw: unknown): HistoryQuery {
  const r = isRecord(raw) ? raw : {};
  const q: HistoryQuery = {};
  const decision = r['decision'];
  if (decision === 'any' || DECISIONS.includes(decision as FinalDecision)) q.decision = decision as FinalDecision | 'any';
  const search = cleanText(r['search'], 100);
  if (search) q.search = search;
  if (typeof r['before'] === 'number' && Number.isFinite(r['before'])) q.before = r['before'];
  if (typeof r['limit'] === 'number' && Number.isFinite(r['limit'])) q.limit = Math.min(Math.max(Math.floor(r['limit']), 1), 500);
  return q;
}

function validateContentRequest(r: Record<string, unknown>): ContentRequest | null {
  switch (r['type']) {
    case 'classify-batch': {
      if (!Array.isArray(r['items'])) return null;
      const items = r['items']
        .slice(0, LIMITS.batchSize)
        .map(sanitizeVideoMetadata)
        .filter((m): m is VideoMetadata => m !== null);
      return { type: 'classify-batch', rulesVersion: rulesVersion(r['rulesVersion']), items };
    }
    case 'classify-by-id': {
      if (!isItemId(r['videoId'])) return null;
      const source = SOURCES.includes(r['source'] as MetadataSource) ? (r['source'] as MetadataSource) : 'watch';
      const fallback = r['fallback'] === null || r['fallback'] === undefined ? null : sanitizeVideoMetadata(r['fallback']);
      return {
        type: 'classify-by-id',
        rulesVersion: rulesVersion(r['rulesVersion']),
        videoId: r['videoId'],
        isShort: r['isShort'] === true,
        source,
        // Fallback metadata must describe the same video.
        fallback: fallback?.videoId === r['videoId'] ? fallback : null,
      };
    }
    case 'page-stats': {
      const s = isRecord(r['stats']) ? r['stats'] : {};
      return {
        type: 'page-stats',
        stats: { allowed: count(s['allowed']), hidden: count(s['hidden']), pending: count(s['pending']), url: cleanText(s['url'], 500) },
      };
    }
    case 'request-show-once':
      return isItemId(r['videoId']) ? { type: 'request-show-once', videoId: r['videoId'], isShort: r['isShort'] === true } : null;
    case 'open-settings':
      return { type: 'open-settings' };
    case 'usage-tick': {
      const seconds = r['seconds'];
      return typeof seconds === 'number' && Number.isFinite(seconds) && seconds > 0 && seconds <= MAX_TICK_SECONDS
        ? { type: 'usage-tick', seconds }
        : null;
    }
    case 'short-viewed':
      return isItemId(r['videoId']) ? { type: 'short-viewed', videoId: r['videoId'] } : null;
    case 'request-more-time':
      return { type: 'request-more-time' };
    default:
      return null;
  }
}

function tabIdOf(v: unknown): number | null {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : null;
}

const isExtraMinutes = (v: unknown): v is ExtraMinutes => LIMIT_OPTIONS.extraMinutes.some((m) => m === v);

function validateAdminRequest(r: Record<string, unknown>): AdminRequest | null {
  switch (r['type']) {
    case 'get-history':
      return { type: 'get-history', query: sanitizeHistoryQuery(r['query']) };
    case 'set-api-key': {
      const key = str(r['key']).trim();
      return key.length > 0 && key.length <= 300 ? { type: 'set-api-key', key } : null;
    }
    case 'get-record':
      return isItemId(r['videoId']) ? { type: 'get-record', videoId: r['videoId'] } : null;
    case 'grant-show-once': {
      if (!isItemId(r['videoId'])) return null;
      const pin = str(r['pin']);
      const tabId = tabIdOf(r['tabId']);
      return pin.length <= 16 ? { type: 'grant-show-once', videoId: r['videoId'], isShort: r['isShort'] === true, pin, tabId } : null;
    }
    case 'grant-more-time': {
      const pin = str(r['pin']);
      const minutes = r['minutes'];
      return isExtraMinutes(minutes) && pin.length <= 16 ? { type: 'grant-more-time', minutes, pin, tabId: tabIdOf(r['tabId']) } : null;
    }
    case 'profile-create': {
      const name = str(r['name']);
      const start = r['start'] === 'fresh' ? 'fresh' : 'copy';
      return name.length <= 200 ? { type: 'profile-create', name, start } : null;
    }
    case 'profile-rename': {
      const name = str(r['name']);
      return isProfileId(r['id']) && name.length <= 200 ? { type: 'profile-rename', id: r['id'], name } : null;
    }
    case 'profile-delete':
    case 'profile-switch':
      return isProfileId(r['id']) ? { type: r['type'], id: r['id'] } : null;
    case 'profiles-list':
    case 'clear-history':
    case 'reset-stats':
    case 'clear-all-data':
    case 'ai-status':
    case 'ai-test':
    case 'image-model-status':
    case 'image-model-test':
    case 'clear-api-key':
    case 'end-more-time':
      return { type: r['type'] };
    default:
      return null;
  }
}

/** Returns a well-formed request, or null if the message is not one of ours. */
export function validateRuntimeRequest(raw: unknown): RuntimeRequest | null {
  if (!isRecord(raw) || typeof raw['type'] !== 'string') return null;
  return validateContentRequest(raw) ?? validateAdminRequest(raw);
}

export function isContentRequest(req: RuntimeRequest): req is ContentRequest {
  return CONTENT_TYPES.has(req.type);
}

export function isAdminRequest(req: RuntimeRequest): req is AdminRequest {
  return ADMIN_TYPES.has(req.type);
}

// ---------------------------------------------------------------- sender checks

export interface SenderInfo {
  id?: string | undefined;
  url?: string | undefined;
  origin?: string | undefined;
  tab?: { id?: number | undefined } | undefined;
  frameId?: number | undefined;
}

/** The kind of page a content script runs on; it decides which videos it may ask about. */
export type ContentSite = 'youtube' | 'facebook' | 'instagram' | 'tiktok' | 'web';

/**
 * Which of this extension's content scripts sent a message: one in the top frame of an https
 * tab. Our scripts only run on YouTube, on Facebook, Instagram and TikTok once the user turns
 * them on, and on the websites the user added, so any other https page is a user-chosen
 * website ("web").
 */
export function contentSenderSite(sender: SenderInfo, extensionId: string): ContentSite | null {
  if (sender.id !== extensionId || !sender.tab || typeof sender.url !== 'string') return null;
  if (sender.frameId !== undefined && sender.frameId !== 0) return null;
  let url: URL;
  try {
    url = new URL(sender.url);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:') return null;
  if (url.hostname === 'www.youtube.com') return 'youtube';
  if (isFacebookHost(url.hostname)) return 'facebook';
  if (isInstagramHost(url.hostname)) return 'instagram';
  if (isTikTokHost(url.hostname)) return 'tiktok';
  return 'web';
}

/** A content script of this extension, in the top frame of a www.youtube.com tab. */
export function isYouTubeContentSender(sender: SenderInfo, extensionId: string): boolean {
  return contentSenderSite(sender, extensionId) === 'youtube';
}

const SITE_PLATFORM: Readonly<Record<ContentSite, Platform>> = {
  youtube: 'youtube',
  facebook: 'facebook',
  instagram: 'instagram',
  tiktok: 'tiktok',
  // Other websites can only show YouTube embeds and thumbnails.
  web: 'youtube',
};

/**
 * Narrows a content request to what its site may ask about: YouTube pages and other websites
 * only YouTube ids, Facebook only Facebook ids, and so on. Returns null if nothing is left.
 */
export function restrictToSite(request: ContentRequest, site: ContentSite): ContentRequest | null {
  const platform = SITE_PLATFORM[site];
  switch (request.type) {
    case 'classify-batch':
      return { ...request, items: request.items.filter((item) => platformOfId(item.videoId) === platform) };
    case 'classify-by-id':
    case 'request-show-once':
      return platformOfId(request.videoId) === platform ? request : null;
    case 'page-stats':
      return request;
    case 'open-settings':
      // Only the YouTube content script shows the empty-page notice.
      return site === 'youtube' ? request : null;
    case 'usage-tick':
    case 'request-more-time':
      // Time limits cover YouTube and the social sites, not other websites.
      return site === 'web' ? null : request;
    case 'short-viewed':
      return site !== 'web' && platformOfId(request.videoId) === platform ? request : null;
  }
}

/** One of this extension's own pages (popup or dashboard), never a content script. */
export function isExtensionPageSender(sender: SenderInfo, extensionId: string, extensionOrigin: string): boolean {
  if (sender.id !== extensionId || typeof sender.url !== 'string') return false;
  const origin = extensionOrigin.endsWith('/') ? extensionOrigin : `${extensionOrigin}/`;
  return sender.url.startsWith(origin);
}

/** Sends a request to the service worker and unwraps the envelope. */
export async function sendRequest<T extends RuntimeRequest>(request: T): Promise<ResponseMap[T['type']]> {
  const response = await chrome.runtime.sendMessage<T, Envelope<ResponseMap[T['type']]> | undefined>(request);
  if (!response) throw new Error('No response from the extension background');
  if (!response.ok) throw new Error(response.error);
  return response.data;
}
