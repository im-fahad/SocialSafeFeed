/**
 * Daily time limits, bedtime and the Shorts/reels cap: the usage record and the pure rules.
 *
 * The service worker is the only writer of the usage record (chrome.storage.local, `ysf.usage`).
 * Content scripts read it with the settings and call limitState() to decide what to block, so
 * every tab reaches the same answer without asking the service worker.
 */
import { LIMITS } from './constants';
import type { Bedtime, TimeLimits } from './types';
import { localDay } from './utils/async';

export interface UsageDayTotals {
  /** Seconds of counted time. */
  seconds: number;
  /** Distinct Shorts and reels watched. */
  shorts: number;
}

export interface UsageRecord {
  /** Local day (YYYY-MM-DD) the fields below belong to. */
  day: string;
  seconds: number;
  /** Shorts and reels watched today, by item id, so watching one again does not count twice. */
  shortIds: string[];
  /** When time was last counted, so ticks from two tabs at once are not counted twice. */
  lastTickAt: number;
  /** A parent allowed more time until then (ms); limits do not apply before it. */
  overrideUntil: number;
  /** Totals of earlier days, for the weekly report. Only the last LIMITS.usageDays are kept. */
  history: Record<string, UsageDayTotals>;
}

export const LIMIT_OPTIONS = {
  dailyMinutes: [0, 15, 30, 45, 60, 90, 120, 180, 240],
  shortsPerDay: [0, 5, 10, 20, 30, 50],
  extraMinutes: [15, 30, 60],
} as const;

export type ExtraMinutes = (typeof LIMIT_OPTIONS.extraMinutes)[number];

/** Longest time one tick may add; a tab reports every 15 seconds. */
export const MAX_TICK_SECONDS = 30;
const MAX_SHORT_IDS = 1_000;
const MINUTES_PER_DAY = 24 * 60;
const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;

export function defaultLimits(): TimeLimits {
  return { dailyMinutes: 0, bedtime: { enabled: false, start: 21 * 60, end: 7 * 60 }, shortsPerDay: 0 };
}

export function emptyUsage(now: number): UsageRecord {
  return { day: localDay(now), seconds: 0, shortIds: [], lastTickAt: 0, overrideUntil: 0, history: {} };
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const count = (v: unknown, max: number): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.min(v, max) : 0);
const minuteOfDay = (v: unknown, fallback: number): number =>
  typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < MINUTES_PER_DAY ? v : fallback;

export function sanitizeLimits(raw: unknown): TimeLimits {
  const d = defaultLimits();
  if (!isRecord(raw)) return d;
  const bedtime = isRecord(raw['bedtime']) ? raw['bedtime'] : {};
  const daily = raw['dailyMinutes'];
  const shorts = raw['shortsPerDay'];
  return {
    dailyMinutes: typeof daily === 'number' && Number.isInteger(daily) && daily >= 0 && daily <= 24 * 60 ? daily : d.dailyMinutes,
    bedtime: {
      enabled: bedtime['enabled'] === true,
      start: minuteOfDay(bedtime['start'], d.bedtime.start),
      end: minuteOfDay(bedtime['end'], d.bedtime.end),
    },
    shortsPerDay: typeof shorts === 'number' && Number.isInteger(shorts) && shorts >= 0 && shorts <= 1_000 ? shorts : d.shortsPerDay,
  };
}

/** Stored usage, checked field by field; anything unreadable starts again from zero. */
export function sanitizeUsage(raw: unknown, now: number): UsageRecord {
  const empty = emptyUsage(now);
  if (!isRecord(raw) || typeof raw['day'] !== 'string' || !DAY_KEY.test(raw['day'])) return empty;
  const history: Record<string, UsageDayTotals> = {};
  if (isRecord(raw['history'])) {
    for (const [day, totals] of Object.entries(raw['history'])) {
      if (!DAY_KEY.test(day) || !isRecord(totals)) continue;
      history[day] = { seconds: count(totals['seconds'], 86_400), shorts: Math.floor(count(totals['shorts'], 100_000)) };
    }
  }
  const ids = Array.isArray(raw['shortIds']) ? raw['shortIds'].filter((id): id is string => typeof id === 'string' && id.length <= 64) : [];
  return rollDay(
    {
      day: raw['day'],
      seconds: count(raw['seconds'], 86_400),
      shortIds: ids.slice(-MAX_SHORT_IDS),
      lastTickAt: count(raw['lastTickAt'], Number.MAX_SAFE_INTEGER),
      overrideUntil: count(raw['overrideUntil'], Number.MAX_SAFE_INTEGER),
      history,
    },
    now,
  );
}

/** Keeps only the newest `LIMITS.usageDays` days of history. */
function trimHistory(history: Record<string, UsageDayTotals>): Record<string, UsageDayTotals> {
  const days = Object.keys(history).sort().slice(-LIMITS.usageDays);
  return Object.fromEntries(days.map((day) => [day, history[day] ?? { seconds: 0, shorts: 0 }]));
}

/** Moves a finished day into the history and starts today from zero. */
export function rollDay(usage: UsageRecord, now: number): UsageRecord {
  const today = localDay(now);
  if (usage.day === today) return usage;
  const history = { ...usage.history };
  if (usage.seconds > 0 || usage.shortIds.length > 0) {
    history[usage.day] = { seconds: Math.round(usage.seconds), shorts: usage.shortIds.length };
  }
  return { ...emptyUsage(now), lastTickAt: usage.lastTickAt, overrideUntil: usage.overrideUntil, history: trimHistory(history) };
}

/**
 * Adds counted time. Each tab reports what it counted since its last report; the time since the
 * last report from any tab caps it, so two tabs open at once add their overlap only once.
 */
export function addTick(usage: UsageRecord, seconds: number, now: number): UsageRecord {
  const current = rollDay(usage, now);
  const sinceLast = Math.max(0, (now - current.lastTickAt) / 1000) + 1;
  const added = Math.min(Math.max(0, seconds), MAX_TICK_SECONDS, sinceLast);
  return { ...current, seconds: current.seconds + added, lastTickAt: now };
}

export function addShort(usage: UsageRecord, id: string, now: number): UsageRecord {
  const current = rollDay(usage, now);
  if (current.shortIds.includes(id)) return current;
  return { ...current, shortIds: [...current.shortIds, id].slice(-MAX_SHORT_IDS) };
}

/** A parent's extra time, counted from now or from the end of extra time already given. */
export function grantExtraTime(usage: UsageRecord, minutes: ExtraMinutes, now: number): UsageRecord {
  const current = rollDay(usage, now);
  return { ...current, overrideUntil: Math.max(now, current.overrideUntil) + minutes * 60_000 };
}

export function endExtraTime(usage: UsageRecord, now: number): UsageRecord {
  return { ...rollDay(usage, now), overrideUntil: 0 };
}

/** Minutes since local midnight. */
function minutesOf(now: number): number {
  const d = new Date(now);
  return d.getHours() * 60 + d.getMinutes();
}

/** The next local time `minute` (after midnight) strictly later than now. */
function nextAt(now: number, minute: number): number {
  const d = new Date(now);
  d.setHours(Math.floor(minute / 60), minute % 60, 0, 0);
  if (d.getTime() <= now) d.setDate(d.getDate() + 1);
  return d.getTime();
}

export function inBedtime(bedtime: Bedtime, now: number): boolean {
  if (!bedtime.enabled || bedtime.start === bedtime.end) return false;
  const m = minutesOf(now);
  return bedtime.start < bedtime.end ? m >= bedtime.start && m < bedtime.end : m >= bedtime.start || m < bedtime.end;
}

export interface LimitState {
  /** What blocks the site right now, if anything. */
  blocked: 'bedtime' | 'daily-limit' | null;
  /** When the block ends on its own (ms): the end of bedtime, or midnight. */
  until: number | null;
  usedSeconds: number;
  /** The day's allowance in seconds, or null without a daily limit. */
  allowanceSeconds: number | null;
  shortsWatched: number;
  shortsCap: number | null;
  /** No new Shorts or reels today (ones already watched today may be watched again). */
  shortsCapReached: boolean;
  /** Extra time a parent gave, while it lasts (ms). */
  extraUntil: number | null;
}

export function limitState(limits: TimeLimits, raw: UsageRecord, now: number): LimitState {
  const usage = rollDay(raw, now);
  const extraUntil = usage.overrideUntil > now ? usage.overrideUntil : null;
  const allowanceSeconds = limits.dailyMinutes > 0 ? limits.dailyMinutes * 60 : null;
  const shortsCap = limits.shortsPerDay > 0 ? limits.shortsPerDay : null;
  const base = {
    usedSeconds: usage.seconds,
    allowanceSeconds,
    shortsWatched: usage.shortIds.length,
    shortsCap,
    extraUntil,
  };
  if (extraUntil !== null) return { ...base, blocked: null, until: null, shortsCapReached: false };
  const shortsCapReached = shortsCap !== null && usage.shortIds.length >= shortsCap;
  if (inBedtime(limits.bedtime, now)) return { ...base, blocked: 'bedtime', until: nextAt(now, limits.bedtime.end), shortsCapReached };
  if (allowanceSeconds !== null && usage.seconds >= allowanceSeconds) {
    return { ...base, blocked: 'daily-limit', until: nextAt(now, 0), shortsCapReached };
  }
  return { ...base, blocked: null, until: null, shortsCapReached };
}

/** True when a new Short or reel may not start: the cap is reached and this one was not watched today. */
export function shortBlocked(state: LimitState, usage: UsageRecord, id: string): boolean {
  return state.shortsCapReached && !usage.shortIds.includes(id);
}

/** "21:00" ↔ minutes after midnight, for time inputs. */
export function minutesToTime(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

export function timeToMinutes(value: string): number | null {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const minutes = Number(match[1]) * 60 + Number(match[2]);
  return Number(match[2]) < 60 && minutes < MINUTES_PER_DAY ? minutes : null;
}
