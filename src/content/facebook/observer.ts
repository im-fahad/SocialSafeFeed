/** Watches Facebook's single-page app for new, changed and recycled items (see ../social/observer.ts). */
import type { FeedFilter } from '../feed-filter';
import { SocialObserver, type SocialObserverHooks } from '../social/observer';
import { FACEBOOK_ITEMS } from './items';

export type FacebookObserverHooks = SocialObserverHooks;

export class FacebookObserver extends SocialObserver {
  constructor(filter: FeedFilter, hooks: SocialObserverHooks, doc: Document = document) {
    super(FACEBOOK_ITEMS, filter, hooks, doc);
  }
}
