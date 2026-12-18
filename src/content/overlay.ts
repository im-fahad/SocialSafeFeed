/**
 * Messages drawn over YouTube: "checking", "hidden" and "reload needed". Rendered in a closed
 * shadow root so YouTube's styles and scripts cannot restyle or read it, and built only with
 * createElement/textContent (no HTML strings).
 */
import { t } from '../i18n';

const STYLE = `
:host { all: initial; }
.backdrop {
  position: fixed; inset: 56px 0 0 0; z-index: 2147483000;
  display: flex; align-items: flex-start; justify-content: center; padding-top: 12vh;
  font: 14px/1.5 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
}
.backdrop.blocking { background: color-mix(in srgb, Canvas 92%, transparent); backdrop-filter: blur(6px); }
.backdrop.passive { pointer-events: none; }
.card {
  max-width: 420px; margin: 0 16px; padding: 20px 24px; border-radius: 14px;
  background: Canvas; color: CanvasText; border: 1px solid color-mix(in srgb, CanvasText 15%, transparent);
  box-shadow: 0 10px 30px rgb(0 0 0 / 0.18); pointer-events: auto;
}
.title { font-size: 17px; font-weight: 600; margin: 0 0 6px; }
.reason { margin: 0 0 16px; opacity: 0.8; }
.row { display: flex; gap: 8px; flex-wrap: wrap; }
button {
  font: inherit; padding: 8px 14px; border-radius: 999px; cursor: pointer;
  border: 1px solid color-mix(in srgb, CanvasText 25%, transparent); background: transparent; color: inherit;
}
button.primary { background: #2f6fed; border-color: #2f6fed; color: #fff; }
button:focus-visible { outline: 3px solid #2f6fed; outline-offset: 2px; }
.spinner {
  width: 16px; height: 16px; border-radius: 50%; display: inline-block; vertical-align: -3px; margin-right: 8px;
  border: 2px solid color-mix(in srgb, CanvasText 25%, transparent); border-top-color: #2f6fed;
  animation: spin 0.8s linear infinite;
}
@keyframes spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .spinner { animation: none; } }
`;

export interface OverlayAction {
  label: string;
  primary?: boolean;
  run(): void;
}

export class Overlay {
  private host: HTMLElement | null = null;
  private shadow: ShadowRoot | null = null;
  private mode: 'hidden' | 'pending' | 'blocked' | 'orphan' = 'hidden';

  constructor(private readonly doc: Document = document) {}

  private mount(): ShadowRoot {
    if (this.shadow && this.host?.isConnected) return this.shadow;
    this.host = this.doc.createElement('ysf-overlay');
    this.shadow = this.host.attachShadow({ mode: 'closed' });
    (this.doc.querySelector('body') ?? this.doc.documentElement).append(this.host);
    return this.shadow;
  }

  private render(className: string, build: (card: HTMLElement) => void): void {
    const shadow = this.mount();
    const style = this.doc.createElement('style');
    style.textContent = STYLE;
    const backdrop = this.doc.createElement('div');
    backdrop.className = `backdrop ${className}`;
    const card = this.doc.createElement('div');
    card.className = 'card';
    card.setAttribute('role', className === 'passive' ? 'status' : 'alertdialog');
    card.setAttribute('aria-live', 'polite');
    build(card);
    backdrop.append(card);
    shadow.replaceChildren(style, backdrop);
  }

  private text(tag: 'p' | 'h2', className: string, value: string): HTMLElement {
    const el = this.doc.createElement(tag);
    el.className = className;
    el.textContent = value;
    return el;
  }

  private buttons(actions: readonly OverlayAction[]): HTMLElement {
    const row = this.doc.createElement('div');
    row.className = 'row';
    for (const action of actions) {
      const button = this.doc.createElement('button');
      button.type = 'button';
      button.textContent = action.label;
      if (action.primary) button.className = 'primary';
      button.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        action.run();
      });
      row.append(button);
    }
    return row;
  }

  showPending(message: string): void {
    if (this.mode === 'orphan') return;
    this.mode = 'pending';
    this.render('passive', (card) => {
      const p = this.text('p', 'title', message);
      const spinner = this.doc.createElement('span');
      spinner.className = 'spinner';
      spinner.setAttribute('aria-hidden', 'true');
      p.prepend(spinner);
      card.append(p);
    });
  }

  showBlocked(title: string, reason: string, actions: readonly OverlayAction[]): void {
    if (this.mode === 'orphan') return;
    this.mode = 'blocked';
    this.render('blocking', (card) => {
      card.append(this.text('h2', 'title', title), this.text('p', 'reason', reason), this.buttons(actions));
    });
  }

  showOrphan(): void {
    this.mode = 'orphan';
    this.render('blocking', (card) => {
      card.append(
        this.text('h2', 'title', t('YouTube Safe Feed was updated')),
        this.text('p', 'reason', t('Reload this page to keep filtering. New videos stay hidden until then.')),
        this.buttons([{ label: t('Reload page'), primary: true, run: () => this.doc.location.reload() }]),
      );
    });
  }

  hide(): void {
    if (this.mode === 'orphan' || this.mode === 'hidden') return;
    this.mode = 'hidden';
    this.shadow?.replaceChildren();
  }
}
