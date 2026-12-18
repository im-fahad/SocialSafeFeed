/**
 * Which site a video id belongs to. YouTube ids are the bare 11-character form; every other
 * platform uses a prefixed id ("fb:", "ig:", "tt:"; see facebook.ts, instagram.ts, tiktok.ts).
 */
import type { VideoMetadata } from '../types';
import { facebookThumbnailUrl, isFacebookItemId } from './facebook';
import { instagramThumbnailUrl, isInstagramItemId } from './instagram';
import { isTikTokItemId, tiktokThumbnailUrl } from './tiktok';
import { isVideoId } from './youtube';

export type Platform = 'youtube' | 'facebook' | 'instagram' | 'tiktok';

/** A YouTube video id, or a Facebook, Instagram or TikTok id. */
export function isItemId(value: unknown): value is string {
  return isVideoId(value) || isFacebookItemId(value) || isInstagramItemId(value) || isTikTokItemId(value);
}

export function platformOfId(id: string): Platform {
  if (isFacebookItemId(id)) return 'facebook';
  if (isInstagramItemId(id)) return 'instagram';
  if (isTikTokItemId(id)) return 'tiktok';
  return 'youtube';
}

/**
 * The thumbnail address a page showed for an item, if it is on that platform's own image
 * servers. YouTube thumbnails are fetched by id, so YouTube items never carry one.
 */
export function itemThumbnailUrl(videoId: string, raw: unknown): string | null {
  switch (platformOfId(videoId)) {
    case 'facebook':
      return facebookThumbnailUrl(raw);
    case 'instagram':
      return instagramThumbnailUrl(raw);
    case 'tiktok':
      return tiktokThumbnailUrl(raw);
    case 'youtube':
      return null;
  }
}

/**
 * Whether there is an image to check for this item. YouTube thumbnails can always be fetched
 * by id; other platforms' only when the page showed one.
 */
export function hasThumbnailSource(meta: Pick<VideoMetadata, 'videoId' | 'thumbnailUrl'>): boolean {
  return platformOfId(meta.videoId) === 'youtube' || typeof meta.thumbnailUrl === 'string';
}
