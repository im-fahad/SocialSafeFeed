/**
 * Minimal promise wrapper around IndexedDB (no dependency). Used by the service worker and
 * extension pages, which share the extension origin. Content scripts run in the page's
 * origin and cannot reach this database.
 */
import { DB_NAME, DB_VERSION } from '../shared/constants';

export const STORES = {
  videos: 'videos',
  secrets: 'secrets',
} as const;

let dbPromise: Promise<IDBDatabase> | null = null;

function upgrade(db: IDBDatabase): void {
  if (!db.objectStoreNames.contains(STORES.videos)) {
    const videos = db.createObjectStore(STORES.videos, { keyPath: 'videoId' });
    videos.createIndex('lastSeenAt', 'lastSeenAt');
  }
  if (!db.objectStoreNames.contains(STORES.secrets)) db.createObjectStore(STORES.secrets);
}

export function openDb(name: string = DB_NAME): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  const pending = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(name, DB_VERSION);
    request.onupgradeneeded = () => upgrade(request.result);
    request.onsuccess = () => {
      const db = request.result;
      // Another context is upgrading: close so it is not blocked, and reopen lazily.
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      db.onclose = () => {
        dbPromise = null;
      };
      resolve(db);
    };
    request.onerror = () => reject(request.error ?? new Error('IndexedDB open failed'));
    request.onblocked = () => reject(new Error('IndexedDB open blocked by another connection'));
  });
  dbPromise = pending;
  pending.catch(() => {
    dbPromise = null;
  });
  return pending;
}

/** For tests: forget the cached connection. */
export function resetDbConnection(): void {
  dbPromise = null;
}

export function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
  });
}

export function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}
