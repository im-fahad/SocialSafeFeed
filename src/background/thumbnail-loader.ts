/**
 * Loads a video thumbnail as a tiny pixel grid for analysis. Runs in the service worker:
 * the image is fetched without cookies, size- and type-checked, decoded off the main thread
 * with createImageBitmap, and never stored (only the derived features are kept).
 */
import type { ThumbnailSource, ThumbnailTarget } from '../classifier/classifier.interface';
import { LIMITS } from '../shared/constants';
import { Semaphore } from '../shared/utils/async';
import { facebookThumbnailUrl, isFacebookItemId } from '../shared/utils/facebook';
import { isVideoId } from '../shared/utils/youtube';

export const THUMB_WIDTH = 64;
export const THUMB_HEIGHT = 36;
const MAX_BYTES = 2 * 1024 * 1024;
const IMAGE_TYPES = /^image\/(jpeg|webp|png)\b/i;

/**
 * The image to fetch: YouTube's own thumbnail for a YouTube id; for Facebook, the image the
 * page showed, and only if it is on Facebook's image CDN.
 */
export function thumbnailUrl(target: ThumbnailTarget): string {
  if (isVideoId(target.videoId)) return `https://i.ytimg.com/vi/${target.videoId}/mqdefault.jpg`;
  if (isFacebookItemId(target.videoId)) {
    const url = facebookThumbnailUrl(target.thumbnailUrl);
    if (url) return url;
    throw new Error('No thumbnail address for this Facebook video');
  }
  throw new Error('Invalid video id');
}

export class FetchThumbnailSource implements ThumbnailSource {
  private readonly gate = new Semaphore(LIMITS.thumbnailConcurrency);

  load(target: ThumbnailTarget, signal: AbortSignal): Promise<{ data: Uint8ClampedArray; width: number; height: number }> {
    return this.gate.run(() => this.loadNow(target, signal));
  }

  private async loadNow(target: ThumbnailTarget, signal: AbortSignal): Promise<{ data: Uint8ClampedArray; width: number; height: number }> {
    signal.throwIfAborted();
    const response = await fetch(thumbnailUrl(target), {
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      cache: 'force-cache',
      signal,
    });
    if (!response.ok) throw new Error(`Thumbnail request failed (HTTP ${response.status})`);
    const type = response.headers.get('content-type') ?? '';
    if (!IMAGE_TYPES.test(type)) throw new Error('Thumbnail response was not an image');
    const declared = Number(response.headers.get('content-length') ?? '0');
    if (declared > MAX_BYTES) throw new Error('Thumbnail too large');
    const blob = await response.blob();
    if (blob.size === 0 || blob.size > MAX_BYTES) throw new Error('Thumbnail size out of range');

    const bitmap = await createImageBitmap(blob, {
      resizeWidth: THUMB_WIDTH,
      resizeHeight: THUMB_HEIGHT,
      resizeQuality: 'medium',
    });
    try {
      const canvas = new OffscreenCanvas(THUMB_WIDTH, THUMB_HEIGHT);
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) throw new Error('2D canvas unavailable');
      ctx.drawImage(bitmap, 0, 0);
      const image = ctx.getImageData(0, 0, THUMB_WIDTH, THUMB_HEIGHT);
      return { data: image.data, width: THUMB_WIDTH, height: THUMB_HEIGHT };
    } finally {
      bitmap.close();
    }
  }
}
