/**
 * Aggregate counters (no titles or ids) in chrome.storage.local so the popup can show them
 * instantly. Each video is counted once per day; if its decision changes the same day (e.g.
 * after a settings change) the counters are moved, not double-counted.
 */
import { LIMITS, STORAGE_KEYS } from '../shared/constants';
import type { DecisionCounts, FinalDecision, Stats } from '../shared/types';
import type { KeyValueArea } from './settings-storage';

export function emptyCounts(): DecisionCounts {
  return { allowed: 0, blocked: 0, unknown: 0, error: 0 };
}

export function emptyStats(now: number = Date.now()): Stats {
  return { total: 0, counts: emptyCounts(), byCategory: {}, daily: {}, since: now };
}

const key = (d: FinalDecision): keyof DecisionCounts => d.toLowerCase() as keyof DecisionCounts;

function nonNegativeInt(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
}

function sanitizeCounts(raw: unknown): DecisionCounts {
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  return {
    allowed: nonNegativeInt(r['allowed']),
    blocked: nonNegativeInt(r['blocked']),
    unknown: nonNegativeInt(r['unknown']),
    error: nonNegativeInt(r['error']),
  };
}

export function sanitizeStats(raw: unknown): Stats {
  if (typeof raw !== 'object' || raw === null) return emptyStats();
  const r = raw as Record<string, unknown>;
  const byCategory: Record<string, number> = {};
  if (typeof r['byCategory'] === 'object' && r['byCategory'] !== null) {
    for (const [k, v] of Object.entries(r['byCategory'] as Record<string, unknown>)) {
      if (/^[a-z-]{1,40}$/.test(k)) byCategory[k] = nonNegativeInt(v);
    }
  }
  const daily: Record<string, DecisionCounts> = {};
  if (typeof r['daily'] === 'object' && r['daily'] !== null) {
    for (const [day, v] of Object.entries(r['daily'] as Record<string, unknown>)) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(day)) daily[day] = sanitizeCounts(v);
    }
  }
  return {
    total: nonNegativeInt(r['total']),
    counts: sanitizeCounts(r['counts']),
    byCategory,
    daily,
    since: nonNegativeInt(r['since']) || Date.now(),
  };
}

export interface CountChange {
  day: string;
  decision: FinalDecision;
  category: string;
  /** Present when this video was already counted today under another decision/category. */
  previous: { decision: FinalDecision; category: string } | null;
}

export function applyCountChange(stats: Stats, change: CountChange): Stats {
  const next = structuredClone(stats);
  const day = (next.daily[change.day] ??= emptyCounts());
  if (change.previous) {
    const pk = key(change.previous.decision);
    next.counts[pk] = Math.max(0, next.counts[pk] - 1);
    day[pk] = Math.max(0, day[pk] - 1);
    const prevCat = next.byCategory[change.previous.category] ?? 0;
    next.byCategory[change.previous.category] = Math.max(0, prevCat - 1);
  } else {
    next.total += 1;
  }
  const k = key(change.decision);
  next.counts[k] += 1;
  day[k] += 1;
  next.byCategory[change.category] = (next.byCategory[change.category] ?? 0) + 1;

  const days = Object.keys(next.daily).sort();
  if (days.length > LIMITS.statsDays) {
    const keep = new Set(days.slice(-LIMITS.statsDays));
    next.daily = Object.fromEntries(Object.entries(next.daily).filter(([day]) => keep.has(day)));
  }
  return next;
}

export async function loadStats(area: KeyValueArea): Promise<Stats> {
  try {
    const raw = await area.get(STORAGE_KEYS.stats);
    return sanitizeStats(raw[STORAGE_KEYS.stats]);
  } catch {
    return emptyStats();
  }
}

export async function saveStats(stats: Stats, area: KeyValueArea): Promise<void> {
  await area.set({ [STORAGE_KEYS.stats]: stats });
}
