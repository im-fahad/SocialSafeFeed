/**
 * Settings persistence in chrome.storage.local. Reads never throw: if storage is unavailable
 * or corrupted, callers get strict defaults (filtering on), which is the safe failure mode.
 * Writes do throw so the UI can tell the user a change was not saved.
 */
import { STORAGE_KEYS } from '../shared/constants';
import { defaultSettings, sanitizeSettings } from '../shared/settings';
import type { Settings } from '../shared/types';

export interface KeyValueArea {
  get(key: string): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
}

export function chromeLocalArea(): KeyValueArea {
  return chrome.storage.local;
}

export async function loadSettings(area: KeyValueArea = chromeLocalArea()): Promise<Settings> {
  try {
    const raw = await area.get(STORAGE_KEYS.settings);
    return sanitizeSettings(raw[STORAGE_KEYS.settings]);
  } catch (error) {
    console.warn('[YouTube Safe Feed] Could not read settings; using strict defaults.', error);
    return defaultSettings();
  }
}

export async function saveSettings(settings: Settings, area: KeyValueArea = chromeLocalArea()): Promise<Settings> {
  const clean = sanitizeSettings(settings);
  await area.set({ [STORAGE_KEYS.settings]: clean });
  return clean;
}

/** Read-modify-write against the latest stored value. */
export async function updateSettings(
  mutate: (current: Settings) => Settings,
  area: KeyValueArea = chromeLocalArea(),
): Promise<Settings> {
  const current = await loadSettings(area);
  return saveSettings(mutate(structuredClone(current)), area);
}

/** Writes defaults if nothing valid is stored yet. */
export async function ensureSettings(area: KeyValueArea = chromeLocalArea()): Promise<Settings> {
  const raw = await area.get(STORAGE_KEYS.settings).catch((): Record<string, unknown> => ({}));
  const settings = sanitizeSettings(raw[STORAGE_KEYS.settings]);
  if (raw[STORAGE_KEYS.settings] === undefined) await area.set({ [STORAGE_KEYS.settings]: settings });
  return settings;
}

export function onSettingsChanged(listener: (settings: Settings) => void): () => void {
  const handler = (changes: Record<string, chrome.storage.StorageChange>, areaName: string): void => {
    if (areaName !== 'local') return;
    const change = changes[STORAGE_KEYS.settings];
    if (!change) return;
    listener(sanitizeSettings(change.newValue));
  };
  chrome.storage.onChanged.addListener(handler);
  return () => chrome.storage.onChanged.removeListener(handler);
}
