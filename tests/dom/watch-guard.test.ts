// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ExtensionGoneError } from '../../src/content/messaging';
import { Overlay } from '../../src/content/overlay';
import { guardTarget, WatchGuard, type GuardTarget } from '../../src/content/watch-guard';
import type { DecisionSummary, FinalDecision, VideoMetadata } from '../../src/shared/types';
import { vid } from '../helpers';

const PLAYER_ATTR = 'data-ysf-player';

function summary(videoId: string, decision: FinalDecision): DecisionSummary {
  return { videoId, decision, category: null, confidence: 0, reasonCode: 'no-category', reason: 'Not approved' };
}

interface Call {
  target: GuardTarget;
  fallback: VideoMetadata | null;
  resolve(value: DecisionSummary): void;
  reject(error: unknown): void;
}

function setup(path: string) {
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
