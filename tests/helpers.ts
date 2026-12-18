import type {
  AiAvailability,
  AiInput,
  AiProvider,
  AiVerdict,
  ThumbnailAnalyzer,
  ThumbnailOptions,
} from '../src/classifier/classifier.interface';
import { IMAGE_MODEL_VERSION } from '../src/shared/constants';
import { defaultSettings } from '../src/shared/settings';
import type { ImageModelScores, RiskScores, Settings, ThumbnailFeatures, VideoMetadata } from '../src/shared/types';
import type { KeyValueArea } from '../src/storage/settings-storage';

export function makeSettings(mutate?: (s: Settings) => void): Settings {
  const s = defaultSettings();
  mutate?.(s);
  return s;
}

/** An 11-character video id derived from a number. */
export function vid(n: number): string {
  return `vid${String(n).padStart(8, '0')}`;
}

export function makeMeta(overrides: Partial<VideoMetadata> = {}): VideoMetadata {
  return {
    videoId: vid(1),
    title: '',
    channel: { name: '', handle: null, id: null },
    description: '',
    extraText: '',
    isShort: false,
    source: 'feed',
    ...overrides,
  };
}

export const NO_RISK: RiskScores = { adult: 0, sexual: 0, suggestive: 0, dance: 0, music: 0 };

export const SAFE_THUMB: ThumbnailFeatures = { skinRatio: 0.05, largestRegionRatio: 0.03, contentRatio: 1 };
export const REVEALING_THUMB: ThumbnailFeatures = { skinRatio: 0.85, largestRegionRatio: 0.8, contentRatio: 1 };

export function modelScores(overrides: Partial<Omit<ImageModelScores, 'version'>> = {}): ImageModelScores {
  return { version: IMAGE_MODEL_VERSION, drawing: 0.02, hentai: 0.01, neutral: 0.95, porn: 0.01, sexy: 0.01, ...overrides };
}

/**
 * A thumbnail analyzer with a fixed answer. When the engine asks for the image model and the
 * answer carries no scores, it adds neutral ones (pass `model` to choose them, or `null` to
 * simulate an analyzer that returns none).
 */
export class FakeThumbnail implements ThumbnailAnalyzer {
  calls = 0;
  options: ThumbnailOptions[] = [];
  constructor(
    public result: ThumbnailFeatures | Error = SAFE_THUMB,
    public model: ImageModelScores | null = modelScores(),
  ) {}
  analyze(_target: unknown, _signal: AbortSignal, options: ThumbnailOptions): Promise<ThumbnailFeatures> {
    this.calls++;
    this.options.push(options);
    if (this.result instanceof Error) return Promise.reject(this.result);
    if (!options.model || this.result.model || !this.model) return Promise.resolve(this.result);
    return Promise.resolve({ ...this.result, model: this.model });
  }
}

export function verdict(overrides: Partial<AiVerdict> = {}): AiVerdict {
  return { category: 'science', confidence: 0.95, risk: { ...NO_RISK }, rationale: 'test', ...overrides };
}

export class FakeAi implements AiProvider {
  readonly id = 'chrome-builtin' as const;
  readonly onDevice: boolean = true;
  calls = 0;
  inputs: AiInput[] = [];
  constructor(
    public result: AiVerdict | Error = verdict(),
    public available: AiAvailability = 'available',
  ) {}
  availability(): Promise<AiAvailability> {
    return Promise.resolve(this.available);
  }
  classify(input: AiInput): Promise<AiVerdict> {
    this.calls++;
    this.inputs.push(input);
    return this.result instanceof Error ? Promise.reject(this.result) : Promise.resolve(this.result);
  }
}

export function memoryArea(initial: Record<string, unknown> = {}): KeyValueArea & { data: Record<string, unknown>; fail: Error | null } {
  const area = {
    data: { ...initial },
    fail: null as Error | null,
    get(key: string): Promise<Record<string, unknown>> {
      if (area.fail) return Promise.reject(area.fail);
      return Promise.resolve(key in area.data ? { [key]: structuredClone(area.data[key]) } : {});
    },
    set(items: Record<string, unknown>): Promise<void> {
      if (area.fail) return Promise.reject(area.fail);
      Object.assign(area.data, structuredClone(items));
      return Promise.resolve();
    },
  };
  return area;
}
