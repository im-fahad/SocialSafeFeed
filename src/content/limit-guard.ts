/**
 * Time limits in the page: counts watching time, closes the site at bedtime or when the day's
 * time is used up, and stops new Shorts and reels once the day's cap is reached.
 *
 * The service worker owns the usage record; this class reads it from storage (with the
 * settings) and decides on its own, so a blocked tab stays blocked even if the service worker
 * is asleep. Counted time goes to the service worker in small ticks.
 *
 * Two scopes:
 *   'site'  (YouTube)  the whole site is covered by the limit screen.
 *   'video' (Facebook) only videos stop; the screen shows on video pages and when a video tries
 *                      to play, and can be closed elsewhere so the rest of the site still works.
 */
import { t } from '../i18n';
import { addShort, defaultLimits, emptyUsage, limitState, shortBlocked, type LimitState, type UsageRecord } from '../shared/limits';
import type { TimeLimits } from '../shared/types';
import { formatTime } from '../ui/format';
import { LIMIT_ATTR, SHORTS_CAP_ATTR } from './css';
import type { GuardTarget, ShortsCap } from './watch-guard';

/** How often activity is sampled. */
export const SAMPLE_MS = 5_000;
/** How often counted time is sent to the service worker. */
export const FLUSH_MS = 15_000;
/** Longest gap between two samples that is still counted (timers are slowed in background tabs). */
const MAX_SAMPLE_GAP_S = 15;
const MAX_TICK_S = 30;

export interface LimitGuardDeps {
  scope: 'site' | 'video';
  /** Shown in messages, e.g. "YouTube". */
  siteName: string;
  /** Whether time counts right now (the page is in use, or a video plays). */
  inUse(): boolean;
  /** Video scope: whether the page is a video or reel page, where the screen cannot be closed. */
  onVideoPage?(): boolean;
  sendTick(seconds: number): void;
  sendShortViewed(id: string): void;
  requestMoreTime(): void;
  /** The limits changed in a way that may let a stopped Short play, or stop the next one. */
  onChange?(): void;
  doc?: Document;
  now?: () => number;
}

export function anyMediaPlaying(doc: Document, audibleOnly = false): boolean {
  for (const media of doc.querySelectorAll<HTMLMediaElement>('video, audio')) {
    if (!media.paused && !media.ended && media.readyState > 2 && (!audibleOnly || !media.muted)) return true;
  }
  return false;
}

const STYLE = `
:host { all: initial; }
.screen {
  position: fixed; inset: 0; z-index: 2147483600;
  display: flex; align-items: center; justify-content: center; padding: 24px;
  background: Canvas; color: CanvasText;
  font: 15px/1.5 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
}
.card { max-width: 440px; text-align: center; }
.mark { font-size: 40px; line-height: 1; margin-bottom: 12px; }
h2 { font-size: 22px; font-weight: 650; margin: 0 0 8px; }
p { margin: 0 0 12px; opacity: 0.85; }
.small { font-size: 13px; opacity: 0.7; }
.row { display: flex; gap: 8px; flex-wrap: wrap; justify-content: center; margin-top: 18px; }
button {
  font: inherit; padding: 9px 16px; border-radius: 999px; cursor: pointer;
  border: 1px solid color-mix(in srgb, CanvasText 25%, transparent); background: transparent; color: inherit;
}
button.primary { background: #2f6fed; border-color: #2f6fed; color: #fff; }
button:disabled { opacity: 0.6; cursor: default; }
button:focus-visible { outline: 3px solid #2f6fed; outline-offset: 2px; }
`;

interface ScreenContent {
  mark: string;
  title: string;
  body: string;
  detail: string;
  closable: boolean;
}

/** Full-page screen in a closed shadow root, built with createElement/textContent only. */
class LimitScreen {
  private host: HTMLElement | null = null;
  private shadow: ShadowRoot | null = null;
  private shown = '';
  private asked = false;

  constructor(
    private readonly doc: Document,
    private readonly actions: { ask(): void; close(): void },
  ) {}

  get visible(): boolean {
    return this.shown !== '';
  }

  show(content: ScreenContent): void {
    const key = JSON.stringify(content) + String(this.asked);
    if (key === this.shown && this.host?.isConnected) return;
    this.shown = key;
    if (!this.shadow || !this.host?.isConnected) {
      this.host = this.doc.createElement('ysf-limit');
      this.shadow = this.host.attachShadow({ mode: 'closed' });
      (this.doc.querySelector('body') ?? this.doc.documentElement).append(this.host);
    }
    const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text: string, className = ''): HTMLElementTagNameMap[K] => {
      const node = this.doc.createElement(tag);
      node.textContent = text;
      if (className) node.className = className;
      return node;
    };
    const style = this.doc.createElement('style');
    style.textContent = STYLE;
    const screen = this.doc.createElement('div');
    screen.className = 'screen';
    const card = this.doc.createElement('div');
    card.className = 'card';
    card.setAttribute('role', 'alertdialog');
    card.setAttribute('aria-live', 'polite');
    const mark = el('div', content.mark, 'mark');
    mark.setAttribute('aria-hidden', 'true');
    card.append(mark, el('h2', content.title), el('p', content.body), el('p', content.detail, 'small'));
    const row = this.doc.createElement('div');
    row.className = 'row';
    const ask = el('button', this.asked ? t('Asked. A parent can answer in the new tab.') : t('Ask a parent for more time'), 'primary');
    ask.type = 'button';
    ask.disabled = this.asked;
    ask.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      this.asked = true;
      this.actions.ask();
      this.shown = '';
      this.show(content);
    });
    row.append(ask);
    if (content.closable) {
      const close = el('button', t('Close'));
      close.type = 'button';
      close.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        this.actions.close();
      });
      row.append(close);
    }
    card.append(row);
    screen.append(card);
    this.shadow.replaceChildren(style, screen);
  }

  hide(): void {
    if (!this.visible) return;
    this.shown = '';
    this.asked = false;
    this.shadow?.replaceChildren();
  }
}

export class LimitGuard {
  private limits: TimeLimits = defaultLimits();
  private usage: UsageRecord;
  private active = false;
  private pending = 0;
  private lastSample: number;
  private lastFlush: number;
  private timer: ReturnType<typeof setInterval> | null = null;
  private dismissed = false;
  private state: LimitState;
  private readonly doc: Document;
  private readonly now: () => number;
  private readonly screen: LimitScreen;

  constructor(private readonly deps: LimitGuardDeps) {
    this.doc = deps.doc ?? document;
    this.now = deps.now ?? Date.now;
    const now = this.now();
    this.usage = emptyUsage(now);
    this.lastSample = now;
    this.lastFlush = now;
    this.state = limitState(this.limits, this.usage, now);
    this.screen = new LimitScreen(this.doc, {
      ask: () => deps.requestMoreTime(),
      close: () => {
        this.dismissed = true;
        this.screen.hide();
      },
    });
  }

  start(): void {
    this.doc.addEventListener('play', this.onPlay, true);
    this.doc.defaultView?.addEventListener('pagehide', this.flush);
    this.timer = setInterval(() => this.sample(), SAMPLE_MS);
    this.evaluate();
  }

  stop(): void {
    this.doc.removeEventListener('play', this.onPlay, true);
    this.doc.defaultView?.removeEventListener('pagehide', this.flush);
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Filtering on for this site (and the extension still loaded), and the parent's limits. */
  configure(options: { active: boolean; limits: TimeLimits }): void {
    this.active = options.active;
    this.limits = options.limits;
    if (!this.active) this.pending = 0;
    this.evaluate();
  }

  setUsage(usage: UsageRecord): void {
    this.usage = usage;
    this.evaluate();
  }

  /** What blocks the site right now, if anything (for tests and the page's own checks). */
  get blocked(): LimitState['blocked'] {
    return this.active ? this.state.blocked : null;
  }

  /** The Shorts cap, for the watch guard. */
  readonly shortsCap: ShortsCap = {
    stops: (target: GuardTarget) => {
      if (!this.active) return null;
      return shortBlocked(this.state, this.usage, target.videoId) ? this.state.shortsCap : null;
    },
    viewed: (target: GuardTarget) => {
      if (!this.active || this.usage.shortIds.includes(target.videoId)) return;
      this.usage = addShort(this.usage, target.videoId, this.now());
      this.deps.sendShortViewed(target.videoId);
      this.evaluate();
    },
    requestMoreTime: () => this.deps.requestMoreTime(),
  };

  private sample(): void {
    const now = this.now();
    const gap = Math.min(Math.max(0, (now - this.lastSample) / 1000), MAX_SAMPLE_GAP_S);
    this.lastSample = now;
    if (this.active && this.state.blocked === null && this.deps.inUse()) this.pending += gap;
    if (now - this.lastFlush >= FLUSH_MS) this.flush();
    this.evaluate();
  }

  /** Sends the time counted since the last report. */
  readonly flush = (): void => {
    this.lastFlush = this.now();
    const seconds = Math.min(MAX_TICK_S, Math.round(this.pending * 10) / 10);
    if (seconds < 1) return;
    this.pending = 0;
    // Counted locally until storage reports the new total.
    this.usage = { ...this.usage, seconds: this.usage.seconds + seconds };
    this.deps.sendTick(seconds);
  };

  private evaluate(): void {
    const now = this.now();
    const before = this.state;
    this.state = limitState(this.limits, { ...this.usage, seconds: this.usage.seconds + this.pending }, now);
    const blocked = this.active ? this.state.blocked : null;
    const capReached = this.active && this.state.shortsCapReached;
    const root = this.doc.documentElement;
    if (blocked) root.setAttribute(LIMIT_ATTR, blocked);
    else root.removeAttribute(LIMIT_ATTR);
    if (capReached) root.setAttribute(SHORTS_CAP_ATTR, '');
    else root.removeAttribute(SHORTS_CAP_ATTR);

    if (blocked) {
      this.pauseAll();
      const onVideoPage = this.deps.scope === 'site' || (this.deps.onVideoPage?.() ?? false);
      if (onVideoPage) this.dismissed = false;
      if (!this.dismissed) this.screen.show(this.content(blocked, !onVideoPage));
    } else {
      this.dismissed = false;
      this.screen.hide();
    }
    if (before.blocked !== this.state.blocked || before.shortsCapReached !== this.state.shortsCapReached) this.deps.onChange?.();
  }

  private content(blocked: 'bedtime' | 'daily-limit', closable: boolean): ScreenContent {
    const site = this.deps.siteName;
    const video = this.deps.scope === 'video';
    const until = this.state.until === null ? '' : formatTime(this.state.until);
    if (blocked === 'bedtime') {
      return {
        mark: '🌙',
        title: t('It’s bedtime'),
        body: video ? t('{site} videos are closed until {time}.', { site, time: until }) : t('{site} is closed until {time}.', { site, time: until }),
        detail: t('Good night! See you in the morning.'),
        closable,
      };
    }
    const minutes = Math.round((this.state.allowanceSeconds ?? 0) / 60);
    return {
      mark: '⏰',
      title: t('Time’s up for today'),
      body: video
        ? t('Today’s {n} minutes of {site} videos are used up.', { n: minutes, site })
        : t('Today’s {n} minutes of {site} are used up.', { n: minutes, site }),
      detail: t('It opens again tomorrow.'),
      closable,
    };
  }

  private pauseAll(): void {
    for (const media of this.doc.querySelectorAll<HTMLMediaElement>('video, audio')) {
      if (!media.paused) media.pause();
    }
  }

  private readonly onPlay = (event: Event): void => {
    if (!(event.target instanceof HTMLMediaElement) || !this.blocked) return;
    event.target.pause();
    this.dismissed = false;
    this.evaluate();
  };
}
