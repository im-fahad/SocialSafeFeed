/**
 * Watches YouTube's single-page app for new and recycled items.
 *
 * - The MutationObserver callback runs as a microtask before the browser paints, so the
 *   synchronous recycle check there withdraws a decision before a recycled element can show
 *   a different video.
 * - Full extraction and classification run in a debounced scan (40 ms, at most 200 ms late).
 * - Our own attribute writes (data-ysf*) are not observed, so there is no feedback loop.
 * - An integrity sweep every 2.5 s catches anything a mutation burst might have missed.
 */
import { CONTENT_TIMING } from '../shared/constants';
import type { FeedFilter } from './feed-filter';
import { ITEM_SELECTOR } from './selectors';
import { collectItems, outermostItem } from './video-extractor';

export interface ObserverHooks {
  /** ytd-watch-flexy's video-id attribute changed (synchronous, before paint). */
  onWatchVideoChanged(): void;
  /** In-app navigation started or finished. */
  onNavigate(phase: 'start' | 'finish'): void;
  /** Periodic tick (integrity sweep). */
  onTick(): void;
}

export class YouTubeObserver {
  private observer: MutationObserver | null = null;
  private readonly dirty = new Set<Element>();
  private scanTimer: ReturnType<typeof setTimeout> | null = null;
  private scanDeadline = 0;
  private sweepTimer: ReturnType<typeof setInterval> | null = null;
  private fullScanPending = true;

  constructor(
    private readonly filter: FeedFilter,
    private readonly hooks: ObserverHooks,
    private readonly doc: Document = document,
  ) {}

  start(): void {
    if (this.observer) return;
    this.observer = new MutationObserver((records) => this.onMutations(records));
    this.observer.observe(this.doc.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['href', 'video-id'],
    });
    for (const type of ['yt-navigate-start'] as const) {
      this.doc.addEventListener(type, () => this.hooks.onNavigate('start'));
    }
    for (const type of ['yt-navigate-finish', 'yt-page-data-updated'] as const) {
      this.doc.addEventListener(type, () => {
        this.filter.invalidatePageContext();
        this.hooks.onNavigate('finish');
        this.requestFullScan();
      });
    }
    this.doc.defaultView?.addEventListener('popstate', () => {
      this.filter.invalidatePageContext();
      this.hooks.onNavigate('finish');
      this.requestFullScan();
    });
    this.sweepTimer = setInterval(() => {
      this.filter.sweep();
      this.hooks.onTick();
    }, CONTENT_TIMING.integritySweepMs);
    this.requestFullScan();
  }

  stop(): void {
    this.observer?.disconnect();
    this.observer = null;
    if (this.scanTimer) clearTimeout(this.scanTimer);
    if (this.sweepTimer) clearInterval(this.sweepTimer);
    this.scanTimer = null;
    this.sweepTimer = null;
  }

  /** Re-examines every item on the page (after settings change or navigation). */
  requestFullScan(): void {
    this.fullScanPending = true;
    this.scheduleScan();
  }

  private onMutations(records: MutationRecord[]): void {
    const targets = new Set<Node>();
    let sawAdditions = false;
    for (const record of records) {
      if (record.type === 'attributes') {
        const el = record.target as Element;
        if (record.attributeName === 'video-id' && el.localName === 'ytd-watch-flexy') this.hooks.onWatchVideoChanged();
        targets.add(el);
      } else if (record.addedNodes.length > 0) {
        sawAdditions = true;
        targets.add(record.target);
      }
    }
    for (const node of targets) {
      const item = outermostItem(node);
      if (!item) continue;
      // Recycled element now showing a different video: hide it right now, before paint.
      this.filter.syncCheck(item);
      this.dirty.add(item);
    }
    if (sawAdditions || this.dirty.size > 0) this.scheduleScan();
  }

  private scheduleScan(): void {
    const now = Date.now();
    if (!this.scanTimer) this.scanDeadline = now + CONTENT_TIMING.scanMaxWaitMs;
    else clearTimeout(this.scanTimer);
    const delay = Math.max(0, Math.min(CONTENT_TIMING.scanDebounceMs, this.scanDeadline - now));
    this.scanTimer = setTimeout(() => {
      this.scanTimer = null;
      this.scan();
    }, delay);
  }

  private scan(): void {
    if (!this.filter.isEnabled) {
      this.dirty.clear();
      return;
    }
    const full = this.fullScanPending;
    this.fullScanPending = false;
    const items = collectItems(this.doc, !full);
    for (const el of items) this.filter.process(el);
    for (const el of this.dirty) {
      if (el.isConnected && el.matches(ITEM_SELECTOR)) this.filter.process(el);
    }
    this.dirty.clear();
  }
}
