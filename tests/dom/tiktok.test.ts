// @vitest-environment jsdom
// @vitest-environment-options {"url":"https://www.tiktok.com/"}
import { afterEach, describe, expect, it, vi } from 'vitest';
import { STATE_ATTR } from '../../src/content/css';
import { FeedFilter } from '../../src/content/feed-filter';
import { CARD_ATTR, PLAYER_PAGE_ATTR, PLAYER_VIDEO_ATTR } from '../../src/content/social/css';
import { FeedSkipper } from '../../src/content/social/feed-skipper';
import { currentCard } from '../../src/content/social/main';
import { SocialObserver } from '../../src/content/social/observer';
import { socialPlayer, socialTarget } from '../../src/content/social/player';
import { buildTikTokCss } from '../../src/content/tiktok/css';
import { FEED_ITEM_SELECTOR } from '../../src/content/tiktok/selectors';
import { TIKTOK_ITEMS, sameCaption } from '../../src/content/tiktok/spec';
import { Overlay } from '../../src/content/overlay';
import { SKIP_CONFIRM_MS, SKIP_LIMIT, WatchGuard } from '../../src/content/watch-guard';
import type { DecisionSummary, FinalDecision, VideoMetadata } from '../../src/shared/types';

const V1 = '7000000000000000001';
const V2 = '7000000000000000002';
const V3 = '7000000000000000003';
const POSTER = 'https://p16-sign-va.tiktokcdn.com/obj/tos-maliva-p-0068/poster.jpeg';

function nodes(html: string): Node[] {
  const parsed = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  return [...document.adoptNode(parsed.body).childNodes];
}

function render(html: string): void {
  document.body.replaceChildren(...nodes(html));
}

/** One For You item as TikTok renders it: no links, the id on the player elements, the caption on the poster. */
const feedItem = (n: number, id: string, caption: string): string => `
  <article data-e2e="recommend-list-item-container" id="one-column-item-${n}">
    <div><section id="media-card-${n}" data-e2e="feed-video" data-player-item-id="${id}">
      <div><img src="${POSTER}" alt="${caption}"></div>
      <div id="xgwrapper-0-${id}"><video id="v${n}"></video></div>
    </section></div>
  </article>`;

/** The caption layer TikTok draws over the video in view, outside every item. */
const chrome = (caption: string): string => `
  <div data-e2e="anchoring-chrome-host" id="chrome">
    <div data-e2e="anchoring-description-layer">
      <a href="/@sample_creator">sample_creator</a>
      <div data-e2e="video-desc"><span>${caption}</span></div>
    </div>
  </div>`;

const forYou = `
  <main><div id="column-list-container">
    ${feedItem(0, V1, 'Folding a paper crane step by step')}
    ${feedItem(1, V2, 'Late night snack ideas you have to try')}
  </div></main>
  ${chrome('Folding a paper crane step by step')}`;

function summary(videoId: string, decision: FinalDecision): DecisionSummary {
  return { videoId, decision, category: null, confidence: 0.9, reasonCode: 'no-category', reason: 'Not approved' };
}

afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
  document.documentElement.removeAttribute(PLAYER_PAGE_ATTR);
  history.replaceState(null, '', '/');
});

describe('TikTok For You', () => {
  it('makes each feed item a card from its player ids and reads the caption from the poster', () => {
    render(forYou);
    TIKTOK_ITEMS.markCards(document);
    const cards = [...document.querySelectorAll(`[${CARD_ATTR}]`)];
    expect(cards.map((c) => [c.id, c.getAttribute(CARD_ATTR)])).toEqual([
      ['one-column-item-0', `tt:${V1}`],
      ['one-column-item-1', `tt:${V2}`],
    ]);
    const first = TIKTOK_ITEMS.extractCard(cards[0]!).meta;
    expect(first).toMatchObject({ videoId: `tt:${V1}`, title: 'Folding a paper crane step by step', isShort: true, source: 'tiktok-feed' });
    // The caption layer shows this video's caption: its account is credited to it.
    expect(first?.channel.name).toBe('sample_creator');
    // The layer shows another video's caption: nothing from it is used.
    const second = TIKTOK_ITEMS.extractCard(cards[1]!).meta;
    expect(second).toMatchObject({ title: 'Late night snack ideas you have to try', description: '' });
    expect(second?.channel.name).toBe('');
  });

  it('classifies feed items and shows only the allowed one', async () => {
    vi.useFakeTimers();
    render(forYou);
    const classify = vi.fn((items: VideoMetadata[], rulesVersion: string) =>
      Promise.resolve({ rulesVersion, decisions: items.map((m) => summary(m.videoId, m.title.includes('crane') ? 'ALLOWED' : 'BLOCKED')) }),
    );
    const filter = new FeedFilter({ items: TIKTOK_ITEMS.adapter(), classify, onRulesMismatch: vi.fn(), onExtensionGone: vi.fn(), onStatsChanged: vi.fn() });
    filter.configure({ enabled: true, rulesVersion: 'r1', batchTimeoutMs: 5_000 });
    const observer = new SocialObserver(TIKTOK_ITEMS, filter, { onVideoChanged: vi.fn(), onTick: vi.fn() });
    observer.start();
    await vi.advanceTimersByTimeAsync(500);
    expect(document.getElementById('one-column-item-0')?.getAttribute(STATE_ATTR)).toBe('allowed');
    expect(document.getElementById('one-column-item-1')?.getAttribute(STATE_ATTR)).toBe('blocked');

    // TikTok reuses an item for another video by changing its player ids: it is checked again.
    const section = document.getElementById('media-card-0')!;
    section.setAttribute('data-player-item-id', V3);
    document.getElementById(`xgwrapper-0-${V1}`)!.id = `xgwrapper-0-${V3}`;
    await vi.advanceTimersByTimeAsync(500);
    expect(document.getElementById('one-column-item-0')?.getAttribute(CARD_ATTR)).toBe(`tt:${V3}`);
    expect(classify).toHaveBeenCalledWith(expect.arrayContaining([expect.objectContaining({ videoId: `tt:${V3}` })]), 'r1');
    observer.stop();
  });

  it('finds the card most in view, which decides whether the caption layer shows', () => {
    render(forYou);
    TIKTOK_ITEMS.markCards(document);
    const areas: Record<string, number> = { 'one-column-item-0': 100, 'one-column-item-1': 500_000 };
    expect(currentCard(document, (el) => areas[el.id] ?? 0)?.id).toBe('one-column-item-1');
    expect(currentCard(document, () => 0)).toBeNull();
  });

  it('counts a feed item in view as current even before TikTok gives it its video', () => {
    render(forYou);
    document.getElementById('v0')?.remove();
    TIKTOK_ITEMS.markCards(document);
    const areas: Record<string, number> = { 'one-column-item-0': 500_000, 'one-column-item-1': 100 };
    const area = (el: Element): number => areas[el.id] ?? 0;
    expect(currentCard(document, area)?.id).toBe('one-column-item-1');
    expect(currentCard(document, area, FEED_ITEM_SELECTOR)?.id).toBe('one-column-item-0');
  });
});

describe('Videos TikTok hands on to the next item', () => {
  it('pauses a video still playing in an item that is not allowed, and leaves an allowed one playing', () => {
    render(forYou);
    TIKTOK_ITEMS.markCards(document);
    document.getElementById('one-column-item-0')?.setAttribute(STATE_ATTR, 'allowed');
    document.getElementById('one-column-item-1')?.setAttribute(STATE_ATTR, 'blocked');
    const pause = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(function (this: HTMLMediaElement) {
      Object.defineProperty(this, 'paused', { value: true, configurable: true });
    });
    for (const id of ['v0', 'v1']) Object.defineProperty(document.getElementById(id), 'paused', { value: false, configurable: true });
    const player = socialPlayer(TIKTOK_ITEMS, document, { visibleArea: () => 0 });
    const guard = new WatchGuard({ overlay: new Overlay(document), player, classifyById: vi.fn(), onExtensionGone: vi.fn() });
    guard.configure({ enabled: true, rulesChanged: false });

    // TikTok moved the playing video on to the next item: no "play" event comes.
    guard.enforcePlayback();
    expect(pause).toHaveBeenCalledTimes(1);
    expect((document.getElementById('v1') as HTMLVideoElement).paused).toBe(true);
    expect((document.getElementById('v0') as HTMLVideoElement).paused).toBe(false);
    pause.mockRestore();
  });
});

describe('Skipping in the For You feed', () => {
  function setup() {
    let now = 0;
    const press = vi.fn();
    const overlay = { showBlocked: vi.fn(), hide: vi.fn() };
    const skipper = new FeedSkipper({ overlay, nextControl: () => press, nouns: 'videos', home: vi.fn(), now: () => now });
    const item = (id: string, state: string | null): Element => {
      const el = document.createElement('article');
      el.setAttribute(CARD_ATTR, `tt:${id}`);
      if (state) el.setAttribute(STATE_ATTR, state);
      return el;
    };
    return { press, overlay, skipper, item, advance: (ms: number) => (now += ms) };
  }
  const FEED = 'https://www.tiktok.com/foryou';

  it('presses next for an item that is not allowed, once more if TikTok does not move, then waits', () => {
    const { press, skipper, item, advance } = setup();
    const blocked = item(V1, 'blocked');
    skipper.update(blocked, FEED);
    expect(press).toHaveBeenCalledTimes(1);
    advance(SKIP_CONFIRM_MS - 1);
    skipper.update(blocked, FEED);
    expect(press).toHaveBeenCalledTimes(1);
    advance(1);
    skipper.update(blocked, FEED);
    expect(press).toHaveBeenCalledTimes(2);
    advance(SKIP_CONFIRM_MS * 3);
    skipper.update(blocked, FEED);
    expect(press).toHaveBeenCalledTimes(2);
  });

  it('waits for items still being checked and leaves allowed ones alone', () => {
    const { press, skipper, item } = setup();
    skipper.update(item(V1, 'pending'), FEED);
    skipper.update(item(V2, null), FEED);
    skipper.update(item(V3, 'allowed'), FEED);
    skipper.update(null, FEED);
    expect(press).not.toHaveBeenCalled();
    skipper.update(item(V1, 'unknown'), FEED);
    skipper.update(item(V2, 'error'), FEED);
    expect(press).toHaveBeenCalledTimes(2);
  });

  it('stops after the limit and asks, and an allowed item starts the count again', () => {
    const { press, overlay, skipper, item } = setup();
    const id = (n: number): string => `70000000000000010${String(n).padStart(2, '0')}`;
    for (let n = 0; n < SKIP_LIMIT; n++) skipper.update(item(id(n), 'blocked'), FEED);
    expect(press).toHaveBeenCalledTimes(SKIP_LIMIT);
    skipper.update(item(id(SKIP_LIMIT), 'blocked'), FEED);
    expect(press).toHaveBeenCalledTimes(SKIP_LIMIT);
    expect(overlay.showBlocked).toHaveBeenCalledWith('No approved videos nearby', `The last ${SKIP_LIMIT} videos were not on your approved list.`, expect.any(Array));

    // "Keep looking" goes on from the item in view.
    const actions = overlay.showBlocked.mock.calls[0]?.[2] as { label: string; run: () => void }[];
    actions.find((a) => a.label === 'Keep looking')?.run();
    expect(overlay.hide).toHaveBeenCalled();
    skipper.update(item(id(SKIP_LIMIT), 'blocked'), FEED);
    expect(press).toHaveBeenCalledTimes(SKIP_LIMIT + 1);

    skipper.update(item(V1, 'allowed'), FEED);
    expect(skipper.skipped).toBe(0);
  });

  it('starts again on another page, and closes its question there', () => {
    const { overlay, skipper, item } = setup();
    const id = (n: number): string => `70000000000000020${String(n).padStart(2, '0')}`;
    for (let n = 0; n <= SKIP_LIMIT; n++) skipper.update(item(id(n), 'blocked'), FEED);
    expect(overlay.showBlocked).toHaveBeenCalledTimes(1);
    skipper.leave();
    expect(overlay.hide).toHaveBeenCalledTimes(1);
    expect(skipper.skipped).toBe(0);
    skipper.update(item(V1, 'blocked'), FEED);
    skipper.update(item(V2, 'blocked'), `${FEED}?lang=en`);
    expect(skipper.skipped).toBe(1);
  });
});

describe('TikTok grids', () => {
  it('makes an Explore tile a card from its link', () => {
    render(`
      <main><div>
        <div data-e2e="explore-item"><button>
          <a href="https://www.tiktok.com/@sample_creator/video/${V1}"><img src="${POSTER}" alt="Sourdough scoring patterns created by sample_creator"></a>
        </button></div>
        <div data-e2e="explore-item"><button>
          <a href="https://www.tiktok.com/@sample_creator/photo/${V2}"><img src="${POSTER}" alt="Garden photos"></a>
        </button></div>
      </div></main>`);
    TIKTOK_ITEMS.markCards(document);
    const cards = [...document.querySelectorAll(`[${CARD_ATTR}]`)];
    expect(cards.map((c) => c.getAttribute('data-e2e'))).toEqual(['explore-item', 'explore-item']);
    const meta = TIKTOK_ITEMS.extractCard(cards[0]!).meta;
    expect(meta).toMatchObject({ videoId: `tt:${V1}`, title: 'Sourdough scoring patterns created by sample_creator', isShort: true, thumbnailUrl: POSTER });
    expect(meta?.channel.name).toBe('sample_creator');
    // A photo post is filtered too, but it is not a short video.
    expect(TIKTOK_ITEMS.extractCard(cards[1]!).meta?.isShort).toBe(false);
  });
});

describe('TikTok video page', () => {
  /** The video page preloads the videos around the one in the URL, each in its own player. */
  const page = `
    <main><div>
      <div id="c1"><div><img alt="Folding a paper crane step by step"></div><div id="xgwrapper-10-${V1}"><video id="p1"></video></div></div>
      <div id="c2"><div><img alt="Something else entirely"></div><div id="xgwrapper-10-${V2}"><video id="p2"></video></div></div>
    </div></main>
    ${chrome('Folding a paper crane step by step')}`;

  it('binds the video in view only when its player names the URL video', () => {
    history.replaceState(null, '', `/@sample_creator/video/${V1}`);
    render(page);
    const areas: Record<string, number> = { p1: 400_000, p2: 0 };
    const player = socialPlayer(TIKTOK_ITEMS, document, { visibleArea: (el) => areas[el.id] ?? 0 });
    const target = player.target(location)!;
    expect(target).toEqual({ videoId: `tt:${V1}`, isShort: true, source: 'tiktok-player' });
    expect(document.documentElement.getAttribute(PLAYER_PAGE_ATTR)).toBe('reel');
    expect(TIKTOK_ITEMS.linkedItemId(document.getElementById('p1')!)).toBe(`tt:${V1}`);
    expect(player.playerShows(target)).toBe(true);
    expect(document.getElementById('p1')?.getAttribute(PLAYER_VIDEO_ATTR)).toBe(`tt:${V1}`);

    const meta = player.fallback(target);
    expect(meta).toMatchObject({ title: 'Folding a paper crane step by step', source: 'tiktok-player' });
    expect(meta?.channel.name).toBe('sample_creator');

    // "Next video" before the URL changes: the next player names another video, so it is not shown.
    areas['p1'] = 0;
    areas['p2'] = 400_000;
    expect(player.playerShows(target)).toBe(false);
    expect(document.getElementById('p2')?.hasAttribute(PLAYER_VIDEO_ATTR)).toBe(false);
  });

  it('reads video and photo pages, and nothing else, as targets', () => {
    const at = (path: string) => socialTarget(TIKTOK_ITEMS, new URL(`https://www.tiktok.com${path}`));
    expect(at(`/@sample_creator/video/${V1}`)).toMatchObject({ videoId: `tt:${V1}`, isShort: true });
    expect(at(`/@sample_creator/photo/${V1}`)).toMatchObject({ videoId: `tt:${V1}`, isShort: false });
    expect(at('/foryou')).toBeNull();
    expect(at('/@sample_creator')).toBeNull();
  });
});

describe('sameCaption', () => {
  it.each([
    ['Folding a paper crane step by step', 'folding a  paper crane step by step', true],
    ['Folding a paper crane step by step', 'Folding a paper crane…', true],
    ['Folding a paper crane…', 'Folding a paper crane step by step', true],
    ['Cute', 'Cute dance trend', false],
    ['Folding a paper crane', 'Something else entirely', false],
    ['', '', false],
  ])('%j and %j: %s', (a, b, expected) => {
    expect(sameCaption(a, b)).toBe(expected);
  });
});

describe('TikTok stylesheet', () => {
  const css = buildTikTokCss();

  it('hides the shared caption layer unless the video in view is allowed', () => {
    expect(css).toContain(':not([data-ysf-current="allowed"]) :is([data-e2e="anchoring-chrome-host"])');
    expect(css).toContain('[data-e2e="recommend-list-item-container"] :is(img, picture)');
    // Feed items that are not allowed keep their place, so TikTok can scroll past them.
    expect(css).toContain(':is([data-ysf="blocked"], [data-ysf="unknown"], [data-ysf="error"]):not([data-e2e="recommend-list-item-container"]) { display: none');
    for (const rule of css.split('\n').filter((line) => line.includes('{'))) expect(rule.startsWith('html:not([data-ysf-off])')).toBe(true);
  });
});
