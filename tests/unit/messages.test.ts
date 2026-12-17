import { describe, expect, it } from 'vitest';
import {
  isAdminRequest,
  isContentRequest,
  isExtensionPageSender,
  isYouTubeContentSender,
  sanitizeVideoMetadata,
  validateRuntimeRequest,
} from '../../src/shared/messages';
import { vid } from '../helpers';

const EXT = 'test-extension-id';
const ORIGIN = `chrome-extension://${EXT}/`;

describe('validateRuntimeRequest', () => {
  it('rejects anything that is not one of our messages', () => {
    expect(validateRuntimeRequest(null)).toBeNull();
    expect(validateRuntimeRequest('classify-batch')).toBeNull();
    expect(validateRuntimeRequest({ type: 'eval', code: 'alert(1)' })).toBeNull();
    expect(validateRuntimeRequest({ type: 'classify-by-id', videoId: 'not-an-id' })).toBeNull();
  });

  it('cleans and clamps untrusted video metadata', () => {
    const req = validateRuntimeRequest({
      type: 'classify-batch',
      rulesVersion: 'e1-abc',
      items: [
        { videoId: vid(1), title: `  <b>${'x'.repeat(1000)}</b>  `, channel: { name: 'A', handle: '@Some.Handle', id: 'bogus' }, isShort: 'yes' },
        { videoId: '../../etc', title: 'bad id' },
        'garbage',
      ],
    });
    expect(req?.type).toBe('classify-batch');
    if (req?.type !== 'classify-batch') return;
    expect(req.items).toHaveLength(1);
    const [item] = req.items;
    expect(item?.title.length).toBeLessThanOrEqual(300);
    expect(item?.channel.handle).toBe('@some.handle');
    expect(item?.channel.id).toBeNull();
    expect(item?.isShort).toBe(false);
    expect(item?.source).toBe('feed');
  });

  it('caps batch size and sanitises the rules version', () => {
    const items = Array.from({ length: 100 }, (_, i) => ({ videoId: vid(i), title: 't' }));
    const req = validateRuntimeRequest({ type: 'classify-batch', rulesVersion: '<script>', items });
    if (req?.type !== 'classify-batch') throw new Error('expected batch');
    expect(req.items.length).toBe(24);
    expect(req.rulesVersion).toBe('');
  });

  it('drops fallback metadata that describes a different video', () => {
    const req = validateRuntimeRequest({ type: 'classify-by-id', videoId: vid(1), fallback: { videoId: vid(2), title: 'other' } });
    if (req?.type !== 'classify-by-id') throw new Error('expected by-id');
    expect(req.fallback).toBeNull();
  });

  it('bounds history queries and API keys', () => {
    const req = validateRuntimeRequest({ type: 'get-history', query: { decision: 'DROP TABLE', limit: 1e9, search: 'x'.repeat(500) } });
    if (req?.type !== 'get-history') throw new Error('expected history');
    expect(req.query.decision).toBeUndefined();
    expect(req.query.limit).toBe(500);
    expect(req.query.search?.length).toBe(100);
    expect(validateRuntimeRequest({ type: 'set-api-key', key: '' })).toBeNull();
  });

  it('classifies requests as content or admin', () => {
    const content = validateRuntimeRequest({ type: 'page-stats', stats: { allowed: 1 } });
    const admin = validateRuntimeRequest({ type: 'clear-all-data' });
    expect(content && isContentRequest(content)).toBe(true);
    expect(admin && isAdminRequest(admin)).toBe(true);
    expect(content && isAdminRequest(content)).toBe(false);
  });

  it('sanitizeVideoMetadata requires a valid id', () => {
    expect(sanitizeVideoMetadata({ videoId: 'short' })).toBeNull();
  });
});

describe('sender checks', () => {
  it('accepts content requests only from the top frame of a youtube.com tab of this extension', () => {
    expect(isYouTubeContentSender({ id: EXT, url: 'https://www.youtube.com/watch?v=x', tab: { id: 1 }, frameId: 0 }, EXT)).toBe(true);
    expect(isYouTubeContentSender({ id: 'other', url: 'https://www.youtube.com/', tab: { id: 1 }, frameId: 0 }, EXT)).toBe(false);
    expect(isYouTubeContentSender({ id: EXT, url: 'https://www.youtube.com/', tab: { id: 1 }, frameId: 3 }, EXT)).toBe(false);
    expect(isYouTubeContentSender({ id: EXT, url: 'https://evil.example/www.youtube.com', tab: { id: 1 } }, EXT)).toBe(false);
    expect(isYouTubeContentSender({ id: EXT, url: 'https://www.youtube.com/' }, EXT)).toBe(false);
  });

  it('accepts admin requests only from extension pages', () => {
    expect(isExtensionPageSender({ id: EXT, url: `${ORIGIN}dashboard.html` }, EXT, ORIGIN)).toBe(true);
    expect(isExtensionPageSender({ id: EXT, url: 'https://www.youtube.com/', tab: { id: 1 } }, EXT, ORIGIN)).toBe(false);
    expect(isExtensionPageSender({ id: 'other', url: `${ORIGIN}dashboard.html` }, EXT, ORIGIN)).toBe(false);
  });
});
