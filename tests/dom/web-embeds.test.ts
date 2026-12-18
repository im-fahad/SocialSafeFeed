// @vitest-environment jsdom
// @vitest-environment-options {"url":"https://www.example.com/articles/1"}
import { afterEach, describe, expect, it, vi } from 'vitest';
import { STATE_ATTR, VIDEO_ATTR } from '../../src/content/css';
import { buildEmbedCss } from '../../src/content/embed/css';
import { topHost } from '../../src/content/embed/index';
import { ExtensionGoneError } from '../../src/content/messaging';
import { buildWebCss } from '../../src/content/web/css';
import { EmbedFilter, embedFallback, embedRef } from '../../src/content/web/embeds';
import type { DecisionSummary, FinalDecision } from '../../src/shared/types';

const ID = 'dQw4w9WgXcQ';
const ID2 = 'aaaaaaaaaaa';

/** Parses fixture markup without innerHTML (banned in this codebase). */
function nodes(html: string): Node[] {
  const parsed = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  return [...document.adoptNode(parsed.body).childNodes];
}

function el(html: string): Element {
  const [first] = nodes(html);
  if (!(first instanceof Element)) throw new Error('fixture is not an element');
  return first;
}

function summary(videoId: string, decision: FinalDecision): DecisionSummary {
  return { videoId, decision, category: null, confidence: 0.9, reasonCode: 'no-category', reason: 'r' };
}

afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

describe('embedRef', () => {
  it('reads YouTube players, lite-youtube and thumbnails', () => {
    expect(embedRef(el(`<iframe src="https://www.youtube.com/embed/${ID}?rel=0"></iframe>`))).toEqual({ videoId: ID });
    expect(embedRef(el(`<iframe src="https://www.youtube-nocookie.com/embed/${ID}"></iframe>`))).toEqual({ videoId: ID });
    expect(embedRef(el(`<lite-youtube videoid="${ID}"></lite-youtube>`))).toEqual({ videoId: ID });
    expect(embedRef(el(`<img src="https://i.ytimg.com/vi/${ID}/hqdefault.jpg">`))).toEqual({ videoId: ID });
    expect(embedRef(el(`<img src="https://i.ytimg.com/vi_webp/${ID}/maxresdefault.webp">`))).toEqual({ videoId: ID });
  });

  it('treats playlists and anything else as impossible to check', () => {
    expect(embedRef(el(`<iframe src="https://www.youtube.com/embed/videoseries?list=PL123"></iframe>`))).toEqual({ videoId: null, reason: 'playlist' });
    expect(embedRef(el(`<iframe src="https://www.youtube.com/embed/${ID}?list=PL123"></iframe>`))).toMatchObject({ reason: 'playlist' });
    expect(embedRef(el(`<lite-youtube playlistid="PL1" videoid="${ID}"></lite-youtube>`))).toMatchObject({ reason: 'playlist' });
    expect(embedRef(el(`<iframe src="https://evil.example/embed/${ID}"></iframe>`))).toMatchObject({ videoId: null });
    expect(embedRef(el(`<img src="https://evil.example/vi/${ID}/x.jpg">`))).toMatchObject({ videoId: null });
  });
});

describe('embedFallback', () => {
  it('uses a real title and ignores the generic ones sites give every player', () => {
    expect(embedFallback(el(`<iframe title="YouTube video player"></iframe>`), ID)).toBeNull();
    expect(embedFallback(el(`<iframe title="How volcanoes form"></iframe>`), ID)).toMatchObject({ videoId: ID, title: 'How volcanoes form', source: 'embed' });
  });
});

describe('EmbedFilter', () => {
  function setup(decide: (id: string) => FinalDecision | Error) {
    const classify = vi.fn((videoId: string) => {
      const d = decide(videoId);
      return d instanceof Error ? Promise.reject(d) : Promise.resolve(summary(videoId, d));
    });
    const onExtensionGone = vi.fn();
    const filter = new EmbedFilter({ classify, onExtensionGone });
    filter.configure(true, true);
    return { filter, classify, onExtensionGone };
  }

  const flush = () => vi.advanceTimersByTimeAsync(0);

  it('shows allowed YouTube players and keeps the others hidden', async () => {
    vi.useFakeTimers();
    document.body.replaceChildren(...nodes(`<iframe id="a" src="https://www.youtube.com/embed/${ID}"></iframe><iframe id="b" src="https://www.youtube.com/embed/${ID2}"></iframe><iframe id="p" src="https://www.youtube.com/embed/videoseries?list=PL1"></iframe>`));
    const { filter } = setup((id) => (id === ID ? 'ALLOWED' : 'BLOCKED'));
    filter.scan();
    expect(document.getElementById('a')?.getAttribute(STATE_ATTR)).toBe('pending');
    await flush();
    expect(document.getElementById('a')?.getAttribute(STATE_ATTR)).toBe('allowed');
    expect(document.getElementById('b')?.getAttribute(STATE_ATTR)).toBe('blocked');
    expect(document.getElementById('p')?.getAttribute(STATE_ATTR)).toBe('unknown');
    expect(filter.stats()).toEqual({ allowed: 1, hidden: 2, pending: 0 });
  });

  it('withdraws the decision at once when a player switches video', async () => {
    vi.useFakeTimers();
    document.body.replaceChildren(...nodes(`<iframe id="a" src="https://www.youtube.com/embed/${ID}"></iframe>`));
    const { filter } = setup((id) => (id === ID ? 'ALLOWED' : 'BLOCKED'));
    filter.scan();
    await flush();
    const frame = document.getElementById('a') as Element;
    frame.setAttribute('src', `https://www.youtube.com/embed/${ID2}`);
    filter.check(frame);
    expect(frame.getAttribute(STATE_ATTR)).toBe('pending');
    expect(frame.getAttribute(VIDEO_ATTR)).toBe(ID2);
    await flush();
    expect(frame.getAttribute(STATE_ATTR)).toBe('blocked');
  });

  it('asks once per video and retries errors, staying hidden meanwhile', async () => {
    vi.useFakeTimers();
    document.body.replaceChildren(...nodes(`<iframe src="https://www.youtube.com/embed/${ID}"></iframe><img src="https://i.ytimg.com/vi/${ID}/hq.jpg">`));
    let fail = true;
    const { filter, classify } = setup(() => (fail ? new Error('offline') : 'ALLOWED'));
    filter.scan();
    await flush();
    expect(classify).toHaveBeenCalledTimes(1);
    expect([...document.querySelectorAll(`[${STATE_ATTR}]`)].map((e) => e.getAttribute(STATE_ATTR))).toEqual(['error', 'error']);
    fail = false;
    await vi.advanceTimersByTimeAsync(2_000);
    expect([...document.querySelectorAll(`[${STATE_ATTR}]`)].map((e) => e.getAttribute(STATE_ATTR))).toEqual(['allowed', 'allowed']);
  });

  it('reports a reloaded extension', async () => {
    vi.useFakeTimers();
    document.body.replaceChildren(...nodes(`<iframe src="https://www.youtube.com/embed/${ID}"></iframe>`));
    const { filter, onExtensionGone } = setup(() => new ExtensionGoneError());
    filter.scan();
    await flush();
    expect(onExtensionGone).toHaveBeenCalled();
  });

  it('does nothing while turned off', () => {
    document.body.replaceChildren(...nodes(`<iframe src="https://www.youtube.com/embed/${ID}"></iframe>`));
    const filter = new EmbedFilter({ classify: vi.fn(), onExtensionGone: vi.fn() });
    filter.scan();
    expect(document.querySelector(`[${STATE_ATTR}]`)).toBeNull();
  });
});

describe('website stylesheets', () => {
  it('hide every kind of video until it is allowed', () => {
    const css = buildWebCss();
    for (const s of ['video', 'iframe[src*="youtube.com/embed/"]', 'iframe[src*="player.vimeo.com"]', 'img[src*="i.ytimg.com/vi"]']) expect(css).toContain(s);
    expect(css).toContain(':not([data-ysf="allowed"])');
    expect(css).toContain('html:not([data-ysf-off])');
  });

  it('hide suggested videos inside embedded players', () => {
    const css = buildEmbedCss();
    expect(css).toContain('.ytp-endscreen-content');
    expect(css).toContain('html:not([data-ysf-off])');
  });
});

describe('topHost', () => {
  it('reads the page around an embedded player', () => {
    const list = (items: string[]) => ({ length: items.length, item: (i: number) => items[i] ?? null, contains: (s: string) => items.includes(s) });
    expect(topHost({ ancestorOrigins: list(['https://blog.example.com', 'https://www.example.com']) } as unknown as Location)).toBe('www.example.com');
    expect(topHost({ ancestorOrigins: list([]) } as unknown as Location)).toBeNull();
  });
});
