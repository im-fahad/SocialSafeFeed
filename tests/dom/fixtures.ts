/** Small, hand-written imitations of YouTube item markup (several generations are live). */

export function escapeAttr(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

/** Home / subscriptions grid item (ytd-rich-item-renderer wrapping a video renderer). */
export function richItem(opts: { id: string; title?: string; channel?: string; handle?: string; list?: string }): string {
  const href = `/watch?v=${opts.id}${opts.list ? `&list=${opts.list}` : ''}`;
  const title = opts.title === undefined ? '' : ` title="${escapeAttr(opts.title)}"`;
  const channel = opts.handle
    ? `<ytd-channel-name><a href="/${opts.handle}">${opts.channel ?? ''}</a></ytd-channel-name>`
    : '';
  return `<ytd-rich-item-renderer>
    <ytd-rich-grid-media>
      <a id="thumbnail" href="${href}"></a>
      <a id="video-title-link" href="${href}"${title}>${escapeAttr(opts.title ?? '')}</a>
      ${channel}
    </ytd-rich-grid-media>
  </ytd-rich-item-renderer>`;
}

/** Search result row with a description snippet. */
export function searchItem(opts: { id: string; title: string; channel: string; handle: string; description: string }): string {
  return `<ytd-video-renderer>
    <a id="thumbnail" href="/watch?v=${opts.id}"></a>
    <a id="video-title" href="/watch?v=${opts.id}" title="${escapeAttr(opts.title)}">${opts.title}</a>
    <div id="channel-info"><ytd-channel-name><div id="text">${opts.channel}</div></ytd-channel-name><a href="/${opts.handle}"></a></div>
    <yt-formatted-string class="metadata-snippet-text">${opts.description}</yt-formatted-string>
  </ytd-video-renderer>`;
}

/** Newer lockup used in the watch-page sidebar: the id only appears in a class name. */
export function lockupItem(opts: { id: string; title: string; channel: string }): string {
  return `<yt-lockup-view-model>
    <div class="yt-lockup-view-model-wiz content-id-${opts.id}">
      <h3 class="yt-lockup-metadata-view-model-wiz__title">${opts.title}</h3>
      <div class="yt-content-metadata-view-model-wiz__metadata-row"><span>${opts.channel}</span></div>
    </div>
  </yt-lockup-view-model>`;
}

export function shortsItem(opts: { id: string; title: string }): string {
  return `<ytm-shorts-lockup-view-model>
    <a href="/shorts/${opts.id}" title="${escapeAttr(opts.title)}"></a>
    <h3>${opts.title}</h3>
  </ytm-shorts-lockup-view-model>`;
}

export function mount(html: string, root: HTMLElement = document.body): HTMLElement {
  const host = document.createElement('div');
  const parsed = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  host.append(...document.adoptNode(parsed.body).childNodes);
  root.append(host);
  return host;
}

export function first(host: Element, selector: string): Element {
  const el = host.querySelector(selector);
  if (!el) throw new Error(`fixture is missing ${selector}`);
  return el;
}
