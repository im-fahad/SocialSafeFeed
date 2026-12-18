import { describe, expect, it } from 'vitest';
import type { ImageModel, PixelGrid, PixelSize, ThumbnailSource } from '../../src/classifier/classifier.interface';
import { MODEL_INPUT_SIZE, imageModelRisk, isCurrentModelScores, scoresFromOutput, toModelInput } from '../../src/classifier/image-model';
import { PIXEL_CHECK_SIZE, PixelThumbnailAnalyzer, thumbnailRisk } from '../../src/classifier/thumbnail-classifier';
import { IMAGE_MODEL, IMAGE_MODEL_VERSION, THRESHOLDS } from '../../src/shared/constants';
import { validateRuntimeRequest, isAdminRequest } from '../../src/shared/messages';
import { defaultSettings, rulesFingerprint, sanitizeSettings } from '../../src/shared/settings';
import { REVEALING_THUMB, SAFE_THUMB, modelScores } from '../helpers';

const SIZE = IMAGE_MODEL.inputSize;

function grid({ width, height }: PixelSize, rgba: [number, number, number, number] = [255, 128, 0, 255]): PixelGrid {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) data.set(rgba, i);
  return { data, width, height };
}

describe('model input', () => {
  it('turns RGBA bytes into RGB values between 0 and 1, dropping alpha', () => {
    const input = toModelInput(grid(MODEL_INPUT_SIZE));
    expect(input).toHaveLength(SIZE * SIZE * 3);
    expect(Array.from(input.slice(0, 6))).toEqual([1, Math.fround(128 / 255), 0, 1, Math.fround(128 / 255), 0]);
  });

  it('refuses a picture of the wrong size', () => {
    expect(() => toModelInput(grid({ width: 64, height: 36 }))).toThrow(/wrong size/);
    expect(() => toModelInput({ data: new Uint8ClampedArray(10), width: SIZE, height: SIZE })).toThrow(/wrong size/);
  });
});

describe('model output', () => {
  it('names the five probabilities in the model order', () => {
    expect(scoresFromOutput(new Float32Array([0.1, 0.05, 0.6, 0.05, 0.2]))).toEqual({
      version: IMAGE_MODEL_VERSION,
      drawing: 0.1,
      hentai: 0.05,
      neutral: 0.6,
      porn: 0.05,
      sexy: 0.2,
    });
    expect(IMAGE_MODEL.classes).toEqual(['drawing', 'hentai', 'neutral', 'porn', 'sexy']);
  });

  it('rejects anything that is not five probabilities', () => {
    expect(() => scoresFromOutput([0.5, 0.5])).toThrow(/2 values/);
    expect(() => scoresFromOutput([0.2, 0.2, 0.2, 0.2, Number.NaN])).toThrow(/not probabilities/);
    expect(() => scoresFromOutput([2, -1, 0, 0, 0])).toThrow(/not probabilities/);
    expect(() => scoresFromOutput([0.1, 0.1, 0.1, 0.1, 0.1])).toThrow(/do not add up/);
  });

  it('recognises scores from the current model only', () => {
    expect(isCurrentModelScores(modelScores())).toBe(true);
    expect(isCurrentModelScores({ ...modelScores(), version: 'older' })).toBe(false);
    expect(isCurrentModelScores({ ...modelScores(), porn: 1.5 })).toBe(false);
    expect(isCurrentModelScores({ ...modelScores(), sexy: '0.1' })).toBe(false);
    expect(isCurrentModelScores(null)).toBe(false);
    expect(isCurrentModelScores(undefined)).toBe(false);
  });
});

describe('model risk', () => {
  const strict = THRESHOLDS.strict.risk;

  it('adds no risk for neutral photos and drawings', () => {
    expect(imageModelRisk(modelScores())).toEqual({ adult: 0.02, sexual: 0.02, suggestive: 0.03 });
    const cartoon = imageModelRisk(modelScores({ drawing: 0.93, neutral: 0.05, hentai: 0.01, porn: 0, sexy: 0.01 }));
    expect(cartoon.adult).toBeLessThan(THRESHOLDS.maximum.risk.adult);
    expect(cartoon.suggestive).toBeLessThan(THRESHOLDS.maximum.risk.suggestive);
  });

  it('treats explicit classes as adult and sexual, and anything racy as suggestive', () => {
    const explicit = imageModelRisk(modelScores({ neutral: 0.3, porn: 0.35, hentai: 0.1, sexy: 0.2 }));
    expect(explicit.adult).toBeGreaterThanOrEqual(strict.adult);
    expect(explicit.sexual).toBeGreaterThanOrEqual(strict.sexual);
    const racy = imageModelRisk(modelScores({ neutral: 0.4, sexy: 0.55, porn: 0.03 }));
    expect(racy.adult).toBeLessThan(strict.adult);
    expect(racy.suggestive).toBeGreaterThanOrEqual(strict.suggestive);
  });

  it('combines with the skin check so the higher risk wins', () => {
    const neutralButSkin = thumbnailRisk({ ...REVEALING_THUMB, model: modelScores() }, true);
    expect(neutralButSkin.suggestive).toBeGreaterThan(0.6);
    const racyNoSkin = thumbnailRisk({ ...SAFE_THUMB, model: modelScores({ neutral: 0.2, sexy: 0.79 }) }, true);
    expect(racyNoSkin.suggestive).toBeCloseTo(0.81, 5);
  });

  it('uses the scores only when asked to, and only from the current model', () => {
    const features = { ...SAFE_THUMB, model: modelScores({ neutral: 0.1, porn: 0.9 }) };
    expect(thumbnailRisk(features, false)).toEqual({ suggestive: 0 });
    expect(thumbnailRisk({ ...features, model: { ...features.model, version: 'older' } }, true)).toEqual({ suggestive: 0 });
    expect(thumbnailRisk(features, true).adult).toBeCloseTo(0.91, 5);
  });
});

class FakeSource implements ThumbnailSource {
  requests: (readonly PixelSize[])[] = [];
  load(_target: unknown, _signal: AbortSignal, sizes: readonly PixelSize[]): Promise<PixelGrid[]> {
    this.requests.push(sizes);
    return Promise.resolve(sizes.map((size) => grid(size, [30, 120, 200, 255])));
  }
}

class FakeModel implements ImageModel {
  seen: PixelGrid[] = [];
  constructor(private readonly result: Error | ReturnType<typeof modelScores> = modelScores()) {}
  classify(pixels: PixelGrid): Promise<ReturnType<typeof modelScores>> {
    this.seen.push(pixels);
    return this.result instanceof Error ? Promise.reject(this.result) : Promise.resolve(this.result);
  }
}

describe('thumbnail analyzer', () => {
  const target = { videoId: 'vid00000001' };
  const signal = new AbortController().signal;

  it('fetches one size for the skin check, and the model size too when the model is wanted', async () => {
    const source = new FakeSource();
    const model = new FakeModel();
    const analyzer = new PixelThumbnailAnalyzer(source, model);
    const plain = await analyzer.analyze(target, signal, { model: false });
    expect(plain.model).toBeUndefined();
    const full = await analyzer.analyze(target, signal, { model: true });
    expect(source.requests).toEqual([[PIXEL_CHECK_SIZE], [PIXEL_CHECK_SIZE, MODEL_INPUT_SIZE]]);
    expect(model.seen.map((p) => [p.width, p.height])).toEqual([[SIZE, SIZE]]);
    expect(full.model).toEqual(modelScores());
    expect(full.contentRatio).toBe(1);
  });

  it('fails when the model is wanted but missing or broken', async () => {
    await expect(new PixelThumbnailAnalyzer(new FakeSource()).analyze(target, signal, { model: true })).rejects.toThrow(/not available/);
    const broken = new PixelThumbnailAnalyzer(new FakeSource(), new FakeModel(new Error('context lost')));
    await expect(broken.analyze(target, signal, { model: true })).rejects.toThrow(/context lost/);
  });
});

describe('image model setting', () => {
  it('is on by default and survives sanitising', () => {
    expect(defaultSettings().imageModel).toBe(true);
    expect(sanitizeSettings({ ...defaultSettings(), imageModel: false }).imageModel).toBe(false);
    expect(sanitizeSettings({ ...defaultSettings(), imageModel: 'yes' }).imageModel).toBe(true);
  });

  it('changes the rules fingerprint only while thumbnail checks are on', () => {
    const on = defaultSettings();
    const off = { ...on, imageModel: false };
    expect(rulesFingerprint(on)).not.toBe(rulesFingerprint(off));
    const noThumbs = { ...on, thumbnailAnalysis: false };
    expect(rulesFingerprint(noThumbs)).toBe(rulesFingerprint({ ...noThumbs, imageModel: false }));
  });

  it('accepts the status and test requests from extension pages only', () => {
    for (const type of ['image-model-status', 'image-model-test'] as const) {
      const req = validateRuntimeRequest({ type, extra: 'ignored' });
      expect(req).toEqual({ type });
      expect(req && isAdminRequest(req)).toBe(true);
    }
  });
});
