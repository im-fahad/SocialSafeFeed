/**
 * Read side of the usage record for content scripts and pages. Only the service worker writes it
 * (see background/usage-tracker.ts). Reads never throw: an unreadable record counts from zero.
 */
import { STORAGE_KEYS } from '../shared/constants';
import { emptyUsage, sanitizeUsage, type UsageRecord } from '../shared/limits';
import { chromeLocalArea, type KeyValueArea } from './settings-storage';

export async function loadUsage(area: KeyValueArea = chromeLocalArea(), now: number = Date.now()): Promise<UsageRecord> {
  try {
    const raw = await area.get(STORAGE_KEYS.usage);
    return sanitizeUsage(raw[STORAGE_KEYS.usage], now);
  } catch {
    return emptyUsage(now);
  }
}

export function onUsageChanged(listener: (usage: UsageRecord) => void): () => void {
  const handler = (changes: Record<string, chrome.storage.StorageChange>, areaName: string): void => {
    if (areaName !== 'local') return;
    const change = changes[STORAGE_KEYS.usage];
    if (change) listener(sanitizeUsage(change.newValue, Date.now()));
  };
  chrome.storage.onChanged.addListener(handler);
  return () => chrome.storage.onChanged.removeListener(handler);
}
