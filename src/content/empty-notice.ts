/**
 * A small notice on a YouTube page where every video was hidden, so an empty page is not
 * mistaken for a broken one, and a parent can see where to approve more.
 *
 * It appears only once the page has settled: nothing shown, nothing still being checked, and
 * at least EMPTY_NOTICE.minHidden videos hidden for EMPTY_NOTICE.settleMs. It never shows a
 * hidden video. Built in a closed shadow root with createElement/textContent, like the overlay.
 */
import { t } from '../i18n';
import type { PageStats } from '../shared/types';

export const EMPTY_NOTICE = { minHidden: 6, settleMs: 1_500 } as const;

/** Pages that list videos. The watch page and the Shorts player have their own messages. */
export function isFeedPath(pathname: string): boolean {
  return !(pathname === '/watch' || pathname.startsWith('/shorts') || pathname.startsWith('/embed') || pathname.startsWith('/live/'));
}

const STYLE = `
:host { all: initial; }
.wrap {
  position: fixed; left: 0; right: 0; bottom: 24px; z-index: 2147482000;
  display: flex; justify-content: center; pointer-events: none;
  font: 14px/1.5 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
}
.card {
  max-width: 520px; margin: 0 16px; padding: 16px 20px; border-radius: 14px; pointer-events: auto;
  background: Canvas; color: CanvasText; border: 1px solid color-mix(in srgb, CanvasText 15%, transparent);
  box-shadow: 0 10px 30px rgb(0 0 0 / 0.18);
}
.title { font-size: 15px; font-weight: 600; margin: 0 0 4px; }
.text { margin: 0 0 12px; opacity: 0.8; }
.row { display: flex; gap: 8px; flex-wrap: wrap; }
button {
  font: inherit; padding: 6px 14px; border-radius: 999px; cursor: pointer;
  border: 1px solid color-mix(in srgb, CanvasText 25%, transparent); background: transparent; color: inherit;
}
button.primary { background: #2f6fed; border-color: #2f6fed; color: #fff; }
button:focus-visible { outline: 3px solid #2f6fed; outline-offset: 2px; }
`;

export interface EmptyNoticeDeps {
  /** Counts for the page in view. */
  getStats(): PageStats;
  openSettings(): void;
  doc?: Document;
  /** Tests use "open" to look inside. */
  shadowMode?: ShadowRootMode;
}

export class EmptyFeedNotice {
  private readonly doc: Document;
  private host: HTMLElement | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private enabled = false;
  /** Dismissed for this page (path and query) until the user goes elsewhere. */
  private dismissedFor: string | null = null;

  constructor(private readonly deps: EmptyNoticeDeps) {
    this.doc = deps.doc ?? document;
  }

  configure(enabled: boolean): void {
    this.enabled = enabled;
    this.check();
  }

  isShown(): boolean {
    return this.host?.isConnected === true;
  }

  /** Call when the page's counts change or YouTube navigates. */
  check(): void {
    if (!this.wanted()) {
      this.cancelTimer();
      this.remove();
      return;
    }
    if (this.isShown() || this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      if (this.wanted()) this.render();
    }, EMPTY_NOTICE.settleMs);
  }

  private pageKey(): string {
    return `${this.doc.location.pathname}${this.doc.location.search}`;
  }

  private wanted(): boolean {
    if (!this.enabled || !isFeedPath(this.doc.location.pathname)) return false;
    if (this.dismissedFor !== null && this.dismissedFor === this.pageKey()) return false;
    const s = this.deps.getStats();
    return s.allowed === 0 && s.pending === 0 && s.hidden >= EMPTY_NOTICE.minHidden;
  }

  private cancelTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private remove(): void {
    this.host?.remove();
    this.host = null;
  }

  private render(): void {
    this.remove();
    const host = this.doc.createElement('ysf-empty-notice');
    const shadow = host.attachShadow({ mode: this.deps.shadowMode ?? 'closed' });
    const style = this.doc.createElement('style');
    style.textContent = STYLE;
    const wrap = this.doc.createElement('div');
    wrap.className = 'wrap';
    const card = this.doc.createElement('div');
    card.className = 'card';
    card.setAttribute('role', 'status');
    const title = this.doc.createElement('p');
    title.className = 'title';
    title.textContent = t('Nothing to show here yet');
    const text = this.doc.createElement('p');
    text.className = 'text';
    text.textContent = t(
      'Every video on this page was hidden. Only videos from approved categories and channels are shown, and anything unsafe stays hidden. A parent can approve more categories or channel packs in the settings.',
    );
    const row = this.doc.createElement('div');
    row.className = 'row';
    row.append(
      this.button(t('Open settings'), true, () => this.deps.openSettings()),
      this.button(t('Dismiss'), false, () => {
        this.dismissedFor = this.pageKey();
        this.remove();
      }),
    );
    card.append(title, text, row);
    wrap.append(card);
    shadow.append(style, wrap);
    (this.doc.querySelector('body') ?? this.doc.documentElement).append(host);
    this.host = host;
  }

  private button(label: string, primary: boolean, run: () => void): HTMLButtonElement {
    const button = this.doc.createElement('button');
    button.type = 'button';
    button.textContent = label;
    if (primary) button.className = 'primary';
    button.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      run();
    });
    return button;
  }
}
