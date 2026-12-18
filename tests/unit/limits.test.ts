import { describe, expect, it } from 'vitest';
import { UsageTracker } from '../../src/background/usage-tracker';
import { STORAGE_KEYS } from '../../src/shared/constants';
import {
  addShort,
  addTick,
  defaultLimits,
  emptyUsage,
  endExtraTime,
  grantExtraTime,
  inBedtime,
  limitState,
  minutesToTime,
  MAX_TICK_SECONDS,
  rollDay,
  sanitizeLimits,
  sanitizeUsage,
  shortBlocked,
  timeToMinutes,
  type UsageRecord,
} from '../../src/shared/limits';
import { sanitizeSettings } from '../../src/shared/settings';
import type { TimeLimits } from '../../src/shared/types';
import { memoryArea, vid } from '../helpers';

/** Local time on 15 January 2026 (local, so the tests do not depend on the time zone). */
const at = (hours: number, minutes = 0, day = 15): number => new Date(2026, 0, day, hours, minutes).getTime();

const limits = (overrides: Partial<TimeLimits> = {}): TimeLimits => ({ ...defaultLimits(), ...overrides });
const usage = (overrides: Partial<UsageRecord> = {}, now = at(12)): UsageRecord => ({ ...emptyUsage(now), ...overrides });

describe('sanitizeLimits', () => {
  it('defaults to no limits, with bedtime 21:00–07:00 off', () => {
    expect(sanitizeLimits(undefined)).toEqual({ dailyMinutes: 0, bedtime: { enabled: false, start: 21 * 60, end: 7 * 60 }, shortsPerDay: 0 });
  });

  it('keeps valid values and replaces invalid ones field by field', () => {
    expect(sanitizeLimits({ dailyMinutes: 90, bedtime: { enabled: true, start: 20 * 60, end: 6 * 60 + 30 }, shortsPerDay: 10 })).toEqual({
      dailyMinutes: 90,
      bedtime: { enabled: true, start: 1200, end: 390 },
      shortsPerDay: 10,
    });
    expect(
      sanitizeLimits({ dailyMinutes: -5, bedtime: { enabled: 'yes', start: 24 * 60, end: 1.5 }, shortsPerDay: Number.NaN }),
    ).toEqual(defaultLimits());
    expect(sanitizeLimits({ dailyMinutes: 24 * 60 + 1 }).dailyMinutes).toBe(0);
  });

  it('is part of the settings', () => {
    expect(sanitizeSettings({}).limits).toEqual(defaultLimits());
    expect(sanitizeSettings({ limits: { dailyMinutes: 60 } }).limits.dailyMinutes).toBe(60);
  });
});

describe('usage record', () => {
  it('starts from zero when the stored record is unreadable', () => {
    for (const raw of [undefined, null, 'x', [], { day: 'yesterday' }]) expect(sanitizeUsage(raw, at(12))).toEqual(emptyUsage(at(12)));
  });

  it('keeps clean fields and drops bad history entries and ids', () => {
    const clean = sanitizeUsage(
      {
        day: '2026-01-15',
        seconds: 120,
        shortIds: [vid(1), 5, 'x'.repeat(65), 'fb:123'],
        lastTickAt: at(11),
        overrideUntil: 0,
        history: { '2026-01-14': { seconds: 60, shorts: 2 }, bad: { seconds: 1 }, '2026-01-13': 'x' },
      },
      at(12),
    );
    expect(clean.seconds).toBe(120);
    expect(clean.shortIds).toEqual([vid(1), 'fb:123']);
    expect(clean.history).toEqual({ '2026-01-14': { seconds: 60, shorts: 2 } });
  });

  it('moves a finished day into the history and keeps only the last 14 days', () => {
    const history = Object.fromEntries(Array.from({ length: 14 }, (_, i) => [`2025-12-${String(i + 10).padStart(2, '0')}`, { seconds: 1, shorts: 0 }]));
    const yesterday = usage({ day: '2026-01-14', seconds: 600, shortIds: [vid(1), vid(2)], overrideUntil: at(23, 0, 14), history }, at(12, 0, 14));
    const today = rollDay(yesterday, at(8));
    expect(today.day).toBe('2026-01-15');
    expect(today.seconds).toBe(0);
    expect(today.shortIds).toEqual([]);
    expect(today.history['2026-01-14']).toEqual({ seconds: 600, shorts: 2 });
    expect(Object.keys(today.history)).toHaveLength(14);
    expect(today.history['2025-12-10']).toBeUndefined();
    expect(rollDay(today, at(9))).toBe(today);
  });

  it('caps a tick, and counts two tabs reporting the same seconds only once', () => {
    const first = addTick(usage({ lastTickAt: at(11) }), 15, at(12));
    expect(first.seconds).toBe(15);
    expect(addTick(first, 100, at(13)).seconds).toBe(15 + MAX_TICK_SECONDS);
    // A second tab reports 15 s one second later: only the gap (plus a second of slack) counts.
    expect(addTick(first, 15, at(12) + 1_000).seconds).toBe(17);
    expect(addTick(first, -3, at(13)).seconds).toBe(15);
  });

  it('counts each Short or reel once a day', () => {
    const once = addShort(usage(), vid(1), at(12));
    expect(addShort(once, vid(1), at(13)).shortIds).toEqual([vid(1)]);
    expect(addShort(once, 'fb:9', at(13)).shortIds).toEqual([vid(1), 'fb:9']);
  });

  it('adds extra time from now, or from the end of extra time already given', () => {
    const first = grantExtraTime(usage(), 30, at(12));
    expect(first.overrideUntil).toBe(at(12, 30));
    expect(grantExtraTime(first, 15, at(12, 10)).overrideUntil).toBe(at(12, 45));
    expect(grantExtraTime(usage({ overrideUntil: at(9) }), 60, at(12)).overrideUntil).toBe(at(13));
    expect(endExtraTime(first, at(12, 5)).overrideUntil).toBe(0);
  });
});

describe('bedtime', () => {
  it('handles a window that crosses midnight', () => {
    const night = { enabled: true, start: 21 * 60, end: 7 * 60 };
    expect(inBedtime(night, at(20, 59))).toBe(false);
    expect(inBedtime(night, at(21))).toBe(true);
    expect(inBedtime(night, at(2))).toBe(true);
    expect(inBedtime(night, at(6, 59))).toBe(true);
    expect(inBedtime(night, at(7))).toBe(false);
  });

  it('handles a window within one day, and is off when disabled or empty', () => {
    const nap = { enabled: true, start: 13 * 60, end: 15 * 60 };
    expect(inBedtime(nap, at(14))).toBe(true);
    expect(inBedtime(nap, at(16))).toBe(false);
    expect(inBedtime({ ...nap, enabled: false }, at(14))).toBe(false);
    expect(inBedtime({ enabled: true, start: 600, end: 600 }, at(10))).toBe(false);
  });
});

describe('limitState', () => {
  it('blocks nothing without limits', () => {
    expect(limitState(defaultLimits(), usage({ seconds: 99_999 }), at(23))).toMatchObject({ blocked: null, allowanceSeconds: null, shortsCap: null });
  });

  it('closes the site once the daily time is used, until midnight', () => {
    const daily = limits({ dailyMinutes: 30 });
    expect(limitState(daily, usage({ seconds: 1_799 }), at(12)).blocked).toBeNull();
    const state = limitState(daily, usage({ seconds: 1_800 }), at(12));
    expect(state).toMatchObject({ blocked: 'daily-limit', usedSeconds: 1_800, allowanceSeconds: 1_800 });
    expect(state.until).toBe(new Date(2026, 0, 16).getTime());
  });

  it('starts a new day with the time of the old one in the history', () => {
    const daily = limits({ dailyMinutes: 30 });
    const used = usage({ day: '2026-01-14', seconds: 5_000 }, at(20, 0, 14));
    expect(limitState(daily, used, at(8)).blocked).toBeNull();
  });

  it('closes the site at bedtime until it ends', () => {
    const night = limits({ bedtime: { enabled: true, start: 21 * 60, end: 7 * 60 } });
    expect(limitState(night, usage(), at(22))).toMatchObject({ blocked: 'bedtime', until: at(7, 0, 16) });
    expect(limitState(night, usage(), at(3))).toMatchObject({ blocked: 'bedtime', until: at(7) });
  });

  it('lets extra time pause every limit while it lasts', () => {
    const all = limits({ dailyMinutes: 15, shortsPerDay: 1, bedtime: { enabled: true, start: 0, end: 23 * 60 } });
    const used = usage({ seconds: 5_000, shortIds: [vid(1)], overrideUntil: at(12, 30) });
    expect(limitState(all, used, at(12))).toMatchObject({ blocked: null, shortsCapReached: false, extraUntil: at(12, 30) });
    expect(limitState(all, used, at(12, 30))).toMatchObject({ blocked: 'bedtime', shortsCapReached: true, extraUntil: null });
  });

  it('stops new Shorts at the cap but lets ones watched today play again', () => {
    const capped = limits({ shortsPerDay: 2 });
    const used = usage({ shortIds: [vid(1), vid(2)] });
    const state = limitState(capped, used, at(12));
    expect(state).toMatchObject({ blocked: null, shortsCapReached: true, shortsWatched: 2, shortsCap: 2 });
    expect(shortBlocked(state, used, vid(1))).toBe(false);
    expect(shortBlocked(state, used, vid(3))).toBe(true);
    expect(limitState(capped, usage({ shortIds: [vid(1)] }), at(12)).shortsCapReached).toBe(false);
  });
});

describe('time inputs', () => {
  it('converts between "HH:MM" and minutes after midnight', () => {
    expect(minutesToTime(7 * 60 + 5)).toBe('07:05');
    expect(minutesToTime(0)).toBe('00:00');
    expect(timeToMinutes('21:30')).toBe(1290);
    expect(timeToMinutes('24:00')).toBeNull();
    expect(timeToMinutes('12:60')).toBeNull();
    expect(timeToMinutes('7:00')).toBeNull();
  });
});

describe('UsageTracker', () => {
  it('queues writes so ticks from several tabs are not lost', async () => {
    const area = memoryArea();
    let now = at(12);
    const tracker = new UsageTracker(area, () => now);
    now = at(12, 1);
    await Promise.all([tracker.tick(10), tracker.shortViewed(vid(1)), tracker.shortViewed(vid(2)), tracker.shortViewed(vid(1))]);
    const stored = sanitizeUsage(area.data[STORAGE_KEYS.usage], now);
    expect(stored.seconds).toBe(10);
    expect(stored.shortIds).toEqual([vid(1), vid(2)]);
  });

  it('grants and ends extra time, and forgets everything on clear', async () => {
    const area = memoryArea();
    const now = at(12);
    const tracker = new UsageTracker(area, () => now);
    expect((await tracker.grant(15)).overrideUntil).toBe(at(12, 15));
    expect((await tracker.endExtraTime()).overrideUntil).toBe(0);
    await tracker.tick(20);
    expect((await tracker.clear()).seconds).toBe(0);
    expect((await tracker.read()).seconds).toBe(0);
  });

  it('keeps working after a failed write', async () => {
    const area = memoryArea();
    const tracker = new UsageTracker(area, () => at(12));
    area.fail = new Error('quota');
    await expect(tracker.tick(5)).rejects.toThrow('quota');
    area.fail = null;
    expect((await tracker.tick(5)).seconds).toBe(5);
  });
});
