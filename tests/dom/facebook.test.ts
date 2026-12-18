// @vitest-environment jsdom
// @vitest-environment-options {"url":"https://www.facebook.com/watch/"}
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PLAYER_ATTR, STATE_ATTR } from '../../src/content/css';
import { CARD_ATTR, FB_PLAYER_PAGE_ATTR, PLAYER_VIDEO_ATTR, buildFacebookCss } from '../../src/content/facebook/css';
import { cardFor, extractCard, facebookItems, markCards, metadataNear, singleVideoId, verifyCard } from '../../src/content/facebook/items';
import { FacebookObserver } from '../../src/content/facebook/observer';
import { facebookPlayer, facebookTarget, linkedVideoId, unbindVideo } from '../../src/content/facebook/player';
import { FeedFilter } from '../../src/content/feed-filter';
import { Overlay } from '../../src/content/overlay';
import { WatchGuard, type GuardTarget } from '../../src/content/watch-guard';
import type { DecisionSummary, FinalDecision, VideoMetadata } from '../../src/shared/types';

const PAGE = '100015351257820';
const V1 = '1888637352331132';
const V2 = '1234567890123456';
const R1 = '987654321098765';
const THUMB = 'https://scontent.fdac1-1.fna.fbcdn.net/v/t15.5256-10/abc.jpg?stp=dst-jpg';

/** A tile as Facebook's Watch page renders it (logged out, December 2026). */
function watchTile(videoId: string, caption: string, pageName: string): string {
  return `
    <div role="listitem"><div><div>
      <a href="/${PAGE}/videos/${videoId}/?__so__=watch" role="link" aria-label="${caption}">
        <img src="${THUMB}" alt=""><span>0:25</span>
      </a>
      <div><span><a href="/${PAGE}/videos/${videoId}/?__so__=watch" role="link">${caption}</a></span></div>
      <div><a href="/watch/${PAGE}/" role="link">${pageName}</a><span>3.1M</span></div>
    </div></div></div>`;
}

function reelTile(reelId: string, text: string): string {
  return `<div role="listitem"><a href="/reel/${reelId}/" aria-label="reel"><img src="${THUMB}"><span>${text}</span></a></div>`;
}

/** Parses fixture markup without innerHTML (banned in this codebase). */
function nodes(html: string): Node[] {
  const parsed = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  return [...document.adoptNode(parsed.body).childNodes];
}

function render(html: string): void {
  document.body.replaceChildren(...nodes(html));
}

function summary(videoId: string, decision: FinalDecision): DecisionSummary {
  return { videoId, decision, category: null, confidence: 0.9, reasonCode: 'no-category', reason: 'Not approved' };
}

beforeEach(() => {
  history.replaceState(null, '', '/watch/');
});

afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
  for (const attr of [PLAYER_ATTR, FB_PLAYER_PAGE_ATTR]) document.documentElement.removeAttribute(attr);
});

describe('Facebook cards', () => {
  it('marks each Watch tile as one card, never the list around them', () => {
    render(`<div role="main" aria-label="Video"><div role="list">${watchTile(V1, 'Making bread at home', 'Baker Page')}${watchTile(V2, 'Another video', 'Other Page')}</div></div>`);
    const changes = markCards(document);
    const cards = [...document.querySelectorAll(`[${CARD_ATTR}]`)];
    expect(cards.map((c) => c.getAttribute(CARD_ATTR))).toEqual([`fb:${V1}`, `fb:${V2}`]);
    expect(cards.every((c) => c.getAttribute('role') === 'listitem')).toBe(true);
    expect(changes.marked).toHaveLength(2);
    expect(document.querySelector('[role="list"]')?.hasAttribute(CARD_ATTR)).toBe(false);
  });

  it('stops below a wrapper that holds two videos', () => {
    render(`<div role="feed"><div id="wrap"><div id="a"><a href="/reel/${R1}/"><img src="${THUMB}"></a></div><div id="b"><a href="/watch/?v=${V2}">x</a></div></div></div>`);
    markCards(document);
    expect(document.getElementById('a')?.getAttribute(CARD_ATTR)).toBe(`fb:${R1}`);
    expect(document.getElementById('b')?.getAttribute(CARD_ATTR)).toBe(`fb:${V2}`);
    expect(document.getElementById('wrap')?.hasAttribute(CARD_ATTR)).toBe(false);
  });

  it('ignores page, navigation and comment links', () => {
    render(`<div role="feed"><div id="post" role="article">
      <a href="/watch/${PAGE}/">Page</a><a href="/reel/?s=bookmark">Reels</a><a href="/watch/live/?ref=watch">Live</a>
      <a href="/watch/?v=${V1}&comment_id=55555">1d</a>
    </div></div>`);
    markCards(document);
    expect(document.querySelector(`[${CARD_ATTR}]`)).toBeNull();
    expect(singleVideoId(document.getElementById('post') as Element)).toBeNull();
  });

  it('uses the link itself when nothing around it qualifies', () => {
    render(`<div role="main"><a id="only" href="/reel/${R1}/"><img src="${THUMB}"></a><a href="/reel/${V2}/">other</a></div>`);
    const link = document.getElementById('only') as Element;
    expect(cardFor(link, `fb:${R1}`)).toBe(link);
  });

  it('re-points a recycled card and clears one that now shows two videos', () => {
    render(`<div role="list">${watchTile(V1, 'Bread', 'Baker Page')}</div>`);
    markCards(document);
    const card = document.querySelector(`[${CARD_ATTR}]`)!;
    for (const link of card.querySelectorAll(`a[href*="/videos/"]`)) link.setAttribute('href', `/${PAGE}/videos/${V2}/`);
    expect(verifyCard(card)).toBe(card);
    expect(card.getAttribute(CARD_ATTR)).toBe(`fb:${V2}`);

    card.append(...nodes(`<a href="/reel/${R1}/">reel</a>`));
    card.setAttribute(STATE_ATTR, 'allowed');
    const changes = { marked: [], cleared: [] as Element[] };
    expect(verifyCard(card, changes)).toBeNull();
    expect(card.hasAttribute(CARD_ATTR)).toBe(false);
    expect(card.hasAttribute(STATE_ATTR)).toBe(false);
    expect(changes.cleared).toEqual([card]);
  });

  it('reads caption, page name and thumbnail from a Watch tile', () => {
    render(`<div role="list">${watchTile(V1, 'Making bread at home', 'Baker Page')}</div>`);
    markCards(document);
    const { kind, meta } = extractCard(document.querySelector(`[${CARD_ATTR}]`)!);
    expect(kind).toBe('video');
    expect(meta).toMatchObject({
      videoId: `fb:${V1}`,
      title: 'Making bread at home',
      channel: { name: 'Baker Page', handle: null, id: null },
      extraText: '',
      isShort: false,
      source: 'facebook-feed',
      thumbnailUrl: THUMB,
    });
  });

  it('reads a reel tile without a caption: page name, short, text as the only clue', () => {
    render(`<div role="list">${reelTile(R1, 'Cooking Page 2.9K')}</div>`);
    markCards(document);
    const { meta } = extractCard(document.querySelector(`[${CARD_ATTR}]`)!);
    expect(meta?.isShort).toBe(true);
    expect(meta?.title).toBe('Cooking Page 2.9K');
    expect(meta?.channel.name).toBe('Cooking Page');
  });

  it('reads the page name of a reel tile whose name and count are separate spans', () => {
    // Live markup: <span>Page name<span>592</span></span>, so textContent is "Page name592".
    render(`<div role="list"><div role="listitem"><a href="/reel/${R1}/" aria-label="reel"><img src="${THUMB}">
      <div aria-label="Cooking Page's reels"><span>Cooking Page<span>592</span></span></div></a></div></div>`);
    markCards(document);
    const { meta } = extractCard(document.querySelector(`[${CARD_ATTR}]`)!);
    expect(meta?.channel.name).toBe('Cooking Page');
  });

  it('reads the post text of a feed post and drops images from other hosts', () => {
    render(`<div role="feed"><div role="article">
      <h3><a href="/bakerpage">Baker Page</a></h3>
      <div data-ad-preview="message">How we bake sourdough every morning</div>
      <img src="https://evil.example/x.jpg">
      <a href="/watch/?v=${V1}">2h</a><video></video>
    </div></div>`);
    markCards(document);
    const { meta } = extractCard(document.querySelector(`[${CARD_ATTR}]`)!);
    expect(meta?.channel.name).toBe('Baker Page');
    expect(meta?.description).toBe('How we bake sourdough every morning');
    expect(meta?.title).toBe('');
    expect(meta?.extraText).toContain('sourdough');
    expect(meta?.thumbnailUrl).toBeUndefined();
  });

  it('idOf reads the current video straight from the markup', () => {
    render(`<div role="list">${watchTile(V1, 'Bread', 'Baker')}</div>`);
    markCards(document);
    const card = document.querySelector(`[${CARD_ATTR}]`)!;
    expect(facebookItems().idOf(card)).toBe(`fb:${V1}`);
  });
});

describe('Facebook stylesheet', () => {
  const css = buildFacebookCss();

  it('scopes every rule to filtering being on', () => {
    const rules = css.split('\n').filter((line) => line.includes('{'));
    expect(rules.length).toBeGreaterThanOrEqual(6);
    for (const rule of rules) expect(rule.startsWith('html:not([data-ysf-off])')).toBe(true);
  });

  it('hides videos, thumbnails, pending cards and the player page body until allowed', () => {
    expect(css).toContain('video:not([data-ysf="allowed"] video, [data-ysf-player-video])');
    expect(css).toContain(':not([data-ysf-player="allowed"]) video[data-ysf-player-video]');
    expect(css).toMatch(/a\[href\*="\/reel\/"\].*:has\(img/);
    expect(css).toContain('[data-ysf-card]:not([data-ysf="allowed"])');
    expect(css).toContain('[data-ysf-social-player]:not([data-ysf-player="allowed"]) :is([role="main"])');
  });
});

describe('FacebookObserver with FeedFilter', () => {
  function setup(decide: (meta: VideoMetadata) => FinalDecision) {
    const classify = vi.fn((items: VideoMetadata[], rulesVersion: string) =>
      Promise.resolve({ rulesVersion, decisions: items.map((m) => summary(m.videoId, decide(m))) }),
    );
    const filter = new FeedFilter({
      items: facebookItems(),
      classify,
      onRulesMismatch: vi.fn(),
      onExtensionGone: vi.fn(),
      onStatsChanged: vi.fn(),
    });
    filter.configure({ enabled: true, rulesVersion: 'r1', batchTimeoutMs: 5_000 });
    const observer = new FacebookObserver(filter, { onVideoChanged: vi.fn(), onTick: vi.fn() });
    return { filter, observer, classify };
  }

  it('classifies tiles and shows only the allowed one', async () => {
    vi.useFakeTimers();
    render(`<div role="main"><div role="list">${watchTile(V1, 'Bread', 'Baker')}${watchTile(V2, 'Bad', 'Other')}</div></div>`);
    const { observer, classify } = setup((m) => (m.videoId === `fb:${V1}` ? 'ALLOWED' : 'BLOCKED'));
    observer.start();
    await vi.advanceTimersByTimeAsync(500);
    const states = [...document.querySelectorAll(`[${CARD_ATTR}]`)].map((c) => c.getAttribute(STATE_ATTR));
    expect(states).toEqual(['allowed', 'blocked']);
    expect(classify).toHaveBeenCalled();
    observer.stop();
  });

  it('marks a new tile before the browser paints it', async () => {
    render(`<div role="main"><div role="list" id="list"></div></div>`);
    const { observer } = setup(() => 'ALLOWED');
    observer.start();
    document.getElementById('list')?.append(...nodes(watchTile(V1, 'Bread', 'Baker')));
    await Promise.resolve(); // MutationObserver callbacks run as a microtask
    expect(document.querySelector('[role="listitem"]')?.getAttribute(CARD_ATTR)).toBe(`fb:${V1}`);
    observer.stop();
  });

  it('never applies a late decision to an element that stopped being a card', async () => {
    vi.useFakeTimers();
    render(`<div role="main"><div role="list">${watchTile(V1, 'Bread', 'Baker')}</div></div>`);
    let release: (() => void) | undefined;
    const filter = new FeedFilter({
      items: facebookItems(),
      classify: (items, rulesVersion) =>
        new Promise((resolve) => {
          release = () => resolve({ rulesVersion, decisions: items.map((m) => summary(m.videoId, 'ALLOWED')) });
        }),
      onRulesMismatch: vi.fn(),
      onExtensionGone: vi.fn(),
      onStatsChanged: vi.fn(),
    });
    filter.configure({ enabled: true, rulesVersion: 'r1', batchTimeoutMs: 5_000 });
    const observer = new FacebookObserver(filter, { onVideoChanged: vi.fn(), onTick: vi.fn() });
    observer.start();
    await vi.advanceTimersByTimeAsync(300);
    const card = document.querySelector('[role="listitem"]')!;
    expect(card.getAttribute(STATE_ATTR)).toBe('pending');
    // The tile now also links to a second video: it is no longer one item.
    card.append(...nodes(`<a href="/reel/${R1}/"><img src="${THUMB}"></a>`));
    await vi.advanceTimersByTimeAsync(0);
    expect(card.hasAttribute(CARD_ATTR)).toBe(false);
    release?.();
    await vi.advanceTimersByTimeAsync(0);
    expect(card.getAttribute(STATE_ATTR)).not.toBe('allowed');
    observer.stop();
  });
});

describe('Facebook player', () => {
  it('reads the target from reel, watch and video URLs', () => {
    const at = (path: string) => facebookTarget(new URL(path, 'https://www.facebook.com'));
    expect(at(`/reel/${R1}/`)).toEqual({ videoId: `fb:${R1}`, isShort: true, source: 'facebook-player' });
    expect(at(`/watch/?v=${V1}`)).toEqual({ videoId: `fb:${V1}`, isShort: false, source: 'facebook-player' });
    expect(at(`/${PAGE}/videos/${V1}/`)?.videoId).toBe(`fb:${V1}`);
    expect(at('/watch/')).toBeNull();
    expect(at('/reel/')).toBeNull();
  });

  function stage(path: string, html: string, areas: Record<string, number>) {
    history.replaceState(null, '', path);
    render(html);
    return facebookPlayer(document, { visibleArea: (el) => areas[el.id] ?? 0 });
  }

  it('binds the most visible video once per visit and marks the player page', () => {
    const player = stage(`/reel/${R1}/`, `<div role="main"><video id="v1"></video><video id="v2"></video></div>`, { v1: 300_000, v2: 50_000 });
    const target = player.target(location)!;
    expect(document.documentElement.getAttribute(FB_PLAYER_PAGE_ATTR)).toBe('reel');
    expect(player.playerShows(target)).toBe(true);
    expect(document.getElementById('v1')?.getAttribute(PLAYER_VIDEO_ATTR)).toBe(`fb:${R1}`);
    expect(player.mainVideo(target)?.id).toBe('v1');

  });

  it('binds a new element after the URL moves on, and unbinds the old one', () => {
    const areas: Record<string, number> = { v1: 300_000 };
    const player = stage(`/reel/${R1}/`, `<div role="main"><video id="v1"></video><video id="v2"></video></div>`, areas);
    const first = player.target(location)!;
    expect(player.playerShows(first)).toBe(true);

    history.replaceState(null, '', `/reel/${V2}/`);
    const second = player.target(location)!;
    expect(player.playerShows(second)).toBe(false); // v1, bound to the previous reel, is still on screen
    areas['v1'] = 0;
    areas['v2'] = 300_000;
    expect(player.playerShows(second)).toBe(true);
    expect(document.getElementById('v2')?.getAttribute(PLAYER_VIDEO_ATTR)).toBe(`fb:${V2}`);
    expect(document.getElementById('v1')?.hasAttribute(PLAYER_VIDEO_ATTR)).toBe(false);
  });

  it('does not bind more than one fresh element in a visit', () => {
    const areas: Record<string, number> = { v1: 300_000 };
    const player = stage(`/reel/${R1}/`, `<div role="main"><video id="v1"></video><video id="v2"></video></div>`, areas);
    const target = player.target(location)!;
    expect(player.playerShows(target)).toBe(true);
    areas['v1'] = 0;
    areas['v2'] = 300_000;
    expect(player.playerShows(target)).toBe(false);
    expect(document.getElementById('v2')?.hasAttribute(PLAYER_VIDEO_ATTR)).toBe(false);
  });

  it('refuses a video whose own links point at another video', () => {
    const player = stage(
      `/${PAGE}/videos/${V1}/`,
      `<div role="main"><div><div><video id="v1"></video></div><a href="/${PAGE}/videos/${V2}/">Other</a></div></div>`,
      { v1: 300_000 },
    );
    const target = player.target(location)!;
    expect(linkedVideoId(document.getElementById('v1') as Element)).toBe(`fb:${V2}`);
    expect(player.playerShows(target)).toBe(false);
  });

  it('rebinds when the links around a reused element name the new video', () => {
    const player = stage(
      `/${PAGE}/videos/${V1}/`,
      `<div role="main"><div><div><video id="v1"></video></div><a href="/${PAGE}/videos/${V1}/">Bread</a></div></div>`,
      { v1: 300_000 },
    );
    const target = player.target(location)!;
    expect(player.playerShows(target)).toBe(true);
    expect(unbindVideo(document.getElementById('v1') as Element)).toBe(true);
    expect(player.playerShows(target)).toBe(true);
  });

  it('lets only the bound, allowed video and videos in allowed cards play', () => {
    const player = stage(
      `/reel/${R1}/`,
      `<div role="main"><video id="v1"></video></div><div ${CARD_ATTR}="fb:${V1}" ${STATE_ATTR}="allowed"><video id="card"></video></div><video id="loose"></video>`,
      { v1: 300_000 },
    );
    const target = player.target(location)!;
    player.playerShows(target);
    const media = (id: string) => document.getElementById(id) as HTMLMediaElement;
    expect(player.mayPlay?.(media('v1'), true)).toBe(true);
    expect(player.mayPlay?.(media('v1'), false)).toBe(false);
    expect(player.mayPlay?.(media('card'), false)).toBe(true);
    expect(player.mayPlay?.(media('loose'), true)).toBe(false);
  });

  it('reads caption and page name around the player for the fallback', () => {
    const player = stage(
      `/${PAGE}/videos/${V1}/`,
      `<div role="main"><div id="wrap"><div><video id="v1"></video></div>
        <span><a href="/${PAGE}/videos/${V1}/">Making bread at home</a></span><a href="/bakerpage">Baker Page</a>
      </div><div><video id="other"></video></div></div>`,
      { v1: 300_000 },
    );
    const target = player.target(location)!;
    player.playerShows(target);
    const meta = player.fallback(target);
    expect(meta).toMatchObject({ videoId: `fb:${V1}`, title: 'Making bread at home', isShort: false, source: 'facebook-player' });
    expect(meta?.channel.name).toBe('Baker Page');
    expect(metadataNear(document.getElementById('other') as Element, `fb:${V1}`, false)).toBeNull();
  });

  it('clears the player-page flag on feed pages', () => {
    const player = stage(`/reel/${R1}/`, '', {});
    player.target(location);
    expect(document.documentElement.hasAttribute(FB_PLAYER_PAGE_ATTR)).toBe(true);
    history.replaceState(null, '', '/watch/');
    expect(player.target(location)).toBeNull();
    expect(document.documentElement.hasAttribute(FB_PLAYER_PAGE_ATTR)).toBe(false);
  });
});

describe('WatchGuard on Facebook reels', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
  });

  function setup(decision: FinalDecision) {
    history.replaceState(null, '', `/reel/${R1}/`);
    render(`<div role="main"><video id="v1"></video><div aria-label="Next card" role="button" id="next"></div></div>`);
    const player = facebookPlayer(document, { visibleArea: (el) => (el.id === 'v1' ? 300_000 : 0) });
    const overlay = new Overlay(document);
    const classifyById = vi.fn((target: GuardTarget) => Promise.resolve(summary(target.videoId, decision)));
    const guard = new WatchGuard({ overlay, player, classifyById, onExtensionGone: vi.fn() });
    guard.configure({ enabled: true, rulesChanged: false });
    guard.start();
    return { guard, classifyById, overlay };
  }

  it('shows an allowed reel and binds its player', async () => {
    const { guard, classifyById } = setup('ALLOWED');
    await vi.advanceTimersByTimeAsync(0);
    expect(classifyById).toHaveBeenCalledWith({ videoId: `fb:${R1}`, isShort: true, source: 'facebook-player' }, null);
    expect(document.documentElement.getAttribute(PLAYER_ATTR)).toBe('allowed');
    expect(document.getElementById('v1')?.getAttribute(PLAYER_VIDEO_ATTR)).toBe(`fb:${R1}`);
    guard.stop();
  });

  it('skips a reel that is not approved by pressing Facebook’s next button', async () => {
    const { guard } = setup('UNKNOWN');
    const click = vi.fn();
    document.getElementById('next')?.addEventListener('click', click);
    await vi.advanceTimersByTimeAsync(0);
    expect(document.documentElement.hasAttribute(PLAYER_ATTR)).toBe(false);
    expect(click).toHaveBeenCalledTimes(1);
    guard.stop();
  });
});
