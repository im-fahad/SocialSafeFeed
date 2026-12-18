import { describe, expect, it } from 'vitest';
import { emptyUsage, type UsageRecord } from '../../src/shared/limits';
import { buildWeeklyReport, percentChange, reportDays, usageByDay, type ProfileUsage } from '../../src/shared/report';
import type { DecisionCounts, FinalDecision, ReasonCode, Stats, VideoRecord } from '../../src/shared/types';
import { localDay } from '../../src/shared/utils/async';
import { emptyStats } from '../../src/storage/stats-storage';
import { NO_RISK, vid } from '../helpers';

/** Noon on Thursday 15 January 2026, local time. */
const NOW = new Date(2026, 0, 15, 12).getTime();
const dayOf = (offset: number): string => localDay(new Date(2026, 0, 15 + offset, 12).getTime());
const at = (offset: number): number => new Date(2026, 0, 15 + offset, 10).getTime();

const counts = (allowed: number, blocked = 0, unknown = 0, error = 0): DecisionCounts => ({ allowed, blocked, unknown, error });

function usage(today: number, shortsToday: number, history: Record<string, { seconds: number; shorts: number }> = {}): UsageRecord {
  return {
    ...emptyUsage(NOW),
    seconds: today,
    shortIds: Array.from({ length: shortsToday }, (_, i) => vid(i + 1)),
    history,
  };
}

function record(
  n: number,
  seenAt: number,
  decision: FinalDecision,
  opts: { category?: string | null; reason?: ReasonCode; channel?: string } = {},
): VideoRecord {
  return {
    videoId: vid(n),
    inputHash: 'h',
    title: `Video ${String(n)}`,
    channel: { name: opts.channel ?? `Channel ${String(n)}`, handle: null, id: null },
    isShort: false,
    result: {
      videoId: vid(n),
      category: (opts.category === undefined ? 'science' : opts.category) as VideoRecord['result']['category'],
      secondaryCategories: [],
      confidence: 0.9,
      risk: { ...NO_RISK },
      decision,
      reasonCode: opts.reason ?? (decision === 'ALLOWED' ? 'category-match' : 'no-category'),
      reason: 'r',
      signals: ['keyword'],
      matchedTerms: [],
      rulesVersion: 'v',
      classifiedAt: seenAt,
      transient: false,
    },
    thumbnail: null,
    ai: null,
    firstSeenAt: seenAt,
    lastSeenAt: seenAt,
    countedDay: localDay(seenAt),
    countedDecision: decision,
    countedCategory: 'science',
  };
}

const profile = (id: string, u: UsageRecord | null, active = false): ProfileUsage => ({ id, name: id, active, usage: u });

describe('report days', () => {
  it('lists the 7 days ending today, and the 7 before', () => {
    expect(reportDays(NOW)).toEqual([dayOf(-6), dayOf(-5), dayOf(-4), dayOf(-3), dayOf(-2), dayOf(-1), dayOf(0)]);
    expect(reportDays(NOW, 7, 7)).toEqual([dayOf(-13), dayOf(-12), dayOf(-11), dayOf(-10), dayOf(-9), dayOf(-8), dayOf(-7)]);
  });

  it('crosses month ends', () => {
    expect(reportDays(new Date(2026, 2, 2, 12).getTime(), 3)).toEqual(['2026-02-28', '2026-03-01', '2026-03-02']);
  });

  it('reads a usage record as days, the day in progress included', () => {
    expect(usageByDay(null, NOW)).toEqual({});
    expect(usageByDay(usage(120, 2, { [dayOf(-1)]: { seconds: 60, shorts: 1 } }), NOW)).toEqual({
      [dayOf(-1)]: { seconds: 60, shorts: 1 },
      [dayOf(0)]: { seconds: 120, shorts: 2 },
    });
    // A record left from yesterday (a profile not used today) is rolled into the history.
    const yesterday = { ...usage(300, 1), day: dayOf(-1) };
    expect(usageByDay(yesterday, NOW)[dayOf(-1)]).toEqual({ seconds: 300, shorts: 1 });
  });
});

describe('buildWeeklyReport', () => {
  const stats = (): Stats => ({
    ...emptyStats(),
    daily: {
      [dayOf(0)]: counts(10, 2, 1),
      [dayOf(-3)]: counts(4, 0, 0, 1),
      [dayOf(-6)]: counts(1),
      [dayOf(-7)]: counts(50, 50), // last week
      [dayOf(-20)]: counts(99),
    },
  });

  it('adds time and Shorts from every profile, per day and in total, against last week', () => {
    const report = buildWeeklyReport({
      now: NOW,
      stats: stats(),
      profiles: [
        profile('p1', usage(600, 3, { [dayOf(-1)]: { seconds: 1200, shorts: 0 }, [dayOf(-8)]: { seconds: 3000, shorts: 4 } }), true),
        profile('p2', { ...usage(0, 0, { [dayOf(-2)]: { seconds: 300, shorts: 2 } }), day: dayOf(-1), seconds: 60 }),
        profile('p3', null),
      ],
      records: [],
    });
    expect(report.days.map((d) => d.day)).toEqual(reportDays(NOW));
    expect(report.days.at(-1)).toEqual({ day: dayOf(0), seconds: 600, shorts: 3, shown: 10, hidden: 3 });
    expect(report.days.at(-2)).toEqual({ day: dayOf(-1), seconds: 1260, shorts: 0, shown: 0, hidden: 0 });
    expect(report.totals).toEqual({ seconds: 600 + 1260 + 300, shorts: 5, shown: 15, hidden: 4 });
    expect(report.previous).toEqual({ seconds: 3000, shorts: 4, shown: 50, hidden: 50 });
    expect(report.activeDays).toBe(3);
    expect(report.byProfile).toEqual([
      { id: 'p1', name: 'p1', active: true, seconds: 1800, shorts: 3 },
      { id: 'p2', name: 'p2', active: false, seconds: 360, shorts: 2 },
      { id: 'p3', name: 'p3', active: false, seconds: 0, shorts: 0 },
    ]);
  });

  it('sums topics, hidden reasons and channels from this week’s history only', () => {
    const records = [
      record(1, at(0), 'ALLOWED', { category: 'science', channel: 'Lab' }),
      record(2, at(-1), 'ALLOWED', { category: 'science', channel: 'Lab' }),
      record(3, at(-2), 'ALLOWED', { category: 'nature', channel: 'Wild' }),
      record(4, at(-2), 'ALLOWED', { category: null, channel: '' }),
      record(5, at(0), 'BLOCKED', { reason: 'risk', channel: 'Bad' }),
      record(6, at(-1), 'BLOCKED', { reason: 'risk', channel: 'Bad' }),
      record(7, at(-3), 'UNKNOWN', { reason: 'no-category', channel: 'Vague' }),
      record(8, at(-9), 'BLOCKED', { reason: 'risk', channel: 'Old' }), // last week: left out
    ];
    const report = buildWeeklyReport({ now: NOW, stats: emptyStats(), profiles: [], records });
    expect(report.history.videos).toBe(7);
    expect(report.history.shownByCategory).toEqual({ science: 2, nature: 1, none: 1 });
    expect(report.history.hiddenByReason).toEqual([
      { code: 'risk', count: 2 },
      { code: 'no-category', count: 1 },
    ]);
    expect(report.history.topShownChannels).toEqual([
      { name: 'Lab', count: 2 },
      { name: 'Wild', count: 1 },
    ]);
    expect(report.history.topHiddenChannels).toEqual([
      { name: 'Bad', count: 2 },
      { name: 'Vague', count: 1 },
    ]);
  });

  it('keeps the five channels with the most videos, ties by name', () => {
    const records = ['E', 'D', 'C', 'B', 'A', 'F'].map((name, i) => record(i + 1, at(0), 'ALLOWED', { channel: name }));
    records.push(record(20, at(0), 'ALLOWED', { channel: 'F' }));
    const report = buildWeeklyReport({ now: NOW, stats: emptyStats(), profiles: [], records });
    expect(report.history.topShownChannels.map((c) => c.name)).toEqual(['F', 'A', 'B', 'C', 'D']);
  });

  it('is empty, not broken, with nothing stored', () => {
    const report = buildWeeklyReport({ now: NOW, stats: emptyStats(), profiles: [profile('p1', null, true)], records: [] });
    expect(report.totals).toEqual({ seconds: 0, shorts: 0, shown: 0, hidden: 0 });
    expect(report.days).toHaveLength(7);
    expect(report.activeDays).toBe(0);
    expect(report.history.hiddenByReason).toEqual([]);
  });
});

describe('percentChange', () => {
  it('compares with last week only when last week had something', () => {
    expect(percentChange(150, 100)).toBe(50);
    expect(percentChange(50, 100)).toBe(-50);
    expect(percentChange(100, 100)).toBe(0);
    expect(percentChange(10, 0)).toBeNull();
  });
});
