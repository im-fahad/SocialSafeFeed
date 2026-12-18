/**
 * Settings defaults, validation and fingerprinting. Pure functions, no chrome.* access.
 *
 * Stored settings are treated as untrusted: they may be from an older version, edited by
 * another extension page, or corrupted. sanitizeSettings() always returns a complete, valid
 * object and falls back to strict defaults for anything it cannot read.
 */
import {
  APPROVABLE_CATEGORIES,
  APPROVABLE_CATEGORY_IDS,
  isApprovableCategory,
  type ApprovableCategoryId,
} from '../rules/categories';
import { channelKey, normalizeChannelId, normalizeHandle } from '../rules/channel-identity';
import { isChannelPackId } from '../rules/channel-packs';
import { BUILT_IN_RULES_HASH } from '../rules/fingerprint';
import { AI_DAILY_LIMIT, ANTHROPIC_MODELS, DEFAULT_ANTHROPIC_MODEL, ENGINE_VERSION, IMAGE_MODEL_VERSION, LIMITS } from './constants';
import { defaultLimits, sanitizeLimits } from './limits';
import { MAX_CUSTOM_SITES, normalizeSiteHost } from './sites';
import type {
  AiMode,
  AiProviderId,
  ApprovedChannel,
  BlockedChannel,
  KeywordRules,
  RestrictedMode,
  RetentionDays,
  Settings,
  ShortsMode,
  SiteSettings,
  Strictness,
  UiLanguage,
} from './types';
import { fnv1a, stableStringify } from './utils/hash';
import { cleanText, normalizeAndTokenize } from './utils/text';

function categoryRecord<T>(value: (id: ApprovableCategoryId) => T): Record<ApprovableCategoryId, T> {
  return Object.fromEntries(APPROVABLE_CATEGORY_IDS.map((id) => [id, value(id)])) as Record<ApprovableCategoryId, T>;
}

export function defaultSettings(): Settings {
  return {
    schemaVersion: 1,
    enabled: true,
    categories: categoryRecord((id) => APPROVABLE_CATEGORIES.some((c) => c.id === id && c.defaultEnabled)),
    shortsMode: 'approved-only',
    strictness: 'strict',
    blockMusic: true,
    blockDance: true,
    thumbnailAnalysis: true,
    imageModel: true,
    restrictedMode: 'strict',
    uiLanguage: 'auto',
    channels: { approved: [], blocked: [] },
    keywords: { blocked: [], blockedPhrases: [], allowed: [], category: categoryRecord(() => []) },
    ai: {
      provider: 'none',
      mode: 'unknown-only',
      cloudConsent: false,
      consentedAt: null,
      model: DEFAULT_ANTHROPIC_MODEL,
      dailyLimit: AI_DAILY_LIMIT.default,
    },
    privacy: { historyRetentionDays: 7 },
    sites: { facebook: false, instagram: false, tiktok: false, custom: [] },
    cacheEpoch: 0,
    limits: defaultLimits(),
    setupDone: false,
  };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function pickBool(v: unknown, fallback: boolean): boolean {
  return typeof v === 'boolean' ? v : fallback;
}

function pickEnum<T extends string>(v: unknown, allowed: readonly T[], fallback: T): T {
  return typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : fallback;
}

function pickInt(v: unknown, min: number, max: number, fallback: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  return Math.min(max, Math.max(min, Math.round(v)));
}

function pickTimestamp(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : Date.now();
}

/** Normalises a user keyword: trims, lower-cases, bounds length; rejects punctuation-only input. */
export function sanitizeKeyword(raw: unknown): string | null {
  const text = cleanText(raw, LIMITS.keywordMax).toLowerCase();
  if (!text || normalizeAndTokenize(text).length === 0) return null;
  return text;
}

export function sanitizeKeywordList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out = new Set<string>();
  for (const item of raw) {
    const k = sanitizeKeyword(item);
    if (k) out.add(k);
    if (out.size >= LIMITS.keywordsPerList) break;
  }
  return [...out];
}

function sanitizeChannelBase(raw: unknown): Omit<BlockedChannel, 'addedAt'> | null {
  if (!isRecord(raw)) return null;
  const handle = normalizeHandle(typeof raw['handle'] === 'string' ? raw['handle'] : null);
  const id = normalizeChannelId(typeof raw['id'] === 'string' ? raw['id'] : null);
  const name = cleanText(raw['name'], LIMITS.channelNameMax) || handle || id || '';
  if (!name && !handle && !id) return null;
  return { key: channelKey({ name, handle, id }), name, handle, id };
}

function sanitizeApproved(raw: unknown): ApprovedChannel[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: ApprovedChannel[] = [];
  for (const item of raw) {
    const base = sanitizeChannelBase(item);
    if (!base || seen.has(base.key) || !isRecord(item)) continue;
    const category = typeof item['category'] === 'string' && isApprovableCategory(item['category']) ? item['category'] : null;
    if (!category) continue;
    seen.add(base.key);
    const pack = isChannelPackId(item['pack']) ? { pack: item['pack'] } : {};
    out.push({ ...base, category, addedAt: pickTimestamp(item['addedAt']), ...pack });
    if (out.length >= LIMITS.channelsPerList) break;
  }
  return out;
}

function sanitizeBlocked(raw: unknown): BlockedChannel[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: BlockedChannel[] = [];
  for (const item of raw) {
    const base = sanitizeChannelBase(item);
    if (!base || seen.has(base.key) || !isRecord(item)) continue;
    seen.add(base.key);
    out.push({ ...base, addedAt: pickTimestamp(item['addedAt']) });
    if (out.length >= LIMITS.channelsPerList) break;
  }
  return out;
}

function sanitizeKeywords(raw: unknown): KeywordRules {
  const r = isRecord(raw) ? raw : {};
  const category = isRecord(r['category']) ? r['category'] : {};
  return {
    blocked: sanitizeKeywordList(r['blocked']),
    blockedPhrases: sanitizeKeywordList(r['blockedPhrases']),
    allowed: sanitizeKeywordList(r['allowed']),
    category: categoryRecord((id) => sanitizeKeywordList(category[id])),
  };
}

function sanitizeSites(raw: unknown): SiteSettings {
  const r = isRecord(raw) ? raw : {};
  const custom = new Set<string>();
  for (const item of Array.isArray(r['custom']) ? r['custom'] : []) {
    const host = normalizeSiteHost(item);
    if (host) custom.add(host);
    if (custom.size >= MAX_CUSTOM_SITES) break;
  }
  return {
    facebook: pickBool(r['facebook'], false),
    instagram: pickBool(r['instagram'], false),
    tiktok: pickBool(r['tiktok'], false),
    custom: [...custom],
  };
}

const SHORTS_MODES: readonly ShortsMode[] = ['block-all', 'approved-only'];
const RESTRICTED_MODES: readonly RestrictedMode[] = ['off', 'moderate', 'strict'];
const STRICTNESS: readonly Strictness[] = ['standard', 'strict', 'maximum'];
const UI_LANGUAGES: readonly UiLanguage[] = ['auto', 'en', 'bn'];
const AI_PROVIDERS: readonly AiProviderId[] = ['none', 'chrome-builtin', 'anthropic'];
const AI_MODES: readonly AiMode[] = ['unknown-only', 'verify-all'];
const RETENTION: readonly RetentionDays[] = [0, 1, 7, 30];
const MODEL_IDS: readonly string[] = ANTHROPIC_MODELS.map((m) => m.id);

export function sanitizeSettings(raw: unknown): Settings {
  const d = defaultSettings();
  if (!isRecord(raw)) return d;

  const categoriesRaw = isRecord(raw['categories']) ? raw['categories'] : null;
  // A category missing from stored settings (e.g. added in a newer version) starts disabled
  // for existing users; brand-new installs get the defaults.
  const categories = categoryRecord((id) =>
    categoriesRaw ? pickBool(categoriesRaw[id], false) : d.categories[id],
  );

  const channels = isRecord(raw['channels']) ? raw['channels'] : {};
  const ai = isRecord(raw['ai']) ? raw['ai'] : {};
  const privacy = isRecord(raw['privacy']) ? raw['privacy'] : {};

  const provider = pickEnum(ai['provider'], AI_PROVIDERS, d.ai.provider);
  const cloudConsent = pickBool(ai['cloudConsent'], false);
  const consentedAt = typeof ai['consentedAt'] === 'number' && Number.isFinite(ai['consentedAt']) ? ai['consentedAt'] : null;

  return {
    schemaVersion: 1,
    enabled: pickBool(raw['enabled'], d.enabled),
    categories,
    shortsMode: pickEnum(raw['shortsMode'], SHORTS_MODES, d.shortsMode),
    strictness: pickEnum(raw['strictness'], STRICTNESS, d.strictness),
    blockMusic: pickBool(raw['blockMusic'], d.blockMusic),
    blockDance: pickBool(raw['blockDance'], d.blockDance),
    thumbnailAnalysis: pickBool(raw['thumbnailAnalysis'], d.thumbnailAnalysis),
    imageModel: pickBool(raw['imageModel'], d.imageModel),
    restrictedMode: pickEnum(raw['restrictedMode'], RESTRICTED_MODES, d.restrictedMode),
    uiLanguage: pickEnum(raw['uiLanguage'], UI_LANGUAGES, d.uiLanguage),
    channels: { approved: sanitizeApproved(channels['approved']), blocked: sanitizeBlocked(channels['blocked']) },
    keywords: sanitizeKeywords(raw['keywords']),
    ai: {
      // A cloud provider without recorded consent is never active.
      provider: provider === 'anthropic' && !cloudConsent ? 'none' : provider,
      mode: pickEnum(ai['mode'], AI_MODES, d.ai.mode),
      cloudConsent,
      consentedAt: cloudConsent ? consentedAt : null,
      model: pickEnum(ai['model'], MODEL_IDS, d.ai.model),
      dailyLimit: pickInt(ai['dailyLimit'], AI_DAILY_LIMIT.min, AI_DAILY_LIMIT.max, d.ai.dailyLimit),
    },
    privacy: {
      historyRetentionDays: RETENTION.includes(privacy['historyRetentionDays'] as RetentionDays)
        ? (privacy['historyRetentionDays'] as RetentionDays)
        : d.privacy.historyRetentionDays,
    },
    sites: sanitizeSites(raw['sites']),
    cacheEpoch: typeof raw['cacheEpoch'] === 'number' && Number.isInteger(raw['cacheEpoch']) ? raw['cacheEpoch'] : 0,
    limits: sanitizeLimits(raw['limits']),
    setupDone: pickBool(raw['setupDone'], false),
  };
}

/** Settings as written to an export file: consent to cloud AI stays on this device. */
export function settingsForExport(settings: Settings): Settings {
  return {
    ...settings,
    ai: {
      ...settings.ai,
      provider: settings.ai.provider === 'anthropic' ? 'none' : settings.ai.provider,
      cloudConsent: false,
      consentedAt: null,
    },
  };
}

/**
 * Settings read from an exported file. Returns null for anything that is not a settings
 * export. Cloud consent is never imported: it must be given again on this device.
 */
export function settingsFromImport(raw: unknown): Settings | null {
  if (!isRecord(raw) || raw['schemaVersion'] !== 1) return null;
  const imported = sanitizeSettings(raw);
  return {
    ...imported,
    ai: {
      ...imported.ai,
      provider: imported.ai.provider === 'anthropic' ? 'none' : imported.ai.provider,
      cloudConsent: false,
      consentedAt: null,
    },
  };
}

/**
 * Fingerprint of everything that can change a classification decision. Content scripts and
 * the service worker compute it from the same settings, so both agree on when cached
 * decisions are stale. `enabled` and privacy options are excluded on purpose.
 */
export function rulesFingerprint(settings: Settings): string {
  const relevant = {
    engine: ENGINE_VERSION,
    rules: BUILT_IN_RULES_HASH,
    categories: settings.categories,
    shortsMode: settings.shortsMode,
    strictness: settings.strictness,
    blockMusic: settings.blockMusic,
    blockDance: settings.blockDance,
    thumbnailAnalysis: settings.thumbnailAnalysis,
    // The model's version too: a new model must not reuse decisions made by the old one.
    imageModel: settings.thumbnailAnalysis && settings.imageModel ? IMAGE_MODEL_VERSION : false,
    approved: settings.channels.approved.map((c) => [c.key, c.category]),
    blocked: settings.channels.blocked.map((c) => c.key),
    keywords: settings.keywords,
    ai: [settings.ai.provider, settings.ai.mode, settings.ai.model],
    epoch: settings.cacheEpoch,
  };
  return `${ENGINE_VERSION}-${fnv1a(stableStringify(relevant))}`;
}

export function enabledCategoryIds(settings: Settings): ApprovableCategoryId[] {
  return APPROVABLE_CATEGORY_IDS.filter((id) => settings.categories[id]);
}
