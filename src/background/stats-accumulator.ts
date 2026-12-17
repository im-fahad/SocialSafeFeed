/**
 * Holds the aggregate counters in memory and writes them to storage at most once per
 * second. The service worker is the only writer, so there are no lost updates between
 * contexts; the popup and dashboard only read.
 */
import { applyCountChange, emptyStats, loadStats, saveStats, type CountChange } from '../storage/stats-storage';
import type { KeyValueArea } from '../storage/settings-storage';
import type { Stats } from '../shared/types';

const FLUSH_DELAY_MS = 1_000;

export interface StatsRecorder {
  record(change: CountChange): void;
  reset(): Promise<void>;
  flush(): Promise<void>;
}

export class StatsAccumulator implements StatsRecorder {
  private stats: Stats | null = null;
  private loading: Promise<Stats> | null = null;
  private pending: CountChange[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly area: KeyValueArea,
    private readonly now: () => number = Date.now,
  ) {}

  private async current(): Promise<Stats> {
    if (this.stats) return this.stats;
    this.loading ??= loadStats(this.area);
    this.stats = await this.loading;
    this.loading = null;
    return this.stats;
  }

  record(change: CountChange): void {
    this.pending.push(change);
    this.timer ??= setTimeout(() => {
      this.timer = null;
      void this.flush().catch((error: unknown) => console.warn('[YouTube Safe Feed] Could not save stats', error));
    }, FLUSH_DELAY_MS);
  }

  async flush(): Promise<void> {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.pending.length === 0) return;
    let stats = await this.current();
    const changes = this.pending;
    this.pending = [];
    for (const change of changes) stats = applyCountChange(stats, change);
    this.stats = stats;
    await saveStats(stats, this.area);
  }

  async reset(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.pending = [];
    this.stats = emptyStats(this.now());
    await saveStats(this.stats, this.area);
  }
}
