// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EMPTY_NOTICE, EmptyFeedNotice, isFeedPath } from '../../src/content/empty-notice';
import type { PageStats } from '../../src/shared/types';

function setup(path = '/') {
  history.replaceState(null, '', path);
  const stats: PageStats = { allowed: 0, hidden: 12, pending: 0, url: '' };
  const openSettings = vi.fn();
  const notice = new EmptyFeedNotice({ getStats: () => stats, openSettings, shadowMode: 'open' });
  notice.configure(true);
  return { stats, openSettings, notice };
}

function card(): ShadowRoot {
  const root = document.querySelector('ysf-empty-notice')?.shadowRoot;
  if (!root) throw new Error('notice not shown');
  return root;
}

function button(label: string): HTMLButtonElement {
  const found = [...card().querySelectorAll('button')].find((b) => b.textContent === label);
  if (!found) throw new Error(`no ${label} button`);
  return found;
}

describe('empty-page notice', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    document.body.replaceChildren();
  });

  it('appears only after the page has settled with every video hidden', () => {
    const { notice } = setup();
    expect(notice.isShown()).toBe(false);
    vi.advanceTimersByTime(EMPTY_NOTICE.settleMs - 1);
    expect(notice.isShown()).toBe(false);
    vi.advanceTimersByTime(1);
    expect(notice.isShown()).toBe(true);
    expect(card().textContent).toContain('Nothing to show here yet');
  });

  it('does not appear while videos are being checked, or when one is shown', () => {
    const { stats, notice } = setup();
    stats.pending = 2;
    notice.check();
    vi.advanceTimersByTime(EMPTY_NOTICE.settleMs * 2);
    expect(notice.isShown()).toBe(false);
    stats.pending = 0;
    stats.allowed = 1;
    notice.check();
    vi.advanceTimersByTime(EMPTY_NOTICE.settleMs * 2);
    expect(notice.isShown()).toBe(false);
  });

  it('goes away as soon as a video is shown', () => {
    const { stats, notice } = setup();
    vi.advanceTimersByTime(EMPTY_NOTICE.settleMs);
    expect(notice.isShown()).toBe(true);
    stats.allowed = 1;
    notice.check();
    expect(notice.isShown()).toBe(false);
  });

  it('needs a few hidden videos, so a page that is still loading stays quiet', () => {
    const { stats, notice } = setup();
    stats.hidden = EMPTY_NOTICE.minHidden - 1;
    notice.check();
    vi.advanceTimersByTime(EMPTY_NOTICE.settleMs * 2);
    expect(notice.isShown()).toBe(false);
  });

  it('is not shown on the watch page or in the Shorts player, or when filtering is off', () => {
    expect(isFeedPath('/')).toBe(true);
    expect(isFeedPath('/results')).toBe(true);
    expect(isFeedPath('/@somechannel/videos')).toBe(true);
    expect(isFeedPath('/watch')).toBe(false);
    expect(isFeedPath('/shorts/abc')).toBe(false);

    const { notice } = setup('/watch?v=abc');
    vi.advanceTimersByTime(EMPTY_NOTICE.settleMs * 2);
    expect(notice.isShown()).toBe(false);

    history.replaceState(null, '', '/');
    notice.configure(false);
    vi.advanceTimersByTime(EMPTY_NOTICE.settleMs * 2);
    expect(notice.isShown()).toBe(false);
  });

  it('opens the settings, and stays dismissed on this page until the user goes elsewhere', () => {
    const { notice, openSettings } = setup('/results?search_query=a');
    vi.advanceTimersByTime(EMPTY_NOTICE.settleMs);
    button('Open settings').click();
    expect(openSettings).toHaveBeenCalledOnce();

    button('Dismiss').click();
    expect(notice.isShown()).toBe(false);
    notice.check();
    vi.advanceTimersByTime(EMPTY_NOTICE.settleMs * 2);
    expect(notice.isShown()).toBe(false);

    history.replaceState(null, '', '/results?search_query=b');
    notice.check();
    vi.advanceTimersByTime(EMPTY_NOTICE.settleMs);
    expect(notice.isShown()).toBe(true);
  });

  it('writes text, never HTML', () => {
    setup();
    vi.advanceTimersByTime(EMPTY_NOTICE.settleMs);
    expect(card().querySelectorAll('script, a, img')).toHaveLength(0);
  });
});
