/**
 * Watches Facebook's single-page app for new, changed and recycled items.
 *
 * Cards are marked synchronously in the MutationObserver callback (a microtask that runs before
 * the browser paints), so a new item is hidden before it is first shown. Classification runs
 * in a debounced scan, as on YouTube. Facebook gives content scripts no navigation events, so
 * the URL is polled (by the watch guard) and the whole page is re-scanned when it changes.
 */
import { CONTENT_TIMING } from '../../shared/constants';
import type { FeedFilter } from '../feed-filter';
import { CARD_ATTR } from './css';
import { CARD_SELECTOR, markCards, verifyCard, type CardChanges } from './items';

export interface FacebookObserverHooks {
  /** A <video> was added or changed source: the player may show something else now. */
  onVideoChanged(): void;
  /** Periodic tick (integrity sweep). */
  onTick(): void;
}

export class FacebookObserver {
  private observer: MutationObserver | null = null;
  private readonly dirty = new Set<Element>();
  private scanTimer: ReturnType<typeof setTimeout> | null = null;
  private scanDeadline = 0;
  private sweepTimer: ReturnType<typeof setInterval> | null = null;
  private fullScanPending = true;
  private lastHref = '';

  constructor(
    private readonly filter: FeedFilter,
    private readonly hooks: FacebookObserverHooks,
    private readonly doc: Document = document,
  ) {}

  start(): void {
    if (this.observer) return;
    this.observer = new MutationObserver((records) => this.onMutations(records));
    this.observer.observe(this.doc.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['href', 'src'],
    });
    this.lastHref = this.doc.location.href;
    this.sweepTimer = setInterval(() => this.sweep(), CONTENT_TIMING.integritySweepMs);
    this.applyChanges(markCards(this.doc));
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

  /** The URL changed (in-app navigation). */
  navigated(): void {
    if (this.doc.location.href === this.lastHref) return;
    this.lastHref = this.doc.location.href;
    this.requestFullScan();
  }

  private onMutations(records: MutationRecord[]): void {
    const changes: CardChanges = { marked: [], cleared: [] };
    const touched = new Set<Element>();
    const added = new Set<Element>();
    let videoChanged = false;
    for (const record of records) {
      const target = record.target as Element;
      if (record.type === 'attributes') {
        if (target.localName === 'video') videoChanged = true;
        else if (record.attributeName === 'href') added.add(target);
        touched.add(target);
        continue;
      }
      if (target.nodeType === Node.ELEMENT_NODE) touched.add(target);
      for (const node of record.addedNodes) {
        if (node.nodeType !== Node.ELEMENT_NODE) continue;
        const el = node as Element;
        added.add(el);
        if (el.localName === 'video' || el.querySelector('video')) videoChanged = true;
      }
    }
    // 1. Cards whose content changed: still the same video? (recycled elements, grown cards)
    for (const el of touched) {
      const card = el.isConnected ? el.closest(CARD_SELECTOR) : null;
      if (card && verifyCard(card, changes)) {
        this.filter.syncCheck(card);
        this.dirty.add(card);
      }
    }
    // 2. New video links: mark their cards before the browser paints them.
    for (const el of added) if (el.isConnected) markCards(el, changes);
    this.applyChanges(changes);
    if (videoChanged) this.hooks.onVideoChanged();
    if (added.size > 0 || this.dirty.size > 0) this.scheduleScan();
  }

  private applyChanges(changes: CardChanges): void {
    for (const el of changes.cleared) {
      if (el.hasAttribute(CARD_ATTR)) continue; // cleared, then marked again in the same pass
      this.filter.forget(el);
      this.dirty.delete(el);
    }
    for (const el of changes.marked) {
      this.filter.syncCheck(el);
      this.dirty.add(el);
    }
  }

  private sweep(): void {
    if (this.filter.isEnabled) {
      const changes: CardChanges = { marked: [], cleared: [] };
      for (const card of this.doc.querySelectorAll(CARD_SELECTOR)) verifyCard(card, changes);
      markCards(this.doc, changes);
      this.applyChanges(changes);
      this.filter.sweep();
      if (this.dirty.size > 0) this.scheduleScan();
    }
    this.hooks.onTick();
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
    if (this.fullScanPending) {
      this.fullScanPending = false;
      this.applyChanges(markCards(this.doc));
      for (const card of this.doc.querySelectorAll(CARD_SELECTOR)) this.dirty.add(card);
    }
    const cards = [...this.dirty];
    this.dirty.clear();
    for (const card of cards) {
      if (card.isConnected && card.hasAttribute(CARD_ATTR)) this.filter.process(card);
    }
  }
}
