/**
 * The optional Claude API key lives in the extension's IndexedDB rather than
 * chrome.storage.local: content scripts can read chrome.storage.local, but they cannot reach
 * the extension origin's IndexedDB. The key is never logged and never returned to UI code
 * other than as "is a key saved".
 */
import { STORES, openDb, requestToPromise, transactionDone } from './idb';

const API_KEY = 'anthropic-api-key';

export function looksLikeAnthropicKey(value: string): boolean {
  return /^sk-ant-[A-Za-z0-9_-]{20,}$/.test(value.trim());
}

export async function getApiKey(): Promise<string | null> {
  const db = await openDb();
  const tx = db.transaction(STORES.secrets, 'readonly');
  const value = await requestToPromise(tx.objectStore(STORES.secrets).get(API_KEY) as IDBRequest<unknown>);
  return typeof value === 'string' && value ? value : null;
}

export async function hasApiKey(): Promise<boolean> {
  return (await getApiKey()) !== null;
}

export async function setApiKey(value: string): Promise<void> {
  const key = value.trim();
  if (!looksLikeAnthropicKey(key)) throw new Error('That does not look like a Claude API key (it should start with "sk-ant-").');
  const db = await openDb();
  const tx = db.transaction(STORES.secrets, 'readwrite');
  tx.objectStore(STORES.secrets).put(key, API_KEY);
  await transactionDone(tx);
}

export async function clearApiKey(): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORES.secrets, 'readwrite');
  tx.objectStore(STORES.secrets).delete(API_KEY);
  await transactionDone(tx);
}
