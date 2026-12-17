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
import { cleanText } from './utils/text';
import { isVideoId } from './utils/youtube';

// ---------------------------------------------------------------- requests to the service worker

/** Sent by content scripts on youtube.com. */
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
const SOURCES: readonly MetadataSource[] = ['feed', 'watch', 'shorts-player'];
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
  if (!isRecord(raw) || !isVideoId(raw['videoId'])) return null;
  const channel = isRecord(raw['channel']) ? raw['channel'] : {};
  const source = SOURCES.includes(raw['source'] as MetadataSource) ? (raw['source'] as MetadataSource) : 'feed';
  return {
    videoId: raw['videoId'],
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
      if (!isVideoId(r['videoId'])) return null;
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

/** A content script of this extension, in the top frame of a www.youtube.com tab. */
export function isYouTubeContentSender(sender: SenderInfo, extensionId: string): boolean {
  if (sender.id !== extensionId || !sender.tab || typeof sender.url !== 'string') return false;
  if (sender.frameId !== undefined && sender.frameId !== 0) return false;
  try {
    const url = new URL(sender.url);
    return url.protocol === 'https:' && url.hostname === 'www.youtube.com';
  } catch {
    return false;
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
