/**
 * Per-item filtering for feeds, search, sidebars and shelves.
 *
 * Each outermost item carries data-ysf = pending | allowed | blocked | unknown | error.
 * The stylesheet hides everything that is not "allowed", so this class only ever has to
 * *grant* visibility, never race to remove it. Items are sent to the service worker in small
 * batches, visible ones first. Errors and timeouts leave the item hidden and are retried a
 * couple of times with backoff.
 */
import { CONTENT_TIMING, LIMITS } from '../shared/constants';
import type { DecisionSummary, FinalDecision, PageStats, VideoMetadata } from '../shared/types';
import { LruMap } from '../shared/utils/async';
import { metadataHash } from '../shared/utils/youtube';
import { STATE_ATTR, VIDEO_ATTR } from './css';
import { ExtensionGoneError } from './messaging';
import { youtubeItems } from './video-extractor';

export type ItemKind = 'video' | 'unsupported' | 'incomplete';

export interface Extraction {
  kind: ItemKind;
  meta: VideoMetadata | null;
}

/** How one site's items are read. */
export interface ItemAdapter {
  /**
   * Metadata of an item element.
   * - "unsupported": not a single video (playlist, channel card, post) → hidden.
   * - "incomplete": not hydrated yet (no video id) → stays pending; re-checked later.
   */
  extract(el: Element): Extraction;
  /** The video the element shows right now, read straight from its markup (recycle check). */
  idOf(el: Element): string | null;
  /** In-app navigation happened: drop anything cached about the page. */
  invalidate?(): void;
}

export type DomState = 'pending' | 'allowed' | 'blocked' | 'unknown' | 'error';

const STATE_FOR: Readonly<Record<FinalDecision, DomState>> = {
  ALLOWED: 'allowed',
  BLOCKED: 'blocked',
  UNKNOWN: 'unknown',
  ERROR: 'error',
};

export function getState(el: Element): DomState | null {
  return el.getAttribute(STATE_ATTR) as DomState | null;
}

function setState(el: Element, state: DomState): void {
  if (el.getAttribute(STATE_ATTR) !== state) el.setAttribute(STATE_ATTR, state);
}

export interface FeedFilterDeps {
  classify(items: VideoMetadata[], rulesVersion: string): Promise<{ rulesVersion: string; decisions: DecisionSummary[] }>;
  /** The service worker answered under different rules: reload settings from storage. */
  onRulesMismatch(): void;
  onExtensionGone(): void;
  onStatsChanged(): void;
  /** The site's items; YouTube when omitted. */
  items?: ItemAdapter;
  root?: Document;
  now?: () => number;
}

interface Tracked {
  key: string | null;
  firstSeenAt: number;
  retries: number;
  retryTimer: ReturnType<typeof setTimeout> | null;
  recheckTimer: ReturnType<typeof setTimeout> | null;
}

interface Waiting {
  meta: VideoMetadata;
  elements: Set<Element>;
}

export class FeedFilter {
  private rulesVersion = '';
  private generation = 0;
  private enabled = false;
  private readonly cache = new LruMap<string, DecisionSummary>(LIMITS.contentCacheSize);
  private readonly tracked = new WeakMap<Element, Tracked>();
  private readonly waiting = new Map<string, Waiting>();
  private readonly queue = new Set<string>();
  private readonly priority = new Set<string>();
  private readonly visible = new WeakSet<Element>();
  private inflight = 0;
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private flushDueAt = 0;
  private readonly io: IntersectionObserver | null;
  private readonly doc: Document;
  private readonly items: ItemAdapter;
  private readonly now: () => number;
  batchTimeoutMs = 15_000;

  constructor(private readonly deps: FeedFilterDeps) {
    this.doc = deps.root ?? document;
    this.items = deps.items ?? youtubeItems(this.doc);
    this.now = deps.now ?? Date.now;
    this.io =
      typeof IntersectionObserver === 'function'
        ? new IntersectionObserver((entries) => this.onIntersect(entries), { rootMargin: '600px 0px' })
        : null;
  }

  // ------------------------------------------------------------ configuration

  /** Applies new rules. Every decision made under the old rules is withdrawn. */
  configure(options: { enabled: boolean; rulesVersion: string; batchTimeoutMs: number }): void {
    this.batchTimeoutMs = options.batchTimeoutMs;
    const rulesChanged = options.rulesVersion !== this.rulesVersion;
    const enabledChanged = options.enabled !== this.enabled;
    this.enabled = options.enabled;
    this.rulesVersion = options.rulesVersion;
    if (!rulesChanged && !enabledChanged) return;
    this.generation++;
    this.cache.clear();
    this.waiting.clear();
    this.queue.clear();
    this.priority.clear();
    for (const el of this.doc.querySelectorAll(`[${STATE_ATTR}]`)) {
      setState(el, 'pending');
      const t = this.tracked.get(el);
      if (t) {
        t.key = null;
        t.retries = 0;
        if (t.retryTimer) clearTimeout(t.retryTimer);
        t.retryTimer = null;
      }
    }
  }

  get isEnabled(): boolean {
    return this.enabled;
  }

  invalidatePageContext(): void {
    this.items.invalidate?.();
  }

  // ------------------------------------------------------------ processing

  /**
   * Synchronous check used from the MutationObserver callback (runs before paint): if an
   * already-decided item now shows a different video (YouTube recycles elements), withdraw
   * its decision immediately.
   */
  syncCheck(el: Element): boolean {
    const vid = el.getAttribute(VIDEO_ATTR);
    if (!vid || getState(el) === 'pending') return false;
    if (this.items.idOf(el) === vid) return false;
    setState(el, 'pending');
    el.removeAttribute(VIDEO_ATTR);
    const t = this.tracked.get(el);
    if (t) t.key = null;
    return true;
  }

  /**
   * The element is no longer an item (Facebook cards come and go with the markup): drop its
   * state, and make sure a decision still on its way can never be applied to it.
   */
  forget(el: Element): void {
    const t = this.tracked.get(el);
    if (t) {
      if (t.retryTimer) clearTimeout(t.retryTimer);
      if (t.recheckTimer) clearTimeout(t.recheckTimer);
      this.tracked.delete(el);
    }
    this.io?.unobserve(el);
    el.removeAttribute(STATE_ATTR);
    el.removeAttribute(VIDEO_ATTR);
  }

  process(el: Element): void {
    if (!this.enabled || !el.isConnected) return;
    let t = this.tracked.get(el);
    if (!t) {
      t = { key: null, firstSeenAt: this.now(), retries: 0, retryTimer: null, recheckTimer: null };
      this.tracked.set(el, t);
    }
    const extraction = this.items.extract(el);

    if (extraction.kind === 'unsupported') {
      t.key = 'unsupported';
      el.removeAttribute(VIDEO_ATTR);
      setState(el, 'unknown');
      return;
    }
    if (extraction.kind === 'incomplete' || !extraction.meta) {
      // Not hydrated yet. Stay hidden; mutations or the integrity sweep will bring it back.
      t.key = null;
      el.removeAttribute(VIDEO_ATTR);
      setState(el, 'pending');
      return;
    }

    const meta = extraction.meta;
    if (!meta.title && this.now() - t.firstSeenAt < CONTENT_TIMING.titleWaitMs) {
      // The id often arrives before the title; give the title a moment before classifying.
      setState(el, 'pending');
      el.setAttribute(VIDEO_ATTR, meta.videoId);
      t.recheckTimer ??= setTimeout(() => {
        t.recheckTimer = null;
        this.process(el);
      }, CONTENT_TIMING.titleWaitMs);
      return;
    }

    const key = `${meta.videoId}|${metadataHash(meta)}`;
    const state = getState(el);
    if (t.key === key && state !== null && state !== 'pending' && el.getAttribute(VIDEO_ATTR) === meta.videoId) return;

    t.key = key;
    el.setAttribute(VIDEO_ATTR, meta.videoId);
    const cached = this.cache.get(key);
    if (cached) {
      this.apply(el, cached);
      return;
    }
    setState(el, 'pending');
    this.enqueue(key, meta, el);
  }

  private apply(el: Element, decision: DecisionSummary): void {
    this.io?.unobserve(el);
    setState(el, STATE_FOR[decision.decision]);
    if (decision.decision === 'ERROR') this.scheduleRetry(el);
    this.deps.onStatsChanged();
  }

  private scheduleRetry(el: Element): void {
    const t = this.tracked.get(el);
    if (!t || t.retryTimer) return;
    const delay = CONTENT_TIMING.retryDelaysMs[t.retries];
    if (delay === undefined) return; // give up: the item stays hidden
    t.retries++;
    t.retryTimer = setTimeout(() => {
      t.retryTimer = null;
      t.key = null;
      this.process(el);
    }, delay);
  }

  // ------------------------------------------------------------ batching

  private enqueue(key: string, meta: VideoMetadata, el: Element): void {
    let w = this.waiting.get(key);
    if (!w) {
      w = { meta, elements: new Set() };
      this.waiting.set(key, w);
      this.queue.add(key);
    }
    w.elements.add(el);
    if (!this.io || this.visible.has(el)) this.priority.add(key);
    this.io?.observe(el);
    this.scheduleFlush();
  }

  private onIntersect(entries: IntersectionObserverEntry[]): void {
    let promoted = false;
    for (const entry of entries) {
      if (!entry.isIntersecting) {
        this.visible.delete(entry.target);
        continue;
      }
      this.visible.add(entry.target);
      const key = this.tracked.get(entry.target)?.key;
      if (key && this.queue.has(key)) {
        this.priority.add(key);
        promoted = true;
      }
    }
    if (promoted) this.scheduleFlush();
  }

  private scheduleFlush(): void {
    const delay = this.priority.size > 0 ? CONTENT_TIMING.flushDelayMs : CONTENT_TIMING.lowPriorityDelayMs;
    const due = this.now() + delay;
    if (this.flushTimer) {
      if (due >= this.flushDueAt) return;
      clearTimeout(this.flushTimer);
    }
    this.flushDueAt = due;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      this.flush();
    }, delay);
  }

  /** Sends queued items, visible first, without putting the same video twice in one batch. */
  flush(): void {
    while (this.inflight < CONTENT_TIMING.maxInflightBatches && this.queue.size > 0) {
      const batch: string[] = [];
      const ids = new Set<string>();
      const pick = (source: Iterable<string>): void => {
        for (const key of source) {
          if (batch.length >= LIMITS.batchSize) return;
          const w = this.waiting.get(key);
          if (!w || !this.queue.has(key) || ids.has(w.meta.videoId)) continue;
          ids.add(w.meta.videoId);
          batch.push(key);
        }
      };
      pick(this.priority);
      pick(this.queue);
      if (batch.length === 0) break;
      for (const key of batch) {
        this.queue.delete(key);
        this.priority.delete(key);
      }
      this.inflight++;
      void this.send(batch).finally(() => {
        this.inflight--;
        if (this.queue.size > 0) this.scheduleFlush();
      });
    }
  }

  private async send(keys: string[]): Promise<void> {
    const generation = this.generation;
    const rulesVersion = this.rulesVersion;
    const metas = keys.map((k) => this.waiting.get(k)?.meta).filter((m): m is VideoMetadata => m !== undefined);
    let decisions = new Map<string, DecisionSummary>();
    let responseVersion = rulesVersion;
    try {
      const response = await withTimeout(this.deps.classify(metas, rulesVersion), this.batchTimeoutMs);
      responseVersion = response.rulesVersion;
      decisions = new Map(response.decisions.map((d) => [d.videoId, d]));
    } catch (error) {
      if (error instanceof ExtensionGoneError) this.deps.onExtensionGone();
    }
    if (generation !== this.generation) return; // rules changed meanwhile; items were re-queued
    if (responseVersion !== rulesVersion) this.deps.onRulesMismatch();

    for (const key of keys) {
      const w = this.waiting.get(key);
      this.waiting.delete(key);
      if (!w) continue;
      const decision = decisions.get(w.meta.videoId) ?? errorSummary(w.meta.videoId);
      if (decision.decision !== 'ERROR' && responseVersion === rulesVersion) this.cache.set(key, decision);
      for (const el of w.elements) {
        if (el.isConnected && this.tracked.get(el)?.key === key) this.apply(el, decision);
      }
    }
  }

  /**
   * Re-checks items that could be stuck: allowed items whose video changed, and pending items
   * that are neither queued nor waiting for a title.
   */
  sweep(): void {
    if (!this.enabled) return;
    for (const el of this.doc.querySelectorAll(`[${STATE_ATTR}]`)) {
      const state = getState(el);
      if (state === 'allowed') {
        if (this.syncCheck(el)) this.process(el);
        continue;
      }
      if (state !== 'pending') continue;
      const t = this.tracked.get(el);
      const waiting = t?.key ? this.waiting.has(t.key) : false;
      if (!waiting && !t?.recheckTimer) this.process(el);
    }
  }

  // ------------------------------------------------------------ stats

  /**
   * Counts of the items on the page. With `activeOnly`, items inside a container YouTube has
   * marked `hidden` (the pages it keeps in the background after in-app navigation) are skipped.
   */
  pageStats(activeOnly = false): PageStats {
    const stats: PageStats = { allowed: 0, hidden: 0, pending: 0, url: this.doc.location.href };
    for (const el of this.doc.querySelectorAll(`[${STATE_ATTR}]`)) {
      if (activeOnly && el.closest('[hidden]')) continue;
      const state = getState(el);
      if (state === 'allowed') stats.allowed++;
      else if (state === 'pending') stats.pending++;
      else stats.hidden++;
    }
    return stats;
  }
}

function errorSummary(videoId: string): DecisionSummary {
  return {
    videoId,
    decision: 'ERROR',
    category: null,
    confidence: 0,
    reasonCode: 'classifier-error',
    reason: 'Classification did not complete',
  };
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('Classification timed out')), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}
