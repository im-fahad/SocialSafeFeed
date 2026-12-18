// @vitest-environment jsdom
// @vitest-environment-options {"url":"https://www.instagram.com/"}
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PLAYER_ATTR, STATE_ATTR } from '../../src/content/css';
import { FeedFilter } from '../../src/content/feed-filter';
import { buildInstagramCss } from '../../src/content/instagram/css';
import { INSTAGRAM_ITEMS } from '../../src/content/instagram/spec';
import { CARD_ATTR, PLAYER_PAGE_ATTR, PLAYER_VIDEO_ATTR } from '../../src/content/social/css';
import { Overlay } from '../../src/content/overlay';
import { SocialObserver } from '../../src/content/social/observer';
import { socialPlayer, socialTarget } from '../../src/content/social/player';
import { WatchGuard } from '../../src/content/watch-guard';
import type { DecisionSummary, FinalDecision, VideoMetadata } from '../../src/shared/types';

const R1 = 'DhFmpFsgefK';
const R2 = 'Dg2L4PnSyI4';
const P1 = 'Df147tCiAyB';
const IMG = 'https://scontent.cdninstagram.com/v/t51.2885-15/1_n.jpg?stp=dst-jpg';

/** Parses fixture markup without innerHTML (banned in this codebase). */
function nodes(html: string): Node[] {
  const parsed = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  return [...document.adoptNode(parsed.body).childNodes];
}

function render(html: string): void {
  document.body.replaceChildren(...nodes(html));
}

/** A profile grid: one link per tile, three tiles to a row (as logged-out profiles render). */
const grid = `
  <main><div><div>
    <a href="/sample_account/reel/${R1}/"><div><img src="${IMG}" alt="Kneading dough for a country loaf"></div></a>
    <a href="/sample_account/p/${P1}/"><div><img src="${IMG}" alt="A quiet beach at sunset"></div></a>
    <a href="/sample_account/reel/${R2}/"><div><img src="${IMG}" alt=""></div><span>12.5K</span></a>
  </div></div></main>`;

/** A feed post with a video: the picture is not a link, the time is. */
const feedPost = `
  <main><div>
    <article>
      <header><a href="/sample_account/"><img alt="sample_account's profile picture"></a><a href="/sample_account/">sample_account</a></header>
      <div><video></video></div>
      <div><span>Our science fair volcano, step by step</span></div>
      <a href="/p/${P1}/"><time>2h</time></a>
      <a href="/p/${P1}/c/18000000000000001/">1h</a>
    </article>
  </div></main>`;

function summary(videoId: string, decision: FinalDecision): DecisionSummary {
  return { videoId, decision, category: null, confidence: 0.9, reasonCode: 'no-category', reason: 'Not approved' };
}

afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
  document.documentElement.removeAttribute(PLAYER_PAGE_ATTR);
  history.replaceState(null, '', '/');
});

describe('Instagram cards', () => {
  it('makes each grid tile a card and reads its caption and account', () => {
    render(grid);
    INSTAGRAM_ITEMS.markCards(document);
    const cards = [...document.querySelectorAll(`[${CARD_ATTR}]`)];
    expect(cards.map((c) => c.getAttribute(CARD_ATTR))).toEqual([`ig:${R1}`, `ig:${P1}`, `ig:${R2}`]);
    const reel = INSTAGRAM_ITEMS.extractCard(cards[0]!).meta;
    expect(reel).toMatchObject({ videoId: `ig:${R1}`, title: 'Kneading dough for a country loaf', isShort: true, source: 'instagram-feed', thumbnailUrl: IMG });
    expect(reel?.channel.name).toBe('sample_account');
    expect(INSTAGRAM_ITEMS.extractCard(cards[1]!).meta?.isShort).toBe(false);
    // No caption: the tile's own text is all there is (here only a count, so nothing).
    expect(INSTAGRAM_ITEMS.extractCard(cards[2]!).meta).toMatchObject({ title: '', extraText: '12.5K' });
  });

  it('makes a feed post one card, comment links included, and reads its text', () => {
    render(feedPost);
    INSTAGRAM_ITEMS.markCards(document);
    const cards = [...document.querySelectorAll(`[${CARD_ATTR}]`)];
    expect(cards.map((c) => c.localName)).toEqual(['article']);
    const meta = INSTAGRAM_ITEMS.extractCard(cards[0]!).meta;
    expect(meta?.channel.name).toBe('sample_account');
    expect(meta?.extraText).toContain('Our science fair volcano, step by step');
  });

  it('classifies tiles and shows only the allowed one', async () => {
    vi.useFakeTimers();
    render(grid);
    const classify = vi.fn((items: VideoMetadata[], rulesVersion: string) =>
      Promise.resolve({ rulesVersion, decisions: items.map((m) => summary(m.videoId, m.title.includes('dough') ? 'ALLOWED' : 'BLOCKED')) }),
    );
    const filter = new FeedFilter({ items: INSTAGRAM_ITEMS.adapter(), classify, onRulesMismatch: vi.fn(), onExtensionGone: vi.fn(), onStatsChanged: vi.fn() });
    filter.configure({ enabled: true, rulesVersion: 'r1', batchTimeoutMs: 5_000 });
    const observer = new SocialObserver(INSTAGRAM_ITEMS, filter, { onVideoChanged: vi.fn(), onTick: vi.fn() });
    observer.start();
    await vi.advanceTimersByTimeAsync(500);
    const states = [...document.querySelectorAll(`[${CARD_ATTR}]`)].map((c) => c.getAttribute(STATE_ATTR));
    expect(states).toEqual(['allowed', 'blocked', 'blocked']);
    observer.stop();
  });
});

describe('Instagram stylesheet', () => {
  const css = buildInstagramCss();

  it('hides grid tiles, feed pictures and the page around a reel until allowed', () => {
    expect(css).toMatch(/a\[href\*="\/reel\/"\].*:has\(img/);
    expect(css).toContain('article :is(img, video, picture)');
    expect(css).toContain(`[${PLAYER_PAGE_ATTR}]:not([data-ysf-player="allowed"]) :is(main, [role="main"], [role="dialog"])`);
    for (const rule of css.split('\n').filter((line) => line.includes('{'))) expect(rule.startsWith('html:not([data-ysf-off])')).toBe(true);
  });

  it('hides the page around a reel with opacity, not visibility (the Reels tab stops following the reel in view under visibility:hidden)', () => {
    const rule = css.split('\n').find((line) => line.includes(`[${PLAYER_PAGE_ATTR}]:not(`));
    expect(rule).toContain('opacity: 0 !important');
    expect(rule).toContain('pointer-events: none !important');
    expect(rule).not.toContain('visibility');
  });
});

describe('Instagram Reels tab', () => {
  /** The Reels tab preloads several reels with no link to themselves; the URL names the one in view. */
  const tab = `
    <main><div>
      <div id="c1"><video id="v1"></video><a href="/sample_account/reels/">sample_account</a><span>Folding paper cranes for the class project</span></div>
      <div id="c2"><video id="v2"></video><a href="/other_account/reels/">other_account</a><span>Something else</span></div>
    </div></main>`;

  it('reads the reel from the URL and binds the reel in view', () => {
    history.replaceState(null, '', `/reels/${R1}/`);
    render(tab);
    const areas: Record<string, number> = { v1: 400_000, v2: 0 };
    const player = socialPlayer(INSTAGRAM_ITEMS, document, { visibleArea: (el) => areas[el.id] ?? 0 });
    const target = player.target(location)!;
    expect(target).toEqual({ videoId: `ig:${R1}`, isShort: true, source: 'instagram-player' });
    expect(document.documentElement.getAttribute(PLAYER_PAGE_ATTR)).toBe('reel');
    expect(player.playerShows(target)).toBe(true);
    expect(document.getElementById('v1')?.getAttribute(PLAYER_VIDEO_ATTR)).toBe(`ig:${R1}`);
    const meta = player.fallback(target);
    expect(meta?.channel.name).toBe('sample_account');
    expect(meta?.extraText).toContain('Folding paper cranes');
    expect(meta?.extraText).not.toContain('Something else');

    // Scrolled on before the URL changed: the next reel is not shown under this one's approval.
    areas['v1'] = 0;
    areas['v2'] = 400_000;
    expect(player.playerShows(target)).toBe(false);
  });

  it('pauses the next reel while it may not play, and binds the player to it once its address is allowed', async () => {
    vi.useFakeTimers();
    const pause = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
    history.replaceState(null, '', `/reels/${R1}/`);
    render(tab);
    const areas: Record<string, number> = { v1: 400_000, v2: 0 };
    const player = socialPlayer(INSTAGRAM_ITEMS, document, { visibleArea: (el) => areas[el.id] ?? 0 });
    const answers: ((decision: DecisionSummary) => void)[] = [];
    const classifyById = vi.fn(() => new Promise<DecisionSummary>((resolve) => answers.push(resolve)));
    const guard = new WatchGuard({ overlay: new Overlay(document), player, classifyById, onExtensionGone: vi.fn() });
    guard.configure({ enabled: true, rulesChanged: false });
    guard.start();
    await vi.advanceTimersByTimeAsync(0);
    answers[0]?.(summary(`ig:${R1}`, 'UNKNOWN'));
    await vi.advanceTimersByTimeAsync(0);

    // Skipped: Instagram scrolls on and starts the next reel before the address changes.
    areas['v1'] = 0;
    areas['v2'] = 400_000;
    const next = document.getElementById('v2') as HTMLVideoElement;
    Object.defineProperty(next, 'paused', { value: false, configurable: true });
    pause.mockClear();
    next.dispatchEvent(new Event('play'));
    expect(pause).toHaveBeenCalledTimes(1);

    // The address moves on; the reel is checked and allowed.
    history.replaceState(null, '', `/reels/${R2}/`);
    await vi.advanceTimersByTimeAsync(300);
    expect(classifyById).toHaveBeenCalledTimes(2);
    answers[1]?.(summary(`ig:${R2}`, 'ALLOWED'));
    await vi.advanceTimersByTimeAsync(0);
    expect(document.documentElement.getAttribute(PLAYER_ATTR)).toBe('allowed');
    expect(next.getAttribute(PLAYER_VIDEO_ATTR)).toBe(`ig:${R2}`);
    pause.mockClear();
    guard.enforcePlayback();
    expect(pause).not.toHaveBeenCalled();
    guard.stop();
    pause.mockRestore();
  });

  it('keeps pausing videos on pages that are not reel viewers', () => {
    history.replaceState(null, '', `/p/${P1}/`);
    render(tab);
    const pause = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
    const player = socialPlayer(INSTAGRAM_ITEMS, document, { visibleArea: () => 0 });
    const guard = new WatchGuard({ overlay: new Overlay(document), player, classifyById: vi.fn(() => new Promise<DecisionSummary>(() => undefined)), onExtensionGone: vi.fn() });
    guard.configure({ enabled: true, rulesChanged: false });
    guard.start();
    pause.mockClear();
    const video = document.getElementById('v2') as HTMLVideoElement;
    video.dispatchEvent(new Event('play'));
    expect(pause).toHaveBeenCalledTimes(1);
    expect(video.muted).toBe(false);
    guard.stop();
    pause.mockRestore();
  });

  it('treats post pages as video pages and other pages as none', () => {
    expect(socialTarget(INSTAGRAM_ITEMS, new URL(`https://www.instagram.com/p/${P1}/`))).toMatchObject({ videoId: `ig:${P1}`, isShort: false });
    expect(socialTarget(INSTAGRAM_ITEMS, new URL('https://www.instagram.com/sample_account/'))).toBeNull();
    expect(socialTarget(INSTAGRAM_ITEMS, new URL('https://www.instagram.com/reels/audio/1234567890/'))).toBeNull();
  });
});
