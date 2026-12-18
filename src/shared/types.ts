/**
 * Core domain types shared by the content script, service worker and UI.
 * Category ids live in rules/categories.ts so that adding a category is a one-file change.
 */
import type { ApprovableCategoryId, CategoryId } from '../rules/categories';

export type { ApprovableCategoryId, CategoryId };

/** Every item moves through these states. Only ALLOWED is ever displayed. */
export type FilterState = 'PENDING' | 'ALLOWED' | 'BLOCKED' | 'UNKNOWN' | 'ERROR';
export type FinalDecision = Exclude<FilterState, 'PENDING'>;

export const RISK_DIMENSIONS = ['adult', 'sexual', 'suggestive', 'dance', 'music'] as const;
export type RiskDimension = (typeof RISK_DIMENSIONS)[number];
export type RiskScores = Record<RiskDimension, number>;

export interface ChannelRef {
  name: string;
  /** Lower-case handle including the leading "@", when known. */
  handle: string | null;
  /** Stable "UC…" channel id, when known. */
  id: string | null;
}

/**
 * Where the metadata was read: YouTube feeds, watch page and Shorts player; Facebook, Instagram
 * and TikTok feeds and players; a YouTube video embedded on another website.
 */
export type MetadataSource =
  | 'feed'
  | 'watch'
  | 'shorts-player'
  | 'facebook-feed'
  | 'facebook-player'
  | 'instagram-feed'
  | 'instagram-player'
  | 'tiktok-feed'
  | 'tiktok-player'
  | 'embed';

/** What the content script extracts for one video. All strings are untrusted page data. */
export interface VideoMetadata {
  /** An 11-character YouTube id, or "fb:<digits>", "ig:<shortcode>", "tt:<digits>". */
  videoId: string;
  title: string;
  channel: ChannelRef;
  description: string;
  /** Accessibility labels etc. Used only when the title is missing. */
  extraText: string;
  /** Short-form video: a YouTube Short, or a Facebook or Instagram reel or TikTok video. */
  isShort: boolean;
  source: MetadataSource;
  /**
   * Facebook, Instagram and TikTok only: the thumbnail the page shows (an https address on
   * that platform's image servers). YouTube thumbnails are fetched by id instead.
   */
  thumbnailUrl?: string;
}

export type ReasonCode =
  | 'advertisement'
  | 'unsupported-item'
  | 'shorts-disabled'
  | 'channel-blocked'
  | 'blocked-term'
  | 'risk'
  | 'restricted-category'
  | 'category-disabled'
  | 'category-match'
  | 'allowed-keyword'
  | 'low-confidence'
  | 'no-category'
  | 'metadata-missing'
  | 'classifier-error'
  | 'ai-approved'
  | 'ai-risk'
  | 'ai-disagrees'
  /** A parent let this one video play for a few hours (never stored as a lasting verdict). */
  | 'shown-once';

export type SignalSource = 'keyword' | 'risk' | 'category' | 'channel' | 'thumbnail' | 'ai';

export interface ClassificationResult {
  videoId: string;
  /** Primary category (may be a restricted category such as "gaming" when blocked). */
  category: CategoryId | null;
  secondaryCategories: CategoryId[];
  /** 0..1 confidence in the primary category after competition penalties. */
  confidence: number;
  risk: RiskScores;
  decision: FinalDecision;
  reasonCode: ReasonCode;
  /** Human-readable explanation shown in the dashboard. */
  reason: string;
  signals: SignalSource[];
  /** A few matched terms, for transparency. Never contains page HTML. */
  matchedTerms: string[];
  rulesVersion: string;
  classifiedAt: number;
  /**
   * True when an optional stage (thumbnail or AI) failed and the decision may change on a
   * retry. Transient results are never reused from cache.
   */
  transient: boolean;
}

/** Compact result sent back to content scripts. */
export interface DecisionSummary {
  videoId: string;
  decision: FinalDecision;
  category: CategoryId | null;
  confidence: number;
  reasonCode: ReasonCode;
  reason: string;
}

// ---------------------------------------------------------------- settings

export type ShortsMode = 'block-all' | 'approved-only';
/** YouTube's own Restricted Mode, forced with a request header. */
export type RestrictedMode = 'off' | 'moderate' | 'strict';
export type Strictness = 'standard' | 'strict' | 'maximum';
/** Interface language: "auto" follows the browser (Bengali when it is set to Bengali). */
export type UiLanguage = 'auto' | 'en' | 'bn';
export type AiProviderId = 'none' | 'chrome-builtin' | 'anthropic';
/** unknown-only: AI may resolve items the local engine could not. verify-all: AI also re-checks allowed items. */
export type AiMode = 'unknown-only' | 'verify-all';
export type RetentionDays = 0 | 1 | 7 | 30;

export interface ApprovedChannel {
  key: string;
  name: string;
  handle: string | null;
  id: string | null;
  /** Approval contributes a category signal; it never bypasses safety checks. */
  category: ApprovableCategoryId;
  addedAt: number;
  /** The channel pack that added it (src/rules/channel-packs.ts), so the pack can be removed again. */
  pack?: string;
}

export interface BlockedChannel {
  key: string;
  name: string;
  handle: string | null;
  id: string | null;
  addedAt: number;
}

export interface KeywordRules {
  blocked: string[];
  blockedPhrases: string[];
  allowed: string[];
  category: Record<ApprovableCategoryId, string[]>;
}

export interface AiSettings {
  provider: AiProviderId;
  mode: AiMode;
  /** Explicit consent for sending video metadata to a cloud provider. */
  cloudConsent: boolean;
  consentedAt: number | null;
  model: string;
  /** Maximum cloud AI requests per day; protects the user's API budget. */
  dailyLimit: number;
}

export interface SiteSettings {
  /** Filter Facebook Reels and videos (needs the optional Facebook host permission). */
  facebook: boolean;
  /** Filter Instagram Reels and posts (needs the optional Instagram host permission). */
  instagram: boolean;
  /** Filter TikTok videos (needs the optional TikTok host permission). */
  tiktok: boolean;
  /** Other websites, as bare hostnames, where videos are hidden unless approved. */
  custom: string[];
}

export interface Bedtime {
  enabled: boolean;
  /** Minutes after local midnight (0–1439). A start after the end crosses midnight. */
  start: number;
  end: number;
}

/** Daily limits. Not part of the rules fingerprint: they never change a video's decision. */
export interface TimeLimits {
  /** YouTube (and Facebook video) time per day, in minutes; 0 means no limit. */
  dailyMinutes: number;
  bedtime: Bedtime;
  /** Shorts and reels per day; 0 means no limit. */
  shortsPerDay: number;
}

export interface Settings {
  schemaVersion: 1;
  enabled: boolean;
  categories: Record<ApprovableCategoryId, boolean>;
  shortsMode: ShortsMode;
  strictness: Strictness;
  blockMusic: boolean;
  blockDance: boolean;
  thumbnailAnalysis: boolean;
  /** Also run the on-device image model on thumbnails (only while thumbnailAnalysis is on). */
  imageModel: boolean;
  /** Not part of the rules fingerprint: YouTube applies it, it never changes a decision here. */
  restrictedMode: RestrictedMode;
  /** Interface only; never part of the rules fingerprint. */
  uiLanguage: UiLanguage;
  channels: { approved: ApprovedChannel[]; blocked: BlockedChannel[] };
  keywords: KeywordRules;
  ai: AiSettings;
  privacy: { historyRetentionDays: RetentionDays };
  /** Sites other than YouTube. Not part of the rules fingerprint: it never changes a decision. */
  sites: SiteSettings;
  /** Bumped to force every cached decision to be recomputed. */
  cacheEpoch: number;
  limits: TimeLimits;
  /** The setup wizard was finished or dismissed. Interface only. */
  setupDone: boolean;
}

// ---------------------------------------------------------------- stats & history

export interface DecisionCounts {
  allowed: number;
  blocked: number;
  unknown: number;
  error: number;
}

export interface Stats {
  total: number;
  counts: DecisionCounts;
  /** Primary category of every counted video ("none" when no category matched). */
  byCategory: Record<string, number>;
  /** Keyed by local date YYYY-MM-DD; only the last 30 days are kept. */
  daily: Record<string, DecisionCounts>;
  since: number;
}

export interface ThumbnailFeatures {
  /** Share of non-dark pixels that look like skin (0..1). */
  skinRatio: number;
  /** Largest connected skin region as a share of non-dark pixels (0..1). */
  largestRegionRatio: number;
  /** Share of pixels that carry picture content (excludes letterbox bars). */
  contentRatio: number;
  /** The on-device image model's output, when it ran on this thumbnail. */
  model?: ImageModelScores;
}

/** Probabilities (0..1, summing to about 1) from the on-device image model. */
export interface ImageModelScores {
  /** Which model produced the scores; scores from another model are recomputed. */
  version: string;
  drawing: number;
  hentai: number;
  neutral: number;
  porn: number;
  sexy: number;
}

/** Stored shape of an AI verdict (mirrors classifier AiVerdict without importing it). */
export interface AiVerdictRecord {
  category: CategoryId | 'other';
  confidence: number;
  risk: RiskScores;
  rationale: string;
}

export interface VideoRecord {
  videoId: string;
  /** Fingerprint of the metadata this result was computed from. */
  inputHash: string;
  title: string;
  channel: ChannelRef;
  isShort: boolean;
  result: ClassificationResult;
  thumbnail: ThumbnailFeatures | null;
  /** Last AI verdict for this metadata, tagged with the provider/model that produced it. */
  ai: { key: string; verdict: AiVerdictRecord } | null;
  firstSeenAt: number;
  lastSeenAt: number;
  /** Day/decision this video was last counted under in Stats (each video counts once per day). */
  countedDay: string;
  countedDecision: FinalDecision;
  countedCategory: string;
}

export interface PageStats {
  allowed: number;
  hidden: number;
  pending: number;
  url: string;
}
