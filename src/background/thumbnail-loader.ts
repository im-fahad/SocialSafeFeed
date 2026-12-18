/**
 * Loads a video thumbnail as small pixel grids for analysis. Runs in the service worker:
 * the image is fetched without cookies, size- and type-checked, decoded off the main thread
 * with createImageBitmap, and never stored (only the derived features are kept).
 */
import type { PixelGrid, PixelSize, ThumbnailSource, ThumbnailTarget } from '../classifier/classifier.interface';
import { LIMITS } from '../shared/constants';
import { Semaphore } from '../shared/utils/async';
import { isItemId, itemThumbnailUrl } from '../shared/utils/platform';
import { isVideoId } from '../shared/utils/youtube';

const MAX_BYTES = 2 * 1024 * 1024;
const IMAGE_TYPES = /^image\/(jpeg|webp|png)\b/i;

/**
 * The image to fetch: YouTube's own thumbnail for a YouTube id; for Facebook, Instagram and
 * TikTok, the image the page showed, and only if it is on that platform's own image servers.
 */
export function thumbnailUrl(target: ThumbnailTarget): string {
  if (isVideoId(target.videoId)) return `https://i.ytimg.com/vi/${target.videoId}/mqdefault.jpg`;
  if (!isItemId(target.videoId)) throw new Error('Invalid video id');
  const url = itemThumbnailUrl(target.videoId, target.thumbnailUrl);
  if (url) return url;
  throw new Error('No thumbnail address for this video');
}

export class FetchThumbnailSource implements ThumbnailSource {
  private readonly gate = new Semaphore(LIMITS.thumbnailConcurrency);

  load(target: ThumbnailTarget, signal: AbortSignal, sizes: readonly PixelSize[]): Promise<PixelGrid[]> {
    return this.gate.run(() => this.loadNow(target, signal, sizes));
  }

  private async loadNow(target: ThumbnailTarget, signal: AbortSignal, sizes: readonly PixelSize[]): Promise<PixelGrid[]> {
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

    const grids: PixelGrid[] = [];
    for (const size of sizes) grids.push(await scaled(blob, size));
    return grids;
  }
}

/** The image stretched to exactly `size` (the checks expect fixed dimensions). */
async function scaled(blob: Blob, { width, height }: PixelSize): Promise<PixelGrid> {
  const bitmap = await createImageBitmap(blob, { resizeWidth: width, resizeHeight: height, resizeQuality: 'medium' });
  try {
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('2D canvas unavailable');
    ctx.drawImage(bitmap, 0, 0);
    return { data: ctx.getImageData(0, 0, width, height).data, width, height };
  } finally {
    bitmap.close();
  }
}
