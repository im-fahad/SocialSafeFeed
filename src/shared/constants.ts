import type { RiskScores, Strictness } from './types';

/** Bump when classification logic changes so cached decisions are recomputed. */
export const ENGINE_VERSION = 'e3';

export const STORAGE_KEYS = {
  settings: 'ysf.settings',
  stats: 'ysf.stats',
  aiUsage: 'ysf.aiUsage',
  /** Parent PIN hash (local). Never part of settings, exports or imports. */
  lock: 'ysf.lock',
  lockAttempts: 'ysf.lockAttempts',
  /** Session storage: the lock is open until this time. */
  unlockedUntil: 'ysf.unlockedUntil',
  /** Session storage: videos a parent chose to show once, with their expiry. */
  showOnce: 'ysf.showOnce',
  /** Time and Shorts counted today, extra time, and earlier days' totals (src/shared/limits.ts). */
  usage: 'ysf.usage',
  /** Profiles other than the active one (src/shared/profiles.ts). */
  profiles: 'ysf.profiles',
} as const;

// Kept from the extension's first name (YouTube Safe Feed): renaming it would lose the stored history.
export const DB_NAME = 'youtube-safe-feed';
export const DB_VERSION = 1;

export interface ThresholdProfile {
  /** Minimum effective confidence for ALLOWED. */
  minConfidence: number;
  /** Risk at or above these values blocks. */
  risk: RiskScores;
  /** How strongly competing (restricted / disabled) categories reduce confidence (0..1). */
  competitionPenalty: number;
  /** A restricted category this strong, and stronger than every enabled one, blocks outright. */
  restrictedBlock: number;
  /** Minimum AI confidence required to promote an UNKNOWN item. */
  aiMinConfidence: number;
}

export const THRESHOLDS: Readonly<Record<Strictness, ThresholdProfile>> = {
  standard: {
    minConfidence: 0.5,
    risk: { adult: 0.5, sexual: 0.5, suggestive: 0.6, dance: 0.65, music: 0.65 },
    competitionPenalty: 0.5,
    restrictedBlock: 0.65,
    aiMinConfidence: 0.7,
  },
  strict: {
    minConfidence: 0.6,
    risk: { adult: 0.4, sexual: 0.4, suggestive: 0.5, dance: 0.6, music: 0.6 },
    competitionPenalty: 0.6,
    restrictedBlock: 0.6,
    aiMinConfidence: 0.75,
  },
  maximum: {
    minConfidence: 0.75,
    risk: { adult: 0.3, sexual: 0.3, suggestive: 0.4, dance: 0.5, music: 0.5 },
    competitionPenalty: 0.75,
    restrictedBlock: 0.5,
    aiMinConfidence: 0.85,
  },
};

/** Field weights: how much a match in each part of the metadata counts. */
export const FIELD_WEIGHTS = {
  title: 1,
  channel: 0.85,
  description: 0.55,
  extra: 0.5,
} as const;

export const CHANNEL_SIGNAL = {
  /** Category signal from a user-approved channel. */
  approved: 0.92,
  /** Category signal from the built-in list of well-known channels. */
  seed: 0.8,
  /** Weight of a user's custom category keyword. */
  customKeyword: 0.85,
} as const;

export const TIMEOUTS = {
  /** Content script waits this long for a batch before treating it as ERROR. */
  batchMs: 15_000,
  thumbnailMs: 5_000,
  /** Thumbnail check that includes the image model: the first run also loads the model. */
  imageModelMs: 20_000,
  oembedMs: 6_000,
  aiMs: 15_000,
} as const;

/**
 * The on-device image model, packaged in models/ (see scripts/extract-image-model.mjs).
 * Change the version whenever the model files change, so cached scores are recomputed.
 */
export const IMAGE_MODEL = {
  version: 'nsfwjs-4.4.0-mobilenet-v2',
  path: 'models/nsfw-mobilenet-v2/model.json',
  inputSize: 224,
  /** Output order of the model's five probabilities. */
  classes: ['drawing', 'hentai', 'neutral', 'porn', 'sexy'],
} as const;
export const IMAGE_MODEL_VERSION = IMAGE_MODEL.version;

export const LIMITS = {
  titleMax: 300,
  descriptionMax: 1_000,
  channelNameMax: 120,
  extraTextMax: 300,
  keywordMax: 80,
  keywordsPerList: 500,
  channelsPerList: 2_000,
  batchSize: 24,
  memoryCacheSize: 3_000,
  contentCacheSize: 4_000,
  historyMaxRecords: 5_000,
  thumbnailConcurrency: 6,
  aiConcurrency: 2,
  statsDays: 30,
  /** Days of usage totals kept for the weekly report (this week and the one before). */
  usageDays: 14,
} as const;

export const CONTENT_TIMING = {
  scanDebounceMs: 40,
  scanMaxWaitMs: 200,
  flushDelayMs: 12,
  lowPriorityDelayMs: 120,
  integritySweepMs: 2_500,
  titleWaitMs: 400,
  maxInflightBatches: 3,
  retryDelaysMs: [2_000, 8_000],
  pageStatsDebounceMs: 1_000,
} as const;

export const ANTHROPIC_MODELS = [
  { id: 'claude-opus-5-5', label: 'Claude Opus 5.5 (most accurate)' },
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5 (balanced)' },
  { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5 (lowest cost)' },
] as const;
export const DEFAULT_ANTHROPIC_MODEL = 'claude-opus-5-5';

/**
 * Rough cost per 1,000 videos reviewed, in USD, from list prices (Dec 2026) and an estimated
 * ~700 input + ~300 output tokens per review. Shown to the user as an estimate only.
 */
export const ANTHROPIC_COST_PER_1000: Readonly<Record<string, string>> = {
  'claude-opus-5-5': '≈ $9',
  'claude-sonnet-5-5': '≈ $4.50',
  'claude-haiku-5-5': '≈ $0.25',
};

export const AI_DAILY_LIMIT = { min: 10, max: 5_000, default: 300 } as const;

export const YOUTUBE_ORIGIN = 'https://www.youtube.com';

/** Optional host permission requested only after the user consents to cloud AI. */
export const ANTHROPIC_ORIGIN = 'https://api.anthropic.com/*';
