/**
 * The pure parts around the on-device image model: turning a thumbnail into the model's input,
 * checking what the model returns, and mapping its five probabilities to risk.
 *
 * The model is NSFWJS's MobileNetV2 (Infinite Red, MIT), packaged with the extension and run
 * by TensorFlow.js in the service worker (background/image-model-runtime.ts). Nothing here
 * depends on TensorFlow.js, so the engine and these rules are tested without it.
 */
import { IMAGE_MODEL } from '../shared/constants';
import type { ImageModelScores, RiskScores } from '../shared/types';
import { clamp01 } from '../shared/utils/matcher';
import type { PixelGrid, PixelSize } from './classifier.interface';

export const MODEL_INPUT_SIZE: PixelSize = { width: IMAGE_MODEL.inputSize, height: IMAGE_MODEL.inputSize };

/**
 * RGBA bytes to the model's input: RGB values scaled to 0..1, row by row, as NSFWJS prepares
 * them (the thumbnail is stretched to a square, not cropped).
 */
export function toModelInput(pixels: PixelGrid): Float32Array {
  const size = IMAGE_MODEL.inputSize;
  const { data, width, height } = pixels;
  if (width !== size || height !== size || data.length !== size * size * 4) {
    throw new Error('The picture has the wrong size for the image model');
  }
  const input = new Float32Array(size * size * 3);
  for (let i = 0, j = 0; i < data.length; i += 4, j += 3) {
    input[j] = (data[i] ?? 0) / 255;
    input[j + 1] = (data[i + 1] ?? 0) / 255;
    input[j + 2] = (data[i + 2] ?? 0) / 255;
  }
  return input;
}

const PROBABILITY_SLACK = 1e-3;

/** Names the model's raw output. Anything other than five probabilities is an error. */
export function scoresFromOutput(values: ArrayLike<number>): ImageModelScores {
  const v = Array.from(values);
  if (v.length !== IMAGE_MODEL.classes.length) throw new Error(`The image model returned ${v.length} values instead of 5`);
  if (v.some((x) => !Number.isFinite(x) || x < -PROBABILITY_SLACK || x > 1 + PROBABILITY_SLACK)) {
    throw new Error('The image model returned values that are not probabilities');
  }
  const sum = v.reduce((a, b) => a + b, 0);
  if (Math.abs(sum - 1) > 0.02) throw new Error('The image model returned probabilities that do not add up');
  // Four decimals is plenty for the thresholds and keeps stored records small.
  const [drawing = 0, hentai = 0, neutral = 0, porn = 0, sexy = 0] = v.map((x) => Math.round(clamp01(x) * 10_000) / 10_000);
  return { version: IMAGE_MODEL.version, drawing, hentai, neutral, porn, sexy };
}

const SCORE_FIELDS = ['drawing', 'hentai', 'neutral', 'porn', 'sexy'] as const;

/** True for well-formed scores from the model this build ships. */
export function isCurrentModelScores(value: unknown): value is ImageModelScores {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  if (v['version'] !== IMAGE_MODEL.version) return false;
  return SCORE_FIELDS.every((key) => {
    const x = v[key];
    return typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= 1;
  });
}

/**
 * Maps the model's probabilities to risk. The explicit classes (porn, hentai) raise adult and
 * sexual risk; anything explicit or racy (sexy) raises suggestive risk. With the Strict profile
 * a thumbnail is hidden once porn + hentai reach 0.4, or sexy + porn + hentai reach 0.5.
 * Drawing and neutral never add risk.
 */
export function imageModelRisk(scores: ImageModelScores): Pick<RiskScores, 'adult' | 'sexual' | 'suggestive'> {
  const explicit = clamp01(scores.porn + scores.hentai);
  return { adult: explicit, sexual: explicit, suggestive: clamp01(explicit + scores.sexy) };
}
