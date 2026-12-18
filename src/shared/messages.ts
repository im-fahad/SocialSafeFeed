/**
 * Typed runtime messages. Every message that crosses a context boundary is validated here:
 * content scripts run next to an untrusted page, so the service worker treats everything they
 * send as untrusted data and clamps it before use.
 */
import { normalizeChannelId, normalizeHandle } from '../rules/channel-identity';
import type { AiAvailability, AiVerdict } from '../classifier/classifier.interface';
import type { HistoryQuery } from '../storage/classification-storage';
import { LIMITS } from './constants';
import type {
  AiProviderId,
  DecisionSummary,
  FinalDecision,
  MetadataSource,
  PageStats,
  VideoMetadata,
  VideoRecord,
} from './types';
import { facebookThumbnailUrl, isFacebookHost } from './utils/facebook';
import { isItemId, platformOfId, type Platform } from './utils/platform';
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
  | { type: 'page-stats'; stats: PageStats };

/** Sent only by the extension's own pages (popup, dashboard). */
export type AdminRequest =
  | { type: 'get-history'; query: HistoryQuery }
  | { type: 'clear-history' }
  | { type: 'reset-stats' }
  | { type: 'clear-all-data' }
  | { type: 'ai-status' }
  | { type: 'ai-test' }
  | { type: 'set-api-key'; key: string }
  | { type: 'clear-api-key' };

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
  'set-api-key': null;
  'clear-api-key': null;
}

export type Envelope<T> = { ok: true; data: T } | { ok: false; error: string };

// ---------------------------------------------------------------- requests to a content script

export interface TabRequest {
  type: 'get-page-stats';
}

/** Messages to a tab arrive untyped; only this exact shape is answered. */
export function isTabRequest(raw: unknown): raw is TabRequest {
  return typeof raw === 'object' && raw !== null && (raw as Record<string, unknown>)['type'] === 'get-page-stats';
}

// ---------------------------------------------------------------- validation

const CONTENT_TYPES = new Set<ContentRequest['type']>(['classify-batch', 'classify-by-id', 'page-stats']);
const ADMIN_TYPES = new Set<AdminRequest['type']>([
  'get-history',
  'clear-history',
  'reset-stats',
  'clear-all-data',
  'ai-status',
  'ai-test',
  'set-api-key',
  'clear-api-key',
]);
const SOURCES: readonly MetadataSource[] = ['feed', 'watch', 'shorts-player', 'facebook-feed', 'facebook-player', 'embed'];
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
  // Only Facebook items carry a thumbnail address, and only one on Facebook's image CDN.
  const thumbnailUrl = platformOfId(videoId) === 'facebook' ? facebookThumbnailUrl(raw['thumbnailUrl']) : null;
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
    default:
      return null;
  }
}

function validateAdminRequest(r: Record<string, unknown>): AdminRequest | null {
  switch (r['type']) {
    case 'get-history':
      return { type: 'get-history', query: sanitizeHistoryQuery(r['query']) };
    case 'set-api-key': {
      const key = str(r['key']).trim();
      return key.length > 0 && key.length <= 300 ? { type: 'set-api-key', key } : null;
    }
    case 'clear-history':
    case 'reset-stats':
    case 'clear-all-data':
    case 'ai-status':
    case 'ai-test':
    case 'clear-api-key':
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
  return CONTENT_TYPES.has(req.type as ContentRequest['type']);
}

export function isAdminRequest(req: RuntimeRequest): req is AdminRequest {
  return ADMIN_TYPES.has(req.type as AdminRequest['type']);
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
export type ContentSite = 'youtube' | 'facebook' | 'web';

/**
 * Which of this extension's content scripts sent a message: one in the top frame of an https
 * tab. Our scripts only run on YouTube, on Facebook once the user turns it on, and on the
 * websites the user added, so any other https page is a user-chosen website ("web").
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
  return 'web';
}

/** A content script of this extension, in the top frame of a www.youtube.com tab. */
export function isYouTubeContentSender(sender: SenderInfo, extensionId: string): boolean {
  return contentSenderSite(sender, extensionId) === 'youtube';
}

const SITE_PLATFORM: Readonly<Record<ContentSite, Platform>> = {
  youtube: 'youtube',
  facebook: 'facebook',
  // Other websites can only show YouTube embeds and thumbnails.
  web: 'youtube',
};

/**
 * Narrows a content request to what its site may ask about: YouTube pages and other websites
 * only YouTube ids, Facebook only Facebook ids. Returns null if nothing is left.
 */
export function restrictToSite(request: ContentRequest, site: ContentSite): ContentRequest | null {
  const platform = SITE_PLATFORM[site];
  switch (request.type) {
    case 'classify-batch':
      return { ...request, items: request.items.filter((item) => platformOfId(item.videoId) === platform) };
    case 'classify-by-id':
      return platformOfId(request.videoId) === platform ? request : null;
    case 'page-stats':
      return request;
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
