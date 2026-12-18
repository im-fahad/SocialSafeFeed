/**
 * The only writer of the usage record (time and Shorts counted today, extra time, earlier days).
 * Writes are queued so that ticks from several tabs never overwrite each other.
 */
import { STORAGE_KEYS } from '../shared/constants';
import {
  addShort,
  addTick,
  emptyUsage,
  endExtraTime,
  grantExtraTime,
  sanitizeUsage,
  type ExtraMinutes,
  type UsageRecord,
} from '../shared/limits';
import type { KeyValueArea } from '../storage/settings-storage';

export class UsageTracker {
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly area: KeyValueArea,
    private readonly now: () => number = Date.now,
  ) {}

  read(): Promise<UsageRecord> {
    return this.area.get(STORAGE_KEYS.usage).then((raw) => sanitizeUsage(raw[STORAGE_KEYS.usage], this.now()));
  }

  tick(seconds: number): Promise<UsageRecord> {
    return this.update((usage, now) => addTick(usage, seconds, now));
  }

  shortViewed(id: string): Promise<UsageRecord> {
    return this.update((usage, now) => addShort(usage, id, now));
  }

  grant(minutes: ExtraMinutes): Promise<UsageRecord> {
    return this.update((usage, now) => grantExtraTime(usage, minutes, now));
  }

  endExtraTime(): Promise<UsageRecord> {
    return this.update((usage, now) => endExtraTime(usage, now));
  }

  /** Forgets all counted time and Shorts (part of "Delete all data"). */
  clear(): Promise<UsageRecord> {
    return this.update((_usage, now) => emptyUsage(now));
  }

  /**
   * Runs work that reads and writes the usage record itself (switching profiles) between queued
   * updates, so no tick lands in the wrong profile.
   */
  exclusive<T>(work: () => Promise<T>): Promise<T> {
    const run = this.queue.then(work);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private update(mutate: (usage: UsageRecord, now: number) => UsageRecord): Promise<UsageRecord> {
    const run = this.queue.then(async () => {
      const now = this.now();
      const next = mutate(sanitizeUsage((await this.area.get(STORAGE_KEYS.usage))[STORAGE_KEYS.usage], now), now);
      await this.area.set({ [STORAGE_KEYS.usage]: next });
      return next;
    });
    this.queue = run.catch(() => undefined);
    return run;
  }
}
