// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { collectItems, extractItem, findVideoId, outermostItem, pageChannel } from '../../src/content/video-extractor';
import { vid } from '../helpers';
import { first, lockupItem, mount, richItem, searchItem, shortsItem } from './fixtures';

const NO_PAGE = { pageChannel: null };

afterEach(() => {
  document.body.replaceChildren();
  history.replaceState(null, '', '/');
});

describe('extractItem', () => {
  it('reads id, title and channel from a home-grid item', () => {
    const host = mount(richItem({ id: vid(1), title: 'Solar system for kids', channel: 'Space Lab', handle: '@SpaceLab' }));
    const result = extractItem(first(host, 'ytd-rich-item-renderer'), NO_PAGE);
    expect(result.kind).toBe('video');
    expect(result.meta).toMatchObject({
      videoId: vid(1),
      title: 'Solar system for kids',
      channel: { name: 'Space Lab', handle: '@spacelab', id: null },
      isShort: false,
      source: 'feed',
    });
  });

  it('reads the description snippet of a search result', () => {
    const host = mount(
      searchItem({ id: vid(2), title: 'How volcanoes work', channel: 'Geo Class', handle: '@geoclass', description: 'Magma, plates and eruptions' }),
    );
    const meta = extractItem(first(host, 'ytd-video-renderer'), { pageChannel: null, source: 'watch' }).meta;
    expect(meta?.description).toBe('Magma, plates and eruptions');
    expect(meta?.channel.name).toBe('Geo Class');
    expect(meta?.source).toBe('watch');
  });

  it('finds the id of a newer lockup from its content-id class', () => {
    const host = mount(lockupItem({ id: vid(3), title: 'Train journey across Norway', channel: 'Rail Travels' }));
    const meta = extractItem(first(host, 'yt-lockup-view-model'), NO_PAGE).meta;
    expect(meta?.videoId).toBe(vid(3));
    expect(meta?.title).toBe('Train journey across Norway');
    expect(meta?.channel.name).toBe('Rail Travels');
  });

  it('marks Shorts', () => {
    const host = mount(shortsItem({ id: vid(4), title: 'Quick science trick' }));
    expect(extractItem(first(host, 'ytm-shorts-lockup-view-model'), NO_PAGE).meta?.isShort).toBe(true);
  });

  it('treats mixes and playlist tiles as unsupported (they are hidden)', () => {
    const host = mount(richItem({ id: vid(5), title: 'Mix', list: 'RDvid00000005' }));
    expect(extractItem(first(host, 'ytd-rich-item-renderer'), NO_PAGE).kind).toBe('unsupported');
  });

  it('keeps list= links on playlist-page rows (they are single videos)', () => {
    const host = mount(`<ytd-playlist-video-renderer><a id="video-title" href="/watch?v=${vid(6)}&list=PL123" title="Lesson 1">Lesson 1</a></ytd-playlist-video-renderer>`);
    expect(extractItem(first(host, 'ytd-playlist-video-renderer'), NO_PAGE).kind).toBe('video');
  });

  it('treats channel cards, posts and promoted videos as unsupported', () => {
    for (const tag of ['ytd-channel-renderer', 'ytd-post-renderer', 'ytd-promoted-video-renderer']) {
      const host = mount(`<${tag}><a href="/watch?v=${vid(7)}">x</a></${tag}>`);
      expect(extractItem(first(host, tag), NO_PAGE).kind).toBe('unsupported');
    }
  });

  it('reports items without a video id as incomplete (they stay pending)', () => {
    const host = mount('<ytd-rich-item-renderer><div id="dismissible"></div></ytd-rich-item-renderer>');
    expect(extractItem(first(host, 'ytd-rich-item-renderer'), NO_PAGE)).toEqual({ kind: 'incomplete', meta: null });
  });

  it('ignores links to other sites', () => {
    const host = mount('<ytd-video-renderer><a href="https://evil.example/watch?v=abcdefghijk">x</a></ytd-video-renderer>');
    expect(extractItem(first(host, 'ytd-video-renderer'), NO_PAGE).kind).toBe('incomplete');
  });

  it('falls back to the page channel on channel pages', () => {
    history.replaceState(null, '', '/@kidsquran/videos');
    const header = mount('<yt-page-header-view-model><h1>Kids Quran</h1></yt-page-header-view-model>');
    const host = mount(`<ytd-rich-item-renderer><a id="video-title-link" href="/watch?v=${vid(8)}" title="Surah Al-Fatiha">x</a></ytd-rich-item-renderer>`);
    const page = pageChannel(document);
    expect(page).toEqual({ name: 'Kids Quran', handle: '@kidsquran', id: null });
    expect(extractItem(first(host, 'ytd-rich-item-renderer'), { pageChannel: page }).meta?.channel.handle).toBe('@kidsquran');
    header.remove();
  });

  it('copies text, never markup', () => {
    const host = mount(richItem({ id: vid(9), title: 'Nice <img src=x onerror=alert(1)> video', channel: 'A', handle: '@abc' }));
    const meta = extractItem(first(host, 'ytd-rich-item-renderer'), NO_PAGE).meta;
    expect(meta?.title).toBe('Nice <img src=x onerror=alert(1)> video');
    expect(host.querySelector('img')).toBeNull();
  });
});

describe('collectItems / outermostItem', () => {
  it('returns only outermost items', () => {
    const host = mount(`<div id="feed">${richItem({ id: vid(1), title: 'a' })}${richItem({ id: vid(2), title: 'b' })}</div>`);
    // ytd-rich-item-renderer contains no nested item tag here, but a lockup inside one must not count twice.
    first(host, 'ytd-rich-item-renderer').append(document.createElement('yt-lockup-view-model'));
    const items = collectItems(host);
    expect(items.map((el) => el.localName)).toEqual(['ytd-rich-item-renderer', 'ytd-rich-item-renderer']);
  });

  it('can skip items that already have a state', () => {
    const host = mount(`${richItem({ id: vid(1), title: 'a' })}${richItem({ id: vid(2), title: 'b' })}`);
    first(host, 'ytd-rich-item-renderer').setAttribute('data-ysf', 'allowed');
    expect(collectItems(host, true)).toHaveLength(1);
  });

  it('maps a node deep inside an item to the outermost item', () => {
    const host = mount(richItem({ id: vid(1), title: 'a' }));
    const link = first(host, '#video-title-link');
    expect(outermostItem(link)?.localName).toBe('ytd-rich-item-renderer');
    expect(outermostItem(host)).toBeNull();
  });

  it('findVideoId prefers the first video link', () => {
    const host = mount(richItem({ id: vid(1), title: 'a' }));
    expect(findVideoId(first(host, 'ytd-rich-item-renderer'))).toEqual({ videoId: vid(1), href: `/watch?v=${vid(1)}` });
  });
});
