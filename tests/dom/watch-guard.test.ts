// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ExtensionGoneError } from '../../src/content/messaging';
import { Overlay } from '../../src/content/overlay';
import type { OverlayAction } from '../../src/content/overlay';
import { guardTarget, SKIP_CONFIRM_MS, SKIP_LIMIT, WatchGuard, type GuardTarget } from '../../src/content/watch-guard';
import type { DecisionSummary, FinalDecision, ReasonCode, VideoMetadata } from '../../src/shared/types';
import { vid } from '../helpers';

const PLAYER_ATTR = 'data-ysf-player';

function summary(videoId: string, decision: FinalDecision, reasonCode: ReasonCode = 'no-category'): DecisionSummary {
  return { videoId, decision, category: null, confidence: 0, reasonCode, reason: 'Not approved' };
}

interface Call {
  target: GuardTarget;
  fallback: VideoMetadata | null;
  resolve(value: DecisionSummary): void;
  reject(error: unknown): void;
}

function setup(path: string, requestShowOnce?: (target: GuardTarget) => void) {
  history.replaceState(null, '', path);
  const calls: Call[] = [];
  const overlay = new Overlay(document);
  const showPending = vi.spyOn(overlay, 'showPending');
  const showBlocked = vi.spyOn(overlay, 'showBlocked');
  const hide = vi.spyOn(overlay, 'hide');
  const deps = {
    classifyById: vi.fn(
      (target: GuardTarget, fallback: VideoMetadata | null) =>
        new Promise<DecisionSummary>((resolve, reject) => {
          calls.push({ target, fallback, resolve, reject });
        }),
    ),
    onExtensionGone: vi.fn(),
    overlay,
    ...(requestShowOnce ? { requestShowOnce } : {}),
  };
  const guard = new WatchGuard(deps);
  guard.configure({ enabled: true, rulesChanged: false });
  guard.start();
  return { guard, deps, calls, showPending, showBlocked, hide };
}

const playerAllowed = (): boolean => document.documentElement.getAttribute(PLAYER_ATTR) === 'allowed';

let guardToStop: WatchGuard | null = null;

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
});

afterEach(() => {
  guardToStop?.stop();
  guardToStop = null;
  vi.useRealTimers();
  document.body.replaceChildren();
  document.documentElement.removeAttribute(PLAYER_ATTR);
  history.replaceState(null, '', '/');
});

describe('guardTarget', () => {
  it('recognises watch and Shorts URLs only', () => {
    expect(guardTarget(new URL(`https://www.youtube.com/watch?v=${vid(1)}&t=30`))).toEqual({ videoId: vid(1), isShort: false, source: 'watch' });
    expect(guardTarget(new URL(`https://www.youtube.com/shorts/${vid(2)}`))).toEqual({ videoId: vid(2), isShort: true, source: 'shorts-player' });
    expect(guardTarget(new URL('https://www.youtube.com/'))).toBeNull();
    expect(guardTarget(new URL('https://www.youtube.com/watch'))).toBeNull();
    expect(guardTarget(new URL('https://www.youtube.com/results?search_query=x'))).toBeNull();
  });
});

describe('WatchGuard', () => {
  it('keeps the player hidden until the video is allowed', async () => {
    const t = setup(`/watch?v=${vid(1)}`);
    guardToStop = t.guard;
    expect(playerAllowed()).toBe(false);
    expect(t.showPending).toHaveBeenCalled();
    expect(t.calls[0]?.target).toEqual({ videoId: vid(1), isShort: false, source: 'watch' });

    t.calls[0]?.resolve(summary(vid(1), 'ALLOWED'));
    await vi.advanceTimersByTimeAsync(0);
    expect(playerAllowed()).toBe(true);
    expect(t.hide).toHaveBeenCalled();
  });

  it.each(['BLOCKED', 'UNKNOWN'] as const)('blocks the player on %s', async (decision) => {
    const t = setup(`/watch?v=${vid(1)}`);
    guardToStop = t.guard;
    t.calls[0]?.resolve(summary(vid(1), decision));
    await vi.advanceTimersByTimeAsync(0);
    expect(playerAllowed()).toBe(false);
    expect(t.showBlocked).toHaveBeenCalledWith('This video is not on your approved list', 'Not approved', expect.any(Array));
  });

  it('stays blocked when the check fails, and retries', async () => {
    const t = setup(`/shorts/${vid(1)}`);
    guardToStop = t.guard;
    t.calls[0]?.reject(new Error('timeout'));
    await vi.advanceTimersByTimeAsync(0);
    expect(playerAllowed()).toBe(false);
    expect(t.showBlocked).toHaveBeenCalledWith('This Short is hidden for now', expect.stringContaining('Trying again'), expect.any(Array));

    await vi.advanceTimersByTimeAsync(1_500);
    expect(t.calls).toHaveLength(2);
    t.calls[1]?.resolve(summary(vid(1), 'ALLOWED'));
    await vi.advanceTimersByTimeAsync(0);
    expect(playerAllowed()).toBe(true);
  });

  it('reports a reloaded extension without showing the player', async () => {
    const t = setup(`/watch?v=${vid(1)}`);
    guardToStop = t.guard;
    t.calls[0]?.reject(new ExtensionGoneError());
    await vi.advanceTimersByTimeAsync(0);
    expect(t.deps.onExtensionGone).toHaveBeenCalled();
    expect(playerAllowed()).toBe(false);
  });

  it('withdraws permission when navigation starts and when the URL changes', async () => {
    const t = setup(`/watch?v=${vid(1)}`);
    guardToStop = t.guard;
    t.calls[0]?.resolve(summary(vid(1), 'ALLOWED'));
    await vi.advanceTimersByTimeAsync(0);
    expect(playerAllowed()).toBe(true);

    t.guard.navigationStarted();
    expect(playerAllowed()).toBe(false);

    history.pushState(null, '', `/watch?v=${vid(2)}`);
    await vi.advanceTimersByTimeAsync(300);
    expect(t.calls).toHaveLength(2);
    expect(t.calls[1]?.target.videoId).toBe(vid(2));
    expect(playerAllowed()).toBe(false);
  });

  it('ignores answers for a video the user already left', async () => {
    const t = setup(`/watch?v=${vid(1)}`);
    guardToStop = t.guard;
    history.pushState(null, '', `/watch?v=${vid(2)}`);
    t.guard.check();
    t.calls[0]?.resolve(summary(vid(1), 'ALLOWED'));
    await vi.advanceTimersByTimeAsync(0);
    expect(playerAllowed()).toBe(false);
  });

  it('hides the player at once when YouTube swaps the video before the URL', async () => {
    const flexy = document.createElement('ytd-watch-flexy');
    flexy.setAttribute('video-id', vid(1));
    document.body.append(flexy);
    const t = setup(`/watch?v=${vid(1)}`);
    guardToStop = t.guard;
    t.calls[0]?.resolve(summary(vid(1), 'ALLOWED'));
    await vi.advanceTimersByTimeAsync(0);
    expect(playerAllowed()).toBe(true);

    flexy.setAttribute('video-id', vid(9));
    t.guard.watchVideoChanged();
    expect(playerAllowed()).toBe(false);
  });

  it('restores permission for the same video (timestamp links)', async () => {
    const t = setup(`/watch?v=${vid(1)}`);
    guardToStop = t.guard;
    t.calls[0]?.resolve(summary(vid(1), 'ALLOWED'));
    await vi.advanceTimersByTimeAsync(0);
    t.guard.navigationStarted();
    history.pushState(null, '', `/watch?v=${vid(1)}&t=42`);
    t.guard.check();
    expect(playerAllowed()).toBe(true);
    expect(t.calls).toHaveLength(1);
  });

  it('pauses playback that starts before the video is allowed', () => {
    const t = setup(`/watch?v=${vid(1)}`);
    guardToStop = t.guard;
    const video = document.createElement('video');
    document.body.append(video);
    video.dispatchEvent(new Event('play'));
    expect(HTMLMediaElement.prototype.pause).toHaveBeenCalled();
  });

  it('lets feed hover previews play', () => {
    const t = setup('/');
    guardToStop = t.guard;
    const video = document.createElement('video');
    document.body.append(video);
    video.dispatchEvent(new Event('play'));
    expect(HTMLMediaElement.prototype.pause).not.toHaveBeenCalled();
    expect(t.calls).toHaveLength(0);
  });

  it('forgets cached decisions when the rules change', async () => {
    const t = setup(`/watch?v=${vid(1)}`);
    guardToStop = t.guard;
    t.calls[0]?.resolve(summary(vid(1), 'ALLOWED'));
    await vi.advanceTimersByTimeAsync(0);
    t.guard.configure({ enabled: true, rulesChanged: true });
    expect(playerAllowed()).toBe(false);
    expect(t.calls).toHaveLength(2);
  });
});

describe('Shorts that are not approved', () => {
  /** YouTube's "Next video" button. Clicking it moves to the next Short unless `stuck`. */
  function nextButton(first: number, options: { stuck?: boolean } = {}) {
    const shorts = document.createElement('ytd-shorts');
    const nav = document.createElement('div');
    nav.id = 'navigation-button-down';
    const button = document.createElement('button');
    let current = first;
    const clicks = vi.fn(() => {
      if (options.stuck) return;
      current++;
      history.pushState(null, '', `/shorts/${vid(current)}`);
    });
    button.addEventListener('click', clicks);
    nav.append(button);
    shorts.append(nav);
    document.body.append(shorts);
    return clicks;
  }

  async function answer(t: ReturnType<typeof setup>, decision: FinalDecision): Promise<void> {
    const call = t.calls.at(-1);
    call?.resolve(summary(call.target.videoId, decision));
    await vi.advanceTimersByTimeAsync(0);
  }

  it('skips to the next Short without showing the blocked one', async () => {
    const clicks = nextButton(1);
    const t = setup(`/shorts/${vid(1)}`);
    guardToStop = t.guard;
    await answer(t, 'BLOCKED');
    expect(clicks).toHaveBeenCalledTimes(1);
    expect(playerAllowed()).toBe(false);
    expect(t.showBlocked).not.toHaveBeenCalled();
    expect(t.showPending).toHaveBeenLastCalledWith('Skipping a Short that isn’t approved…');

    await vi.advanceTimersByTimeAsync(300);
    expect(t.calls.at(-1)?.target.videoId).toBe(vid(2));
    await answer(t, 'ALLOWED');
    expect(playerAllowed()).toBe(true);
    expect(clicks).toHaveBeenCalledTimes(1);
  });

  it('skips UNKNOWN Shorts too, and remembers them', async () => {
    const clicks = nextButton(1);
    const t = setup(`/shorts/${vid(1)}`);
    guardToStop = t.guard;
    await answer(t, 'UNKNOWN');
    await vi.advanceTimersByTimeAsync(300);
    await answer(t, 'ALLOWED');
    // Scrolling back up to the skipped Short moves on again without asking the service worker.
    history.pushState(null, '', `/shorts/${vid(1)}`);
    await vi.advanceTimersByTimeAsync(300);
    expect(t.calls).toHaveLength(2);
    expect(clicks).toHaveBeenCalledTimes(2);
    expect(playerAllowed()).toBe(false);
  });

  it('presses again, then shows the card, when YouTube does not move on', async () => {
    const clicks = nextButton(1, { stuck: true });
    const t = setup(`/shorts/${vid(1)}`);
    guardToStop = t.guard;
    await answer(t, 'BLOCKED');
    await vi.advanceTimersByTimeAsync(SKIP_CONFIRM_MS);
    expect(clicks).toHaveBeenCalledTimes(2);
    expect(t.showBlocked).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(SKIP_CONFIRM_MS);
    expect(t.showBlocked).toHaveBeenCalledWith('This Short is not on your approved list', 'Not approved', expect.any(Array));
    expect(playerAllowed()).toBe(false);
  });

  it('shows the card when there is no next button', async () => {
    const t = setup(`/shorts/${vid(1)}`);
    guardToStop = t.guard;
    await answer(t, 'BLOCKED');
    expect(t.showBlocked).toHaveBeenCalledWith('This Short is not on your approved list', 'Not approved', expect.any(Array));
  });

  it(`stops after ${String(SKIP_LIMIT)} Shorts in a row and offers to keep looking`, async () => {
    const clicks = nextButton(1);
    const t = setup(`/shorts/${vid(1)}`);
    guardToStop = t.guard;
    for (let i = 0; i < SKIP_LIMIT; i++) {
      await answer(t, 'BLOCKED');
      await vi.advanceTimersByTimeAsync(300);
    }
    expect(clicks).toHaveBeenCalledTimes(SKIP_LIMIT);
    expect(t.showBlocked).not.toHaveBeenCalled();

    await answer(t, 'BLOCKED');
    expect(clicks).toHaveBeenCalledTimes(SKIP_LIMIT);
    expect(t.showBlocked).toHaveBeenCalledWith('No approved Shorts nearby', expect.any(String), expect.any(Array));
    expect(playerAllowed()).toBe(false);

    const actions = t.showBlocked.mock.calls.at(-1)?.[2] ?? [];
    expect(actions.map((a) => a.label)).toEqual(['Keep looking', 'Home']);
    actions[0]?.run();
    expect(clicks).toHaveBeenCalledTimes(SKIP_LIMIT + 1);
  });

  it('starts counting again after an approved Short', async () => {
    const clicks = nextButton(1);
    const t = setup(`/shorts/${vid(1)}`);
    guardToStop = t.guard;
    for (let i = 0; i < SKIP_LIMIT; i++) {
      await answer(t, 'BLOCKED');
      await vi.advanceTimersByTimeAsync(300);
    }
    await answer(t, 'ALLOWED');
    history.pushState(null, '', `/shorts/${vid(500)}`);
    await vi.advanceTimersByTimeAsync(300);
    await answer(t, 'BLOCKED');
    expect(clicks).toHaveBeenCalledTimes(SKIP_LIMIT + 1);
    expect(t.showBlocked).not.toHaveBeenCalled();
  });

  it('does not skip when Shorts are turned off, or on the watch page', async () => {
    const clicks = nextButton(1);
    const t = setup(`/shorts/${vid(1)}`);
    guardToStop = t.guard;
    const call = t.calls[0];
    call?.resolve({ ...summary(vid(1), 'BLOCKED'), reasonCode: 'shorts-disabled', reason: 'Shorts are blocked' });
    await vi.advanceTimersByTimeAsync(0);
    expect(t.showBlocked).toHaveBeenCalledWith('Shorts are turned off', 'Shorts are blocked', expect.any(Array));

    history.pushState(null, '', `/watch?v=${vid(7)}`);
    await vi.advanceTimersByTimeAsync(300);
    await answer(t, 'BLOCKED');
    expect(t.showBlocked).toHaveBeenLastCalledWith('This video is not on your approved list', 'Not approved', expect.any(Array));
    expect(clicks).not.toHaveBeenCalled();
  });
});

describe('autoplay after the check', () => {
  function player(tag: 'ytd-shorts' | 'ytd-watch-flexy'): HTMLVideoElement {
    const host = document.createElement(tag);
    const video = document.createElement('video');
    video.className = 'video-stream html5-main-video';
    host.append(video);
    document.body.append(host);
    return video;
  }

  function mockPlay() {
    return vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  }

  it.each([
    ['Short', `/shorts/${vid(1)}`, 'ytd-shorts'],
    ['video', `/watch?v=${vid(1)}`, 'ytd-watch-flexy'],
  ] as const)('restarts a %s it paused once it is allowed', async (_, path, tag) => {
    const play = mockPlay();
    const video = player(tag);
    const t = setup(path);
    guardToStop = t.guard;
    video.dispatchEvent(new Event('play')); // YouTube's autoplay, paused while checking
    expect(HTMLMediaElement.prototype.pause).toHaveBeenCalled();
    t.calls[0]?.resolve(summary(vid(1), 'ALLOWED'));
    await vi.advanceTimersByTimeAsync(0);
    expect(play.mock.contexts).toEqual([video]);
  });

  it('does not start a video it did not pause', async () => {
    const play = mockPlay();
    player('ytd-shorts');
    const t = setup(`/shorts/${vid(1)}`);
    guardToStop = t.guard;
    t.calls[0]?.resolve(summary(vid(1), 'ALLOWED'));
    await vi.advanceTimersByTimeAsync(0);
    expect(play).not.toHaveBeenCalled();
  });

  it('never restarts hover previews or other videos, and does not restart twice', async () => {
    const play = mockPlay();
    const main = player('ytd-watch-flexy');
    const preview = document.createElement('video');
    document.body.append(preview);
    const t = setup(`/watch?v=${vid(1)}`);
    guardToStop = t.guard;
    preview.dispatchEvent(new Event('play'));
    main.dispatchEvent(new Event('play'));
    t.calls[0]?.resolve(summary(vid(1), 'ALLOWED'));
    await vi.advanceTimersByTimeAsync(0);
    expect(play.mock.contexts).toEqual([main]);

    t.guard.configure({ enabled: true, rulesChanged: true });
    t.calls[1]?.resolve(summary(vid(1), 'ALLOWED'));
    await vi.advanceTimersByTimeAsync(0);
    expect(play).toHaveBeenCalledTimes(1);
  });

  it('plays the approved Short reached by skipping', async () => {
    const play = mockPlay();
    const video = player('ytd-shorts');
    const nav = document.createElement('div');
    nav.id = 'navigation-button-down';
    const next = document.createElement('button');
    next.addEventListener('click', () => {
      history.pushState(null, '', `/shorts/${vid(2)}`);
    });
    nav.append(next);
    document.querySelector('ytd-shorts')?.append(nav);

    const t = setup(`/shorts/${vid(1)}`);
    guardToStop = t.guard;
    video.dispatchEvent(new Event('play'));
    t.calls[0]?.resolve(summary(vid(1), 'BLOCKED'));
    await vi.advanceTimersByTimeAsync(0);
    expect(play).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(300); // YouTube moved to the next Short
    video.dispatchEvent(new Event('play'));
    t.calls[1]?.resolve(summary(vid(2), 'ALLOWED'));
    await vi.advanceTimersByTimeAsync(0);
    expect(playerAllowed()).toBe(true);
    expect(play.mock.contexts).toEqual([video]);
  });
});

describe('WatchGuard show once', () => {
  const actionsOf = (spy: { mock: { calls: unknown[][] } }): OverlayAction[] => {
    const last = spy.mock.calls.at(-1);
    return (last?.[2] ?? []) as OverlayAction[];
  };

  it('offers "Show once (parent)" for a video that is only not approved', async () => {
    const ask = vi.fn();
    const t = setup(`/watch?v=${vid(1)}`, ask);
    guardToStop = t.guard;
    t.calls[0]?.resolve(summary(vid(1), 'UNKNOWN', 'no-category'));
    await vi.advanceTimersByTimeAsync(0);
    const button = actionsOf(t.showBlocked).find((a) => a.label === 'Show once (parent)');
    expect(button).toBeDefined();
    button?.run();
    expect(ask).toHaveBeenCalledWith({ videoId: vid(1), isShort: false, source: 'watch' });
  });

  it('does not offer it for a safety block', async () => {
    const t = setup(`/watch?v=${vid(1)}`, vi.fn());
    guardToStop = t.guard;
    t.calls[0]?.resolve(summary(vid(1), 'BLOCKED', 'blocked-term'));
    await vi.advanceTimersByTimeAsync(0);
    expect(actionsOf(t.showBlocked).map((a) => a.label)).not.toContain('Show once (parent)');
  });

  it('checks the video again after a grant and plays it', async () => {
    const t = setup(`/watch?v=${vid(1)}`, vi.fn());
    guardToStop = t.guard;
    t.calls[0]?.resolve(summary(vid(1), 'UNKNOWN'));
    await vi.advanceTimersByTimeAsync(0);
    expect(playerAllowed()).toBe(false);

    t.guard.recheck(vid(2)); // another video: ignored
    expect(t.calls).toHaveLength(1);

    t.guard.recheck(vid(1));
    expect(t.calls).toHaveLength(2);
    t.calls[1]?.resolve({ ...summary(vid(1), 'ALLOWED'), reasonCode: 'shown-once' });
    await vi.advanceTimersByTimeAsync(0);
    expect(playerAllowed()).toBe(true);
  });
});
