/**
 * The weekly report: a summary of the last 7 days for a parent, built in the dashboard from what
 * is already stored on this computer (statistics, time used per profile, filtering history).
 * Nothing is sent anywhere. Pure functions, so the numbers can be tested.
 */
import { rollDay, type UsageDayTotals, type UsageRecord } from './limits';
import type { DecisionCounts, ReasonCode, Stats, VideoRecord } from './types';
import { localDay } from './utils/async';

export const REPORT_DAYS = 7;
const TOP_CHANNELS = 5;

export interface ReportDay {
  day: string;
  seconds: number;
  shorts: number;
  shown: number;
  hidden: number;
}

export interface ReportTotals {
  seconds: number;
  shorts: number;
  shown: number;
  hidden: number;
}

export interface ProfileUsage {
  id: string;
  /** Display name, already resolved ("Main profile" for the unnamed first one). */
  name: string;
  active: boolean;
  usage: UsageRecord | null;
}

export interface ProfileTotals {
  id: string;
  name: string;
  active: boolean;
  seconds: number;
  shorts: number;
}

export interface ChannelCount {
  name: string;
  count: number;
}

export interface ReasonCount {
  code: ReasonCode;
  count: number;
}

export interface WeeklyReport {
  /** Oldest first, ending today. */
  days: ReportDay[];
  totals: ReportTotals;
  /** The 7 days before, for comparison. Time comes from the 14 days of usage kept per profile. */
  previous: ReportTotals;
  /** Days of the week with any time counted. */
  activeDays: number;
  byProfile: ProfileTotals[];
  /** From the filtering history: distinct videos seen this week. */
  history: {
    videos: number;
    shownByCategory: Record<string, number>;
    hiddenByReason: ReasonCount[];
    topShownChannels: ChannelCount[];
    topHiddenChannels: ChannelCount[];
  };
}

/** Local days, oldest first: the `count` days ending `offset` days before the day of `now`. */
export function reportDays(now: number, count = REPORT_DAYS, offset = 0): string[] {
  const base = new Date(now);
  const out: string[] = [];
  for (let i = count - 1 + offset; i >= offset; i--) {
    out.push(localDay(new Date(base.getFullYear(), base.getMonth(), base.getDate() - i).getTime()));
  }
  return out;
}

/** Time and Shorts per day in one usage record: its history plus the day in progress. */
export function usageByDay(usage: UsageRecord | null, now: number): Record<string, UsageDayTotals> {
  if (!usage) return {};
  const rolled = rollDay(usage, now);
  return { ...rolled.history, [rolled.day]: { seconds: rolled.seconds, shorts: rolled.shortIds.length } };
}

const hiddenOf = (c: DecisionCounts | undefined): number => (c ? c.blocked + c.unknown + c.error : 0);

function sum(days: readonly string[], profiles: readonly Record<string, UsageDayTotals>[], stats: Stats): ReportTotals {
  const totals: ReportTotals = { seconds: 0, shorts: 0, shown: 0, hidden: 0 };
  for (const day of days) {
    for (const p of profiles) {
      totals.seconds += p[day]?.seconds ?? 0;
      totals.shorts += p[day]?.shorts ?? 0;
    }
    totals.shown += stats.daily[day]?.allowed ?? 0;
    totals.hidden += hiddenOf(stats.daily[day]);
  }
  return totals;
}

function topChannels(counts: Map<string, number>): ChannelCount[] {
  return [...counts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, TOP_CHANNELS);
}

/**
 * Builds the report. Time comes from every profile's usage; shown and hidden counts from the
 * statistics (all profiles together); categories, reasons and channels from the history records
 * last seen this week (as many as the history keeps).
 */
export function buildWeeklyReport(input: {
  now: number;
  stats: Stats;
  profiles: readonly ProfileUsage[];
  records: readonly VideoRecord[];
}): WeeklyReport {
  const { now, stats, profiles, records } = input;
  const days = reportDays(now);
  const earlier = reportDays(now, REPORT_DAYS, REPORT_DAYS);
  const perProfile = profiles.map((p) => usageByDay(p.usage, now));

  const rows = days.map((day): ReportDay => {
    let seconds = 0;
    let shorts = 0;
    for (const p of perProfile) {
      seconds += p[day]?.seconds ?? 0;
      shorts += p[day]?.shorts ?? 0;
    }
    return { day, seconds, shorts, shown: stats.daily[day]?.allowed ?? 0, hidden: hiddenOf(stats.daily[day]) };
  });

  const byProfile = profiles.map((p, i): ProfileTotals => {
    const usage = perProfile[i] ?? {};
    return {
      id: p.id,
      name: p.name,
      active: p.active,
      seconds: days.reduce((s, day) => s + (usage[day]?.seconds ?? 0), 0),
      shorts: days.reduce((s, day) => s + (usage[day]?.shorts ?? 0), 0),
    };
  });

  const week = new Set(days);
  const shownByCategory: Record<string, number> = {};
  const reasons = new Map<ReasonCode, ReasonCount>();
  const shownChannels = new Map<string, number>();
  const hiddenChannels = new Map<string, number>();
  let videos = 0;
  for (const record of records) {
    if (!week.has(localDay(record.lastSeenAt))) continue;
    videos++;
    const channel = record.channel.name.trim();
    if (record.result.decision === 'ALLOWED') {
      const category = record.result.category ?? 'none';
      shownByCategory[category] = (shownByCategory[category] ?? 0) + 1;
      if (channel) shownChannels.set(channel, (shownChannels.get(channel) ?? 0) + 1);
    } else {
      const code = record.result.reasonCode;
      const entry = reasons.get(code);
      if (entry) entry.count++;
      else reasons.set(code, { code, count: 1 });
      if (channel) hiddenChannels.set(channel, (hiddenChannels.get(channel) ?? 0) + 1);
    }
  }

  return {
    days: rows,
    totals: sum(days, perProfile, stats),
    previous: sum(earlier, perProfile, stats),
    activeDays: rows.filter((r) => r.seconds > 0).length,
    byProfile,
    history: {
      videos,
      shownByCategory,
      hiddenByReason: [...reasons.values()].sort((a, b) => b.count - a.count || a.code.localeCompare(b.code)),
      topShownChannels: topChannels(shownChannels),
      topHiddenChannels: topChannels(hiddenChannels),
    },
  };
}

/** Change from the week before as a whole percentage, or null when there is nothing to compare. */
export function percentChange(current: number, previous: number): number | null {
  if (previous <= 0) return null;
  return Math.round(((current - previous) / previous) * 100);
}
