/** Data hooks for extension pages. Storage is the source of truth; pages subscribe to it. */
import { t } from '../i18n';
import { useCallback, useEffect, useState } from 'react';
import { STORAGE_KEYS } from '../shared/constants';
import type { Settings, Stats } from '../shared/types';
import { errorMessage } from '../shared/utils/async';
import { LockedError } from '../storage/lock-storage';
import { loadSettings, onSettingsChanged, updateSettings } from '../storage/settings-storage';
import { loadUsage, onUsageChanged } from '../storage/usage-storage';
import type { UsageRecord } from '../shared/limits';
import { emptyStats, sanitizeStats } from '../storage/stats-storage';
import { lockStore } from './lock';

export interface SettingsState {
  settings: Settings | null;
  error: string | null;
  update: (mutate: (current: Settings) => Settings) => Promise<boolean>;
}

export function useSettings(): SettingsState {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void loadSettings().then((loaded) => {
      if (alive) setSettings(loaded);
    });
    const off = onSettingsChanged((next) => setSettings(next));
    return () => {
      alive = false;
      off();
    };
  }, []);

  const update = useCallback(async (mutate: (current: Settings) => Settings): Promise<boolean> => {
    try {
      // The parent PIN guards every settings change made from these pages.
      await lockStore().assertCanEdit();
      const next = await updateSettings(mutate);
      setSettings(next);
      setError(null);
      return true;
    } catch (e) {
      setError(e instanceof LockedError ? e.message : t('Your change was not saved: {error}', { error: errorMessage(e) }));
      return false;
    }
  }, []);

  return { settings, error, update };
}

export function useStats(): Stats {
  const [stats, setStats] = useState<Stats>(() => emptyStats());

  useEffect(() => {
    let alive = true;
    chrome.storage.local
      .get(STORAGE_KEYS.stats)
      .then((raw) => {
        if (alive) setStats(sanitizeStats(raw[STORAGE_KEYS.stats]));
      })
      .catch(() => undefined);
    const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string): void => {
      const change = changes[STORAGE_KEYS.stats];
      if (area === 'local' && change) setStats(sanitizeStats(change.newValue));
    };
    chrome.storage.onChanged.addListener(listener);
    return () => {
      alive = false;
      chrome.storage.onChanged.removeListener(listener);
    };
  }, []);

  return stats;
}

/** Today's usage (time, Shorts and reels, extra time), kept up to date from storage. Null while loading. */
export function useUsage(): UsageRecord | null {
  const [usage, setUsage] = useState<UsageRecord | null>(null);
  useEffect(() => {
    let alive = true;
    void loadUsage().then((loaded) => {
      if (alive) setUsage(loaded);
    });
    const off = onUsageChanged(setUsage);
    return () => {
      alive = false;
      off();
    };
  }, []);
  return usage;
}

/** The current time, refreshed every minute, so "today" rolls over on pages left open. */
export function useNow(intervalMs = 60_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

/** Hidden = everything not shown (blocked, not verified, check failed). */
export function hiddenCount(counts: Stats['counts']): number {
  return counts.blocked + counts.unknown + counts.error;
}
