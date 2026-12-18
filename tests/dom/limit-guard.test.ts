// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LIMIT_ATTR, SHORTS_CAP_ATTR } from '../../src/content/css';
import { FLUSH_MS, LimitGuard, SAMPLE_MS, type LimitGuardDeps } from '../../src/content/limit-guard';
import { Overlay } from '../../src/content/overlay';
import { WatchGuard, type GuardTarget } from '../../src/content/watch-guard';
import { defaultLimits, emptyUsage, type UsageRecord } from '../../src/shared/limits';
import type { DecisionSummary, TimeLimits } from '../../src/shared/types';
import { vid } from '../helpers';

const at = (hours: number, minutes = 0): number => new Date(2026, 0, 15, hours, minutes).getTime();
const limits = (overrides: Partial<TimeLimits> = {}): TimeLimits => ({ ...defaultLimits(), ...overrides });
const usage = (overrides: Partial<UsageRecord> = {}): UsageRecord => ({ ...emptyUsage(Date.now()), ...overrides });
const BEDTIME = { enabled: true, start: 21 * 60, end: 7 * 60 };

/** Shadow roots are closed; keep a handle on them so the tests can press the buttons. */
const roots: ShadowRoot[] = [];
const originalAttach = Element.prototype.attachShadow;

function make(overrides: Partial<Pick<LimitGuardDeps, 'scope' | 'siteName' | 'onVideoPage' | 'onChange'>> = {}) {
  const deps = {
    inUse: vi.fn(() => true),
    sendTick: vi.fn<(seconds: number) => void>(),
    sendShortViewed: vi.fn<(id: string) => void>(),
    requestMoreTime: vi.fn(),
    onChange: vi.fn(),
  };
  const guard = new LimitGuard({ scope: 'site', siteName: 'YouTube', ...deps, ...overrides });
  guards.push(guard);
  return { guard, deps };
}

const screenRoot = (): ShadowRoot | undefined => roots.findLast((r) => r.host.tagName === 'YSF-LIMIT');
const screenShown = (): boolean => (screenRoot()?.querySelector('.screen') ?? null) !== null;
const guards: LimitGuard[] = [];

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(at(12));
  roots.length = 0;
  vi.spyOn(Element.prototype, 'attachShadow').mockImplementation(function (this: Element, init: ShadowRootInit) {
    const root = originalAttach.call(this, init);
    roots.push(root);
    return root;
  });
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
});

afterEach(() => {
  for (const guard of guards.splice(0)) guard.stop();
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.replaceChildren();
  for (const attr of [LIMIT_ATTR, SHORTS_CAP_ATTR, 'data-ysf-player']) document.documentElement.removeAttribute(attr);
  history.replaceState(null, '', '/');
});

describe('LimitGuard', () => {
  it('closes the site at bedtime and stops anything that tries to play', () => {
    vi.setSystemTime(at(22));
    const { guard } = make();
    guard.start();
    guard.configure({ active: true, limits: limits({ bedtime: BEDTIME }) });
    expect(document.documentElement.getAttribute(LIMIT_ATTR)).toBe('bedtime');
    expect(screenShown()).toBe(true);

    const video = document.createElement('video');
    document.body.append(video);
    video.dispatchEvent(new Event('play'));
    expect(HTMLMediaElement.prototype.pause).toHaveBeenCalled();
  });

  it('does nothing while filtering is off', () => {
    vi.setSystemTime(at(22));
    const { guard, deps } = make();
    guard.start();
    guard.configure({ active: false, limits: limits({ bedtime: BEDTIME, dailyMinutes: 15 }) });
    vi.advanceTimersByTime(FLUSH_MS * 2);
    expect(document.documentElement.hasAttribute(LIMIT_ATTR)).toBe(false);
    expect(screenShown()).toBe(false);
    expect(deps.sendTick).not.toHaveBeenCalled();
  });

  it('counts time in use and reports it every 15 seconds', () => {
    const { guard, deps } = make();
    guard.start();
    guard.configure({ active: true, limits: limits() });
    vi.advanceTimersByTime(FLUSH_MS);
    expect(deps.sendTick).toHaveBeenCalledWith(15);
    deps.inUse.mockReturnValue(false);
    vi.advanceTimersByTime(FLUSH_MS);
    expect(deps.sendTick).toHaveBeenCalledTimes(1);
  });

  it('closes when the daily time runs out, without waiting for the service worker', () => {
    const { guard, deps } = make();
    guard.setUsage(usage({ seconds: 15 * 60 - 8 }));
    guard.start();
    guard.configure({ active: true, limits: limits({ dailyMinutes: 15 }) });
    expect(guard.blocked).toBeNull();
    vi.advanceTimersByTime(SAMPLE_MS * 2);
    expect(guard.blocked).toBe('daily-limit');
    expect(document.documentElement.getAttribute(LIMIT_ATTR)).toBe('daily-limit');
    expect(deps.onChange).toHaveBeenCalled();
    // Time is not counted while the site is closed.
    deps.sendTick.mockClear();
    vi.advanceTimersByTime(FLUSH_MS * 3);
    const sent = deps.sendTick.mock.calls.reduce((sum, [s]) => sum + s, 0);
    expect(sent).toBeLessThanOrEqual(10);
  });

  it('asks a parent once, and opens again when extra time arrives', () => {
    vi.setSystemTime(at(22));
    const { guard, deps } = make();
    guard.start();
    guard.configure({ active: true, limits: limits({ bedtime: BEDTIME }) });
    const ask = screenRoot()?.querySelector<HTMLButtonElement>('button.primary');
    ask?.click();
    expect(deps.requestMoreTime).toHaveBeenCalledTimes(1);
    expect(screenRoot()?.querySelector<HTMLButtonElement>('button.primary')?.disabled).toBe(true);

    guard.setUsage(usage({ overrideUntil: at(22, 30) }));
    expect(guard.blocked).toBeNull();
    expect(screenShown()).toBe(false);
    expect(document.documentElement.hasAttribute(LIMIT_ATTR)).toBe(false);

    vi.setSystemTime(at(22, 31));
    vi.advanceTimersByTime(SAMPLE_MS);
    expect(guard.blocked).toBe('bedtime');
  });

  it('on Facebook, stops videos only: the screen can be closed away from video pages', () => {
    vi.setSystemTime(at(22));
    let videoPage = false;
    const { guard } = make({ scope: 'video', siteName: 'Facebook', onVideoPage: () => videoPage });
    guard.start();
    guard.configure({ active: true, limits: limits({ bedtime: BEDTIME }) });
    const buttons = [...(screenRoot()?.querySelectorAll('button') ?? [])];
    expect(buttons).toHaveLength(2);
    buttons[1]?.click();
    expect(screenShown()).toBe(false);
    expect(document.documentElement.getAttribute(LIMIT_ATTR)).toBe('bedtime');

    // A video trying to play brings it back.
    const video = document.createElement('video');
    document.body.append(video);
    video.dispatchEvent(new Event('play'));
    expect(screenShown()).toBe(true);

    // On a reel or video page it cannot be closed.
    videoPage = true;
    vi.advanceTimersByTime(SAMPLE_MS);
    expect(screenRoot()?.querySelectorAll('button')).toHaveLength(1);
  });

  it('caps new Shorts but lets ones watched today play again', () => {
    const { guard, deps } = make();
    guard.configure({ active: true, limits: limits({ shortsPerDay: 2 }) });
    const short = (id: string): GuardTarget => ({ videoId: id, isShort: true, source: 'shorts-player' });
    expect(guard.shortsCap.stops(short(vid(1)))).toBeNull();
    guard.shortsCap.viewed(short(vid(1)));
    guard.shortsCap.viewed(short(vid(1)));
    guard.shortsCap.viewed(short(vid(2)));
    expect(deps.sendShortViewed.mock.calls).toEqual([[vid(1)], [vid(2)]]);
    expect(document.documentElement.hasAttribute(SHORTS_CAP_ATTR)).toBe(true);
    expect(guard.shortsCap.stops(short(vid(3)))).toBe(2);
    expect(guard.shortsCap.stops(short(vid(1)))).toBeNull();
  });
});

describe('WatchGuard with a Shorts cap', () => {
  function setup(path: string, used: string[]) {
    history.replaceState(null, '', path);
    const resolvers: ((d: DecisionSummary) => void)[] = [];
    const overlay = new Overlay(document);
    const showBlocked = vi.spyOn(overlay, 'showBlocked');
    let watch: WatchGuard | null = null;
    const { guard: limitsGuard, deps } = make({ onChange: () => watch?.limitsChanged() });
    limitsGuard.setUsage(usage({ shortIds: used }));
    limitsGuard.configure({ active: true, limits: limits({ shortsPerDay: 2 }) });
    watch = new WatchGuard({
      overlay,
      onExtensionGone: vi.fn(),
      classifyById: () => new Promise<DecisionSummary>((resolve) => resolvers.push(resolve)),
      shortsCap: limitsGuard.shortsCap,
    });
    watch.configure({ enabled: true, rulesChanged: false });
    watch.start();
    return { watch, limitsGuard, deps, resolvers, showBlocked };
  }
  const allowed = (videoId: string): DecisionSummary => ({ videoId, decision: 'ALLOWED', category: 'science', confidence: 0.9, reasonCode: 'category-match', reason: 'ok' });
  const playerAllowed = (): boolean => document.documentElement.getAttribute('data-ysf-player') === 'allowed';

  it('counts an approved Short when it is shown', async () => {
    const t = setup(`/shorts/${vid(1)}`, []);
    t.resolvers[0]?.(allowed(vid(1)));
    await vi.advanceTimersByTimeAsync(0);
    expect(playerAllowed()).toBe(true);
    expect(t.deps.sendShortViewed).toHaveBeenCalledWith(vid(1));
    t.watch.stop();
  });

  it('keeps a new approved Short hidden at the cap, and plays it after extra time', async () => {
    const t = setup(`/shorts/${vid(3)}`, [vid(1), vid(2)]);
    t.resolvers[0]?.(allowed(vid(3)));
    await vi.advanceTimersByTimeAsync(0);
    expect(playerAllowed()).toBe(false);
    expect(t.showBlocked).toHaveBeenCalledWith(expect.stringContaining('for today'), expect.stringContaining('2'), expect.any(Array));
    expect(t.deps.sendShortViewed).not.toHaveBeenCalled();

    t.limitsGuard.setUsage(usage({ shortIds: [vid(1), vid(2)], overrideUntil: at(13) }));
    expect(playerAllowed()).toBe(true);
    expect(t.resolvers).toHaveLength(1); // the cached decision was used
    t.watch.stop();
  });

  it('lets a Short watched earlier today play at the cap', async () => {
    const t = setup(`/shorts/${vid(2)}`, [vid(1), vid(2)]);
    t.resolvers[0]?.(allowed(vid(2)));
    await vi.advanceTimersByTimeAsync(0);
    expect(playerAllowed()).toBe(true);
    t.watch.stop();
  });
});
