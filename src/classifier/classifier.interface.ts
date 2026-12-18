/**
 * Classifier contracts.
 *
 * The engine runs cheap, synchronous text classifiers first (keyword, risk, category), then
 * the optional asynchronous ones (thumbnail, AI) only when they can still change the outcome.
 * Each classifier returns signals; only policy.ts turns signals into a decision.
 */
import type { ThresholdProfile } from '../shared/constants';
import type {
  AiProviderId,
  ApprovedChannel,
  CategoryId,
  ImageModelScores,
  RiskDimension,
  RiskScores,
  Settings,
  ThumbnailFeatures,
  VideoMetadata,
} from '../shared/types';
import { FIELD_WEIGHTS } from '../shared/constants';
import { normalizeAndTokenize, normalizeName, riskVariants } from '../shared/utils/text';
import { normalizeHandle } from '../rules/channel-identity';

export type FieldName = keyof typeof FIELD_WEIGHTS;

export interface PreparedField {
  name: FieldName;
  weight: number;
  tokens: string[];
  /** Plain tokens plus de-obfuscated variants, for safety matching. */
  riskTokens: string[][];
}

export interface PreparedVideo {
  meta: VideoMetadata;
  fields: PreparedField[];
  channelName: string;
  channelHandle: string | null;
}

export function prepareVideo(meta: VideoMetadata): PreparedVideo {
  const fields: PreparedField[] = [];
  const add = (name: FieldName, text: string): void => {
    if (!text) return;
    fields.push({ name, weight: FIELD_WEIGHTS[name], tokens: normalizeAndTokenize(text), riskTokens: riskVariants(text) });
  };
  add('title', meta.title);
  add('channel', meta.channel.name);
  add('description', meta.description);
  // Accessibility labels repeat the title; only use them when the title itself is missing.
  if (!meta.title) add('extra', meta.extraText);
  return {
    meta,
    fields,
    channelName: normalizeName(meta.channel.name),
    channelHandle: normalizeHandle(meta.channel.handle),
  };
}

export interface ClassifierContext {
  settings: Settings;
  thresholds: ThresholdProfile;
}

/** A synchronous, deterministic classifier over prepared text. */
export interface TextClassifier<TOutput> {
  readonly id: string;
  classify(video: PreparedVideo, ctx: ClassifierContext): TOutput;
}

export interface KeywordOutput {
  hardBlock: { term: string; source: 'builtin' | 'user'; dimension: RiskDimension | 'user' } | null;
  allowedKeyword: string | null;
}

export interface RiskOutput {
  risk: RiskScores;
  matched: Partial<Record<RiskDimension, string[]>>;
  musicDampened: boolean;
}

export interface CategoryOutput {
  scores: Record<CategoryId, number>;
  matched: Partial<Record<CategoryId, string[]>>;
  approvedChannel: ApprovedChannel | null;
  seedCategory: CategoryId | null;
}

/** The video whose thumbnail is checked: YouTube by id, Facebook by the image the page showed. */
export type ThumbnailTarget = Pick<VideoMetadata, 'videoId' | 'thumbnailUrl'>;

/** RGBA pixels, row by row. */
export interface PixelGrid {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export interface PixelSize {
  width: number;
  height: number;
}

/** Pixel source for thumbnail analysis; the service worker implements it with fetch + OffscreenCanvas. */
export interface ThumbnailSource {
  /** Fetches the thumbnail once and returns it scaled to each requested size, in the same order. */
  load(target: ThumbnailTarget, signal: AbortSignal, sizes: readonly PixelSize[]): Promise<PixelGrid[]>;
}

export interface ThumbnailOptions {
  /** Also run the image model; the features then carry its scores, or the call fails. */
  model: boolean;
}

export interface ThumbnailAnalyzer {
  analyze(target: ThumbnailTarget, signal: AbortSignal, options: ThumbnailOptions): Promise<ThumbnailFeatures>;
}

/**
 * The on-device image model. Implementations run entirely in the browser and reject on any
 * failure; the engine then keeps the video hidden.
 */
export interface ImageModel {
  /** Scores one picture of IMAGE_MODEL.inputSize × IMAGE_MODEL.inputSize pixels. */
  classify(pixels: PixelGrid, signal: AbortSignal): Promise<ImageModelScores>;
}

export interface AiInput {
  title: string;
  channelName: string;
  description: string;
  isShort: boolean;
}

export interface AiVerdict {
  category: CategoryId | 'other';
  confidence: number;
  risk: RiskScores;
  rationale: string;
}

export type AiAvailability = 'available' | 'downloadable' | 'unavailable' | 'needs-configuration';

/** An AI provider. Implementations must not send anything beyond the AiInput fields. */
export interface AiProvider {
  readonly id: Exclude<AiProviderId, 'none'>;
  /** True when inference happens on this device and nothing leaves the browser. */
  readonly onDevice: boolean;
  availability(): Promise<AiAvailability>;
  classify(input: AiInput, signal: AbortSignal): Promise<AiVerdict>;
}
