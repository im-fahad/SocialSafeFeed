// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FeedFilter, getState } from '../../src/content/feed-filter';
import { ExtensionGoneError } from '../../src/content/messaging';
import type { DecisionSummary, FinalDecision, VideoMetadata } from '../../src/shared/types';
import { vid } from '../helpers';
import { first, mount, richItem } from './fixtures';

const RULES = 'rules-1';

function summary(videoId: string, decision: FinalDecision): DecisionSummary {
  return {
    videoId,
    decision,
    category: decision === 'ALLOWED' ? 'science' : null,
    confidence: decision === 'ALLOWED' ? 0.9 : 0,
    reasonCode: decision === 'ALLOWED' ? 'category-match' : 'no-category',
    reason: 'test',
  };
}

interface Call {
  items: VideoMetadata[];
  rulesVersion: string;
  resolve(value: { rulesVersion: string; decisions: DecisionSummary[] }): void;
  reject(error: unknown): void;
}

function setup() {
  const calls: Call[] = [];
  const deps = {
    classify: vi.fn((items: VideoMetadata[], rulesVersion: string) =>
      new Promise<{ rulesVersion: string; decisions: DecisionSummary[] }>((resolve, reject) => {
        calls.push({ items, rulesVersion, resolve, reject });
      }),
    ),
    onRulesMismatch: vi.fn(),
    onExtensionGone: vi.fn(),
    onStatsChanged: vi.fn(),
  };
  const filter = new FeedFilter(deps);
  filter.configure({ enabled: true, rulesVersion: RULES, batchTimeoutMs: 5_000 });
  const answer = (call: Call | undefined, decision: FinalDecision, rulesVersion = RULES): void => {
    if (!call) throw new Error('classify was not called');
    call.resolve({ rulesVersion, decisions: call.items.map((m) => summary(m.videoId, decision)) });
  };
  return { filter, deps, calls, answer };
}

function item(n: number, title = `Science lesson ${String(n)}`): Element {
  return first(mount(richItem({ id: vid(n), title, channel: 'Lab', handle: '@lab' })), 'ytd-rich-item-renderer');
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

describe('FeedFilter: fail closed', () => {
  it('keeps an item pending until the service worker allows it', async () => {
    const { filter, calls, answer } = setup();
    const el = item(1);
    filter.process(el);
    expect(getState(el)).toBe('pending');
    expect(el.getAttribute('data-ysf-vid')).toBe(vid(1));

    await vi.advanceTimersByTimeAsync(20);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.rulesVersion).toBe(RULES);
    expect(getState(el)).toBe('pending');

    answer(calls[0], 'ALLOWED');
    await vi.advanceTimersByTimeAsync(0);
    expect(getState(el)).toBe('allowed');
  });

  it.each([
    ['BLOCKED', 'blocked'],
    ['UNKNOWN', 'unknown'],
    ['ERROR', 'error'],
  ] as const)('maps %s to a hidden state', async (decision, state) => {
    const { filter, calls, answer } = setup();
    const el = item(1);
    filter.process(el);
    await vi.advanceTimersByTimeAsync(20);
    answer(calls[0], decision);
    await vi.advanceTimersByTimeAsync(0);
    expect(getState(el)).toBe(state);
  });

  it('hides the item when classification fails, then retries', async () => {
    const { filter, calls, answer } = setup();
    const el = item(1);
    filter.process(el);
    await vi.advanceTimersByTimeAsync(20);
    calls[0]?.reject(new Error('service worker crashed'));
    await vi.advanceTimersByTimeAsync(0);
    expect(getState(el)).toBe('error');

    await vi.advanceTimersByTimeAsync(2_000 + 20);
    expect(calls).toHaveLength(2);
    expect(getState(el)).toBe('pending');
    answer(calls[1], 'ALLOWED');
    await vi.advanceTimersByTimeAsync(0);
    expect(getState(el)).toBe('allowed');
  });

  it('gives up after the last retry and leaves the item hidden', async () => {
    const { filter, calls } = setup();
    const el = item(1);
    filter.process(el);
    for (let i = 0; i < 6; i++) {
      await vi.advanceTimersByTimeAsync(20);
      calls.at(-1)?.reject(new Error('down'));
      await vi.advanceTimersByTimeAsync(10_000);
    }
    expect(calls).toHaveLength(3); // first attempt + two retries
    expect(getState(el)).toBe('error');
  });

  it('hides the item when the answer omits it', async () => {
    const { filter, calls } = setup();
    const el = item(1);
    filter.process(el);
    await vi.advanceTimersByTimeAsync(20);
    calls[0]?.resolve({ rulesVersion: RULES, decisions: [] });
    await vi.advanceTimersByTimeAsync(0);
    expect(getState(el)).toBe('error');
  });

  it('hides the item when the service worker does not answer in time', async () => {
    const { filter } = setup();
    filter.batchTimeoutMs = 100;
    filter.configure({ enabled: true, rulesVersion: RULES, batchTimeoutMs: 100 });
    const el = item(1);
    filter.process(el);
    await vi.advanceTimersByTimeAsync(20);
    expect(getState(el)).toBe('pending');
    await vi.advanceTimersByTimeAsync(100);
    expect(getState(el)).toBe('error');
  });

  it('reports a reloaded extension', async () => {
    const { filter, deps, calls } = setup();
    const el = item(1);
    filter.process(el);
    await vi.advanceTimersByTimeAsync(20);
    calls[0]?.reject(new ExtensionGoneError());
    await vi.advanceTimersByTimeAsync(0);
    expect(deps.onExtensionGone).toHaveBeenCalled();
    expect(getState(el)).toBe('error');
  });

  it('hides playlists and mixes without asking the service worker', async () => {
    const { filter, deps } = setup();
    const el = first(mount(richItem({ id: vid(1), title: 'My Mix', list: 'RDxyz' })), 'ytd-rich-item-renderer');
    filter.process(el);
    await vi.advanceTimersByTimeAsync(200);
    expect(getState(el)).toBe('unknown');
    expect(deps.classify).not.toHaveBeenCalled();
  });

  it('keeps unhydrated items pending', async () => {
    const { filter, deps } = setup();
    const el = first(mount('<ytd-rich-item-renderer></ytd-rich-item-renderer>'), 'ytd-rich-item-renderer');
    filter.process(el);
    await vi.advanceTimersByTimeAsync(200);
    expect(getState(el)).toBe('pending');
    expect(deps.classify).not.toHaveBeenCalled();
  });

  it('waits briefly for a title before classifying', async () => {
    const { filter, calls } = setup();
    const el = first(mount(`<ytd-rich-item-renderer><a href="/watch?v=${vid(1)}"></a></ytd-rich-item-renderer>`), 'ytd-rich-item-renderer');
    filter.process(el);
    await vi.advanceTimersByTimeAsync(100);
    expect(calls).toHaveLength(0);
    el.querySelector('a')?.setAttribute('title', 'Volcano experiment');
    await vi.advanceTimersByTimeAsync(400);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.items[0]?.title).toBe('Volcano experiment');
  });
});

describe('FeedFilter: rules and recycling', () => {
  it('withdraws every decision when the rules change and ignores answers under old rules', async () => {
    const { filter, calls, answer } = setup();
    const a = item(1);
    const b = item(2);
    filter.process(a);
    await vi.advanceTimersByTimeAsync(20);
    answer(calls[0], 'ALLOWED');
    await vi.advanceTimersByTimeAsync(0);
    expect(getState(a)).toBe('allowed');

    filter.process(b);
    await vi.advanceTimersByTimeAsync(20);
    expect(calls).toHaveLength(2);

    filter.configure({ enabled: true, rulesVersion: 'rules-2', batchTimeoutMs: 5_000 });
    expect(getState(a)).toBe('pending');
    expect(getState(b)).toBe('pending');

    answer(calls[1], 'ALLOWED'); // made under rules-1: must not show b
    await vi.advanceTimersByTimeAsync(0);
    expect(getState(b)).toBe('pending');

    filter.sweep();
    await vi.advanceTimersByTimeAsync(20);
    const fresh = calls.slice(2);
    expect(fresh.every((c) => c.rulesVersion === 'rules-2')).toBe(true);
    expect(fresh.flatMap((c) => c.items.map((m) => m.videoId)).sort()).toEqual([vid(1), vid(2)]);
  });

  it('asks for a settings reload when the service worker uses other rules', async () => {
    const { filter, deps, calls, answer } = setup();
    filter.process(item(1));
    await vi.advanceTimersByTimeAsync(20);
    answer(calls[0], 'BLOCKED', 'rules-other');
    await vi.advanceTimersByTimeAsync(0);
    expect(deps.onRulesMismatch).toHaveBeenCalled();
  });

  it('withdraws permission synchronously when YouTube recycles an element for another video', async () => {
    const { filter, calls, answer } = setup();
    const el = item(1);
    filter.process(el);
    await vi.advanceTimersByTimeAsync(20);
    answer(calls[0], 'ALLOWED');
    await vi.advanceTimersByTimeAsync(0);
    expect(getState(el)).toBe('allowed');

    for (const link of el.querySelectorAll('a[href*="/watch"]')) link.setAttribute('href', `/watch?v=${vid(2)}`);
    expect(filter.syncCheck(el)).toBe(true);
    expect(getState(el)).toBe('pending');
    expect(el.hasAttribute('data-ysf-vid')).toBe(false);

    filter.process(el);
    await vi.advanceTimersByTimeAsync(20);
    expect(calls[1]?.items[0]?.videoId).toBe(vid(2));
  });

  it('leaves unchanged items alone in syncCheck', async () => {
    const { filter, calls, answer } = setup();
    const el = item(1);
    filter.process(el);
    await vi.advanceTimersByTimeAsync(20);
    answer(calls[0], 'ALLOWED');
    await vi.advanceTimersByTimeAsync(0);
    expect(filter.syncCheck(el)).toBe(false);
    expect(getState(el)).toBe('allowed');
  });

  it('re-checks an item whose title changed under the same video id', async () => {
    const { filter, calls, answer } = setup();
    const el = item(1, 'Science lesson');
    filter.process(el);
    await vi.advanceTimersByTimeAsync(20);
    answer(calls[0], 'ALLOWED');
    await vi.advanceTimersByTimeAsync(0);

    el.querySelector('#video-title-link')?.setAttribute('title', 'Something else entirely');
    filter.process(el);
    expect(getState(el)).toBe('pending');
    await vi.advanceTimersByTimeAsync(20);
    expect(calls).toHaveLength(2);
  });

  it('sends each video once per batch and reuses answers', async () => {
    const { filter, deps, calls, answer } = setup();
    const a = item(1);
    const b = item(1);
    filter.process(a);
    filter.process(b);
    await vi.advanceTimersByTimeAsync(20);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.items).toHaveLength(1);
    answer(calls[0], 'ALLOWED');
    await vi.advanceTimersByTimeAsync(0);
    expect(getState(a)).toBe('allowed');
    expect(getState(b)).toBe('allowed');

    const c = item(1);
    filter.process(c);
    expect(getState(c)).toBe('allowed');
    expect(deps.classify).toHaveBeenCalledTimes(1);
  });

  it('does nothing while disabled', async () => {
    const { filter, deps } = setup();
    filter.configure({ enabled: false, rulesVersion: RULES, batchTimeoutMs: 5_000 });
    const el = item(1);
    filter.process(el);
    await vi.advanceTimersByTimeAsync(200);
    expect(el.hasAttribute('data-ysf')).toBe(false);
    expect(deps.classify).not.toHaveBeenCalled();
  });

  it('counts page states', async () => {
    const { filter, calls } = setup();
    const a = item(1);
    const b = item(2);
    const c = item(3);
    filter.process(a);
    filter.process(b);
    filter.process(c);
    await vi.advanceTimersByTimeAsync(20);
    calls[0]?.resolve({
      rulesVersion: RULES,
      decisions: [summary(vid(1), 'ALLOWED'), summary(vid(2), 'BLOCKED')],
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(filter.pageStats()).toMatchObject({ allowed: 1, hidden: 2, pending: 0 });

    // YouTube keeps the previous page in the DOM, marked hidden, after in-app navigation.
    const background = document.createElement('div');
    background.hidden = true;
    document.body.append(background);
    background.append(a);
    expect(filter.pageStats()).toMatchObject({ allowed: 1, hidden: 2 });
    expect(filter.pageStats(true)).toMatchObject({ allowed: 0, hidden: 2 });
  });
});
