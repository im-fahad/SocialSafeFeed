/**
 * On-device thumbnail analysis. Nothing is uploaded: pixels are read locally and reduced to
 * three numbers.
 *
 * This is a heuristic exposed-skin detector, not a nudity classifier. It only *adds*
 * suggestive risk (it can block, never allow), and it is tuned so that ordinary face
 * close-ups stay below the thresholds while large contiguous skin areas do not. Known
 * limitations (skin-coloured backgrounds, lighting, skin-tone variance) are documented in
 * the README; a model-based analyzer can replace it via the ThumbnailAnalyzer interface.
 */
import type { RiskScores, ThumbnailFeatures } from '../shared/types';
import { clamp01 } from '../shared/utils/matcher';
import type { ThumbnailAnalyzer, ThumbnailSource, ThumbnailTarget } from './classifier.interface';

function isSkin(r: number, g: number, b: number): boolean {
  // YCbCr range (Chai & Ngan) covers light to dark skin tones…
  const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
  const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
  if (cb < 77 || cb > 127 || cr < 133 || cr > 173) return false;
  // …combined with a hue/saturation sanity check to reject greys, wood and sand-like browns.
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max < 40 || max - min < 15) return false;
  if (r < g || r < b) return false;
  const saturation = (max - min) / max;
  return saturation > 0.1 && saturation < 0.68;
}

const DARK_LUMA = 24;

export function analyzeThumbnailPixels(data: Uint8ClampedArray, width: number, height: number): ThumbnailFeatures {
  const total = width * height;
  if (total === 0 || data.length < total * 4) return { skinRatio: 0, largestRegionRatio: 0, contentRatio: 0 };

  const skin = new Uint8Array(total);
  let contentPixels = 0;
  let skinPixels = 0;
  for (let i = 0; i < total; i++) {
    const r = data[i * 4] ?? 0;
    const g = data[i * 4 + 1] ?? 0;
    const b = data[i * 4 + 2] ?? 0;
    const luma = 0.299 * r + 0.587 * g + 0.114 * b;
    if (luma <= DARK_LUMA) continue; // letterbox bars / black backgrounds carry no information
    contentPixels++;
    if (isSkin(r, g, b)) {
      skin[i] = 1;
      skinPixels++;
    }
  }
  if (contentPixels === 0) return { skinRatio: 0, largestRegionRatio: 0, contentRatio: 0 };

  // Largest 4-connected skin region (iterative flood fill).
  let largest = 0;
  const seen = new Uint8Array(total);
  const stack: number[] = [];
  for (let start = 0; start < total; start++) {
    if (!skin[start] || seen[start]) continue;
    let size = 0;
    stack.push(start);
    seen[start] = 1;
    while (stack.length > 0) {
      const p = stack.pop() ?? 0;
      size++;
      const x = p % width;
      const neighbours = [x > 0 ? p - 1 : -1, x < width - 1 ? p + 1 : -1, p - width, p + width];
      for (const n of neighbours) {
        if (n >= 0 && n < total && skin[n] && !seen[n]) {
          seen[n] = 1;
          stack.push(n);
        }
      }
    }
    if (size > largest) largest = size;
  }

  return {
    skinRatio: skinPixels / contentPixels,
    largestRegionRatio: largest / contentPixels,
    contentRatio: contentPixels / total,
  };
}

/**
 * Maps features to suggestive risk. A typical face close-up covers 10–35 % of a thumbnail
 * and scores near zero; a single skin region covering most of the picture scores high.
 */
export function thumbnailRisk(f: ThumbnailFeatures): Partial<RiskScores> {
  if (f.contentRatio < 0.2) return { suggestive: 0 };
  const region = clamp01((f.largestRegionRatio - 0.3) / 0.4);
  const overall = clamp01((f.skinRatio - 0.4) / 0.4);
  return { suggestive: clamp01(region * 0.75 + overall * 0.2) };
}

export class PixelThumbnailAnalyzer implements ThumbnailAnalyzer {
  constructor(private readonly source: ThumbnailSource) {}

  async analyze(target: ThumbnailTarget, signal: AbortSignal): Promise<ThumbnailFeatures> {
    const { data, width, height } = await this.source.load(target, signal);
    return analyzeThumbnailPixels(data, width, height);
  }
}
