import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { IdbClassificationStore, MemoryClassificationStore } from '../../src/storage/classification-storage';
import { resetDbConnection } from '../../src/storage/idb';
import { clearApiKey, getApiKey, hasApiKey, looksLikeAnthropicKey, setApiKey } from '../../src/storage/secret-storage';
import { loadSettings, saveSettings, updateSettings } from '../../src/storage/settings-storage';
import { applyCountChange, emptyStats, loadStats, sanitizeStats } from '../../src/storage/stats-storage';
import { STORAGE_KEYS } from '../../src/shared/constants';
import { defaultSettings } from '../../src/shared/settings';
import type { FinalDecision, VideoRecord } from '../../src/shared/types';
import { chromeMock } from '../setup/chrome-mock';
import { NO_RISK, memoryArea, vid } from '../helpers';

function record(n: number, lastSeenAt: number, decision: FinalDecision = 'ALLOWED', title = `Video ${n}`): VideoRecord {
  return {
    videoId: vid(n),
    inputHash: 'h',
    title,
    channel: { name: `Channel ${n}`, handle: null, id: null },
    isShort: false,
    result: {
      videoId: vid(n),
      category: 'science',
      secondaryCategories: [],
      confidence: 0.9,
      risk: { ...NO_RISK },
      decision,
      reasonCode: 'category-match',
      reason: 'r',
      signals: ['keyword'],
      matchedTerms: [],
      rulesVersion: 'v',
      classifiedAt: lastSeenAt,
      transient: false,
    },
    thumbnail: null,
    ai: null,
    firstSeenAt: lastSeenAt,
    lastSeenAt,
    countedDay: '',
    countedDecision: decision,
    countedCategory: 'science',
  };
}

afterEach(() => {
  resetDbConnection();
  indexedDB.deleteDatabase('youtube-safe-feed');
});

describe('IdbClassificationStore', () => {
  it('stores, reads, queries newest first and paginates', async () => {
    const store = new IdbClassificationStore();
    await store.putMany([record(1, 100), record(2, 300, 'BLOCKED'), record(3, 200, 'UNKNOWN', 'Rocket launch')]);
    expect([...(await store.getMany([vid(1), vid(9)])).keys()]).toEqual([vid(1)]);
    expect((await store.query({})).map((r) => r.videoId)).toEqual([vid(2), vid(3), vid(1)]);
    expect((await store.query({ decision: 'BLOCKED' })).map((r) => r.videoId)).toEqual([vid(2)]);
    expect((await store.query({ search: 'rocket' })).map((r) => r.videoId)).toEqual([vid(3)]);
    expect((await store.query({ before: 300, limit: 1 })).map((r) => r.videoId)).toEqual([vid(3)]);
  });

  it('prunes old records and caps the count', async () => {
    const store = new IdbClassificationStore();
    await store.putMany([record(1, 100), record(2, 200), record(3, 300), record(4, 400)]);
    await store.prune(150);
    expect(await store.count()).toBe(3);
    await store.prune(0, 2);
    expect((await store.query({})).map((r) => r.videoId)).toEqual([vid(4), vid(3)]);
    await store.clear();
    expect(await store.count()).toBe(0);
  });
});

describe('MemoryClassificationStore', () => {
  it('behaves like the IndexedDB store for queries', async () => {
    const store = new MemoryClassificationStore();
    await store.putMany([record(1, 100), record(2, 300, 'BLOCKED')]);
    expect((await store.query({ decision: 'ALLOWED' })).map((r) => r.videoId)).toEqual([vid(1)]);
  });
});

describe('secret storage', () => {
  const key = `sk-ant-api03-${'a'.repeat(40)}`;

  it('validates the key format', () => {
    expect(looksLikeAnthropicKey(key)).toBe(true);
    expect(looksLikeAnthropicKey('sk-live-123')).toBe(false);
    expect(looksLikeAnthropicKey(`${key}<script>`)).toBe(false);
  });

  it('saves, reads and clears the key in extension IndexedDB (not chrome.storage)', async () => {
    await setApiKey(key);
    expect(await getApiKey()).toBe(key);
    expect(await hasApiKey()).toBe(true);
    expect(chromeMock().data.size).toBe(0);
    await clearApiKey();
    expect(await hasApiKey()).toBe(false);
  });

  it('rejects malformed keys', async () => {
    await expect(setApiKey('not-a-key')).rejects.toThrow();
  });
});

describe('settings storage', () => {
  it('returns strict defaults when storage fails or holds garbage', async () => {
    const area = memoryArea({ [STORAGE_KEYS.settings]: 'garbage' });
    expect(await loadSettings(area)).toEqual(defaultSettings());
    area.fail = new Error('I/O');
    expect(await loadSettings(area)).toEqual(defaultSettings());
  });

  it('save sanitises and update applies a mutation', async () => {
    const area = memoryArea();
    await saveSettings({ ...defaultSettings(), strictness: 'bogus' as never }, area);
    expect((await loadSettings(area)).strictness).toBe('strict');
    await updateSettings((s) => ({ ...s, shortsMode: 'block-all' }), area);
    expect((await loadSettings(area)).shortsMode).toBe('block-all');
  });

  it('save reports failures so the UI can tell the user', async () => {
    const area = memoryArea();
    area.fail = new Error('QUOTA_BYTES quota exceeded');
    await expect(saveSettings(defaultSettings(), area)).rejects.toThrow('quota');
  });

  it('uses chrome.storage.local by default', async () => {
    await saveSettings({ ...defaultSettings(), strictness: 'maximum' });
    expect((await loadSettings()).strictness).toBe('maximum');
  });
});

describe('stats storage', () => {
  it('counts per decision, category and day, and moves a changed count', () => {
    let s = emptyStats(0);
    s = applyCountChange(s, { day: '2026-12-18', decision: 'ALLOWED', category: 'science', previous: null });
    s = applyCountChange(s, { day: '2026-12-18', decision: 'BLOCKED', category: 'gaming', previous: null });
    expect(s.total).toBe(2);
    s = applyCountChange(s, { day: '2026-12-18', decision: 'BLOCKED', category: 'science', previous: { decision: 'ALLOWED', category: 'science' } });
    expect(s.total).toBe(2);
    expect(s.counts).toMatchObject({ allowed: 0, blocked: 2 });
    expect(s.daily['2026-12-18']).toMatchObject({ allowed: 0, blocked: 2 });
    expect(s.byCategory['science']).toBe(1);
  });

  it('keeps only the last 30 days', () => {
    let s = emptyStats(0);
    for (let d = 1; d <= 40; d++) {
      const day = `2026-01-${String(d).padStart(2, '0')}`;
      s = applyCountChange(s, { day, decision: 'ALLOWED', category: 'news', previous: null });
    }
    expect(Object.keys(s.daily)).toHaveLength(30);
  });

  it('sanitises corrupted stats', async () => {
    expect(sanitizeStats({ total: -5, counts: 'x' }).total).toBe(0);
    expect((await loadStats(memoryArea({ [STORAGE_KEYS.stats]: null }))).total).toBe(0);
  });
});
