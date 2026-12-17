/**
 * Title and channel lookup through YouTube's public oEmbed endpoint. Used by the watch-page
 * and Shorts-player guard, where the page's own DOM can still show the previous video's
 * title right after an in-app navigation. Sent without cookies; the response is validated
 * and clamped like any other untrusted input.
 */
import { channelFromHref } from '../rules/channel-identity';
import { LIMITS, TIMEOUTS, YOUTUBE_ORIGIN } from '../shared/constants';
import type { MetadataSource, VideoMetadata } from '../shared/types';
import { withTimeout } from '../shared/utils/async';
import { cleanText } from '../shared/utils/text';
import { isVideoId } from '../shared/utils/youtube';

const MAX_BYTES = 64 * 1024;

export class OEmbedError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
  ) {
    super(message);
    this.name = 'OEmbedError';
  }
}

export function parseOEmbed(
  raw: unknown,
  videoId: string,
  isShort: boolean,
  source: MetadataSource,
): VideoMetadata {
  if (typeof raw !== 'object' || raw === null) throw new OEmbedError('Malformed oEmbed response', null);
  const r = raw as Record<string, unknown>;
  const title = cleanText(r['title'], LIMITS.titleMax);
  if (!title) throw new OEmbedError('oEmbed response had no title', null);
  const authorUrl = typeof r['author_url'] === 'string' ? r['author_url'] : null;
  const { handle, id } = authorUrl?.startsWith(YOUTUBE_ORIGIN) ? channelFromHref(authorUrl) : { handle: null, id: null };
  return {
    videoId,
    title,
    channel: { name: cleanText(r['author_name'], LIMITS.channelNameMax), handle, id },
    description: '',
    extraText: '',
    isShort,
    source,
  };
}

export async function fetchVideoMetadata(
  videoId: string,
  isShort: boolean,
  source: MetadataSource,
  fetchImpl: typeof fetch = fetch,
): Promise<VideoMetadata> {
  if (!isVideoId(videoId)) throw new OEmbedError('Invalid video id', null);
  const target = `${YOUTUBE_ORIGIN}/watch?v=${videoId}`;
  const url = `${YOUTUBE_ORIGIN}/oembed?format=json&url=${encodeURIComponent(target)}`;
  return withTimeout('Video details lookup', TIMEOUTS.oembedMs, async (signal) => {
    const response = await fetchImpl(url, { credentials: 'omit', referrerPolicy: 'no-referrer', signal });
    if (!response.ok) throw new OEmbedError(`Video details unavailable (HTTP ${response.status})`, response.status);
    if (!(response.headers.get('content-type') ?? '').includes('json')) {
      throw new OEmbedError('Unexpected video details format', response.status);
    }
    const text = await response.text();
    if (text.length > MAX_BYTES) throw new OEmbedError('Video details response too large', response.status);
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw new OEmbedError('Malformed video details', response.status);
    }
    return parseOEmbed(json, videoId, isShort, source);
  });
}
