/**
 * Skipping in a feed that shows one item per screen (TikTok's For You).
 *
 * An item there that is not allowed keeps its space (hidden) rather than being removed, so the
 * site can still scroll past it and load more. While such an item is the one in view, the
 * site's own "next" button is pressed for the user, as Shorts are skipped on YouTube. After
 * SKIP_LIMIT items in a row it stops and asks, so a feed with nothing approved does not spin.
 * Items still being checked are waited for; they stay hidden meanwhile.
 */
import { t } from '../../i18n';
import { STATE_ATTR } from '../css';
import type { OverlayAction } from '../overlay';
import { SKIP_CONFIRM_MS, SKIP_LIMIT } from '../watch-guard';
import { CARD_ATTR } from './css';

const NOT_ALLOWED: ReadonlySet<string> = new Set(['blocked', 'unknown', 'error']);
/** Presses for one item before giving up on it (the site does not move at the end of the feed). */
const PRESSES_PER_ITEM = 2;

export interface FeedSkipperDeps {
  overlay: {
    showBlocked(title: string, reason: string, actions: readonly OverlayAction[]): void;
    hide(): void;
  };
  /** The site's "next" control, or null when there is none or it is disabled. */
  nextControl(): (() => void) | null;
  /** Plural noun for messages ("videos"), in English; translated where shown. */
  nouns: string;
  home(): void;
  now?: () => number;
}

export class FeedSkipper {
  private href = '';
  private itemId: string | null = null;
  private presses = 0;
  private lastPressAt = 0;
  private skips = 0;
  private asking = false;
  private readonly now: () => number;

  constructor(private readonly deps: FeedSkipperDeps) {
    this.now = deps.now ?? Date.now;
  }

  /** Called on every tick on the feed, with the feed item most in view (null when none is). */
  update(item: Element | null, href: string): void {
    if (href !== this.href) {
      this.leave();
      this.href = href;
    }
    if (!item) return;
    const id = item.getAttribute(CARD_ATTR);
    const state = item.getAttribute(STATE_ATTR);
    if (state === 'allowed') {
      this.leave();
      this.href = href;
      return;
    }
    if (!id || state === null || !NOT_ALLOWED.has(state) || this.asking) return;
    if (id !== this.itemId) {
      if (this.skips >= SKIP_LIMIT) {
        this.ask();
        return;
      }
      this.itemId = id;
      this.presses = 0;
      this.skips++;
    } else if (this.presses >= PRESSES_PER_ITEM || this.now() - this.lastPressAt < SKIP_CONFIRM_MS) {
      return;
    }
    const press = this.deps.nextControl();
    if (!press) return;
    this.presses++;
    this.lastPressAt = this.now();
    press();
  }

  /** Not on the feed any more (another page, filtering off): start counting afresh. */
  leave(): void {
    this.href = '';
    this.itemId = null;
    this.presses = 0;
    this.skips = 0;
    if (this.asking) {
      this.asking = false;
      this.deps.overlay.hide();
    }
  }

  get skipped(): number {
    return this.skips;
  }

  private ask(): void {
    this.asking = true;
    const plural = t(this.deps.nouns);
    this.deps.overlay.showBlocked(
      t('No approved {nouns} nearby', { nouns: plural }),
      t('The last {n} {nouns} were not on your approved list.', { n: SKIP_LIMIT, nouns: plural }),
      [
        {
          label: t('Keep looking'),
          primary: true,
          run: () => {
            this.asking = false;
            this.skips = 0;
            this.itemId = null;
            this.deps.overlay.hide();
          },
        },
        { label: t('Home'), run: () => this.deps.home() },
      ],
    );
  }
}
