/**
 * Which site a video id belongs to. YouTube ids are the bare 11-character form; every other
 * platform uses a prefixed id (see facebook.ts).
 */
import type { VideoMetadata } from '../types';
import { isFacebookItemId } from './facebook';
import { isVideoId } from './youtube';

export type Platform = 'youtube' | 'facebook';

/** A YouTube video id or a Facebook "fb:<digits>" id. */
export function isItemId(value: unknown): value is string {
  return isVideoId(value) || isFacebookItemId(value);
}

export function platformOfId(id: string): Platform {
  return isFacebookItemId(id) ? 'facebook' : 'youtube';
}

/**
 * Whether there is an image to check for this item. YouTube thumbnails can always be fetched
 * by id; Facebook ones only when the page showed one.
 */
export function hasThumbnailSource(meta: Pick<VideoMetadata, 'videoId' | 'thumbnailUrl'>): boolean {
  return platformOfId(meta.videoId) === 'youtube' || typeof meta.thumbnailUrl === 'string';
}
