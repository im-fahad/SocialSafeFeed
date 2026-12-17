/**
 * Per-video records in IndexedDB. One record per video doubles as the classification cache
 * (keyed by rules version) and the activity history shown in the dashboard. Records expire
 * according to the user's retention setting and are capped in number.
 */
import { LIMITS } from '../shared/constants';
import type { FinalDecision, VideoRecord } from '../shared/types';
import { STORES, openDb, requestToPromise, transactionDone } from './idb';

export interface HistoryQuery {
  decision?: FinalDecision | 'any';
  search?: string;
  /** Only records last seen strictly before this timestamp (pagination cursor). */
  before?: number;
  limit?: number;
}

export interface ClassificationStore {
  getMany(videoIds: readonly string[]): Promise<Map<string, VideoRecord>>;
  putMany(records: readonly VideoRecord[]): Promise<void>;
  query(q: HistoryQuery): Promise<VideoRecord[]>;
  prune(olderThan: number, maxRecords?: number): Promise<number>;
  clear(): Promise<void>;
  count(): Promise<number>;
}

function matchesQuery(record: VideoRecord, q: HistoryQuery, needle: string): boolean {
  if (q.decision && q.decision !== 'any' && record.result.decision !== q.decision) return false;
  if (!needle) return true;
  return (
    record.title.toLowerCase().includes(needle) ||
    record.channel.name.toLowerCase().includes(needle) ||
    record.videoId.toLowerCase() === needle
  );
}

/** Filters and orders in-memory records the same way the IndexedDB query does. */
export function queryRecords(records: Iterable<VideoRecord>, q: HistoryQuery): VideoRecord[] {
  const needle = (q.search ?? '').trim().toLowerCase();
  const limit = Math.min(Math.max(q.limit ?? 50, 1), 500);
  return [...records]
    .filter((r) => (q.before === undefined || r.lastSeenAt < q.before) && matchesQuery(r, q, needle))
    .sort((a, b) => b.lastSeenAt - a.lastSeenAt)
    .slice(0, limit);
}

export class IdbClassificationStore implements ClassificationStore {
  async getMany(videoIds: readonly string[]): Promise<Map<string, VideoRecord>> {
    const out = new Map<string, VideoRecord>();
    if (videoIds.length === 0) return out;
    const db = await openDb();
    const tx = db.transaction(STORES.videos, 'readonly');
    const store = tx.objectStore(STORES.videos);
    const results = await Promise.all(
      videoIds.map((id) => requestToPromise(store.get(id) as IDBRequest<VideoRecord | undefined>)),
    );
    results.forEach((record) => {
      if (record) out.set(record.videoId, record);
    });
    return out;
  }

  async putMany(records: readonly VideoRecord[]): Promise<void> {
    if (records.length === 0) return;
    const db = await openDb();
    const tx = db.transaction(STORES.videos, 'readwrite');
    const store = tx.objectStore(STORES.videos);
    for (const record of records) store.put(record);
    await transactionDone(tx);
  }

  async query(q: HistoryQuery): Promise<VideoRecord[]> {
    const limit = Math.min(Math.max(q.limit ?? 50, 1), 500);
    const needle = (q.search ?? '').trim().toLowerCase();
    const db = await openDb();
    const tx = db.transaction(STORES.videos, 'readonly');
    const index = tx.objectStore(STORES.videos).index('lastSeenAt');
    const range = q.before !== undefined ? IDBKeyRange.upperBound(q.before, true) : null;
    const out: VideoRecord[] = [];
    await new Promise<void>((resolve, reject) => {
      const request = index.openCursor(range, 'prev');
      request.onerror = () => reject(request.error ?? new Error('History query failed'));
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor || out.length >= limit) {
          resolve();
          return;
        }
        const record = cursor.value as VideoRecord;
        if (matchesQuery(record, q, needle)) out.push(record);
        cursor.continue();
      };
    });
    return out;
  }

  /** Deletes records last seen before `olderThan`, then the oldest beyond `maxRecords`. */
  async prune(olderThan: number, maxRecords: number = LIMITS.historyMaxRecords): Promise<number> {
    const db = await openDb();
    const tx = db.transaction(STORES.videos, 'readwrite');
    const store = tx.objectStore(STORES.videos);
    const index = store.index('lastSeenAt');
    let deleted = 0;
    const total = await requestToPromise(store.count());
    let excess = Math.max(0, total - maxRecords);
    await new Promise<void>((resolve, reject) => {
      const request = index.openCursor(null, 'next');
      request.onerror = () => reject(request.error ?? new Error('Prune failed'));
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) {
          resolve();
          return;
        }
        const record = cursor.value as VideoRecord;
        if (record.lastSeenAt < olderThan || excess > 0) {
          cursor.delete();
          deleted++;
          if (excess > 0) excess--;
          cursor.continue();
        } else {
          resolve();
        }
      };
    });
    await transactionDone(tx);
    return deleted;
  }

  async clear(): Promise<void> {
    const db = await openDb();
    const tx = db.transaction(STORES.videos, 'readwrite');
    tx.objectStore(STORES.videos).clear();
    await transactionDone(tx);
  }

  async count(): Promise<number> {
    const db = await openDb();
    const tx = db.transaction(STORES.videos, 'readonly');
    return requestToPromise(tx.objectStore(STORES.videos).count());
  }
}

/** In-memory implementation, used in tests. */
export class MemoryClassificationStore implements ClassificationStore {
  private readonly records = new Map<string, VideoRecord>();

  getMany(videoIds: readonly string[]): Promise<Map<string, VideoRecord>> {
    const out = new Map<string, VideoRecord>();
    for (const id of videoIds) {
      const r = this.records.get(id);
      if (r) out.set(id, r);
    }
    return Promise.resolve(out);
  }

  putMany(records: readonly VideoRecord[]): Promise<void> {
    for (const r of records) this.records.set(r.videoId, r);
    return Promise.resolve();
  }

  query(q: HistoryQuery): Promise<VideoRecord[]> {
    return Promise.resolve(queryRecords(this.records.values(), q));
  }

  prune(olderThan: number, maxRecords: number = LIMITS.historyMaxRecords): Promise<number> {
    let deleted = 0;
    const sorted = [...this.records.values()].sort((a, b) => a.lastSeenAt - b.lastSeenAt);
    let excess = Math.max(0, sorted.length - maxRecords);
    for (const r of sorted) {
      if (r.lastSeenAt < olderThan || excess > 0) {
        this.records.delete(r.videoId);
        deleted++;
        if (excess > 0) excess--;
      }
    }
    return Promise.resolve(deleted);
  }

  clear(): Promise<void> {
    this.records.clear();
    return Promise.resolve();
  }

  count(): Promise<number> {
    return Promise.resolve(this.records.size);
  }
}
