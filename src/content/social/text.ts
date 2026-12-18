/** Reading plain text out of social-site markup. Nothing here copies HTML. */
import { LIMITS } from '../../shared/constants';
import type { ChannelRef } from '../../shared/types';
import { cleanText } from '../../shared/utils/text';

const DURATION = /^\d{1,2}(:\d{2}){1,2}$/;
const COUNT = /^[\d.,]+\s*[KMB]?(\s*(views?|plays?|reactions?|comments?|shares?|likes?))?$/i;
const TIME_AGO = /^(\d+\s*[smhdwy]|\d+\s*(sec|min|hr|hour|day|week|month|year)s?(\s*ago)?|just now|yesterday)$/i;
const GENERIC = /^(reels?|videos?|watch|play|live|see more|more|follow|following|share|like|comment|clip)$/i;
export const TRAILING_COUNT = /\s+[\d.,]+\s*[KMB]?(\s*(views?|plays?))?$/i;

export function text(el: Element | null | undefined): string {
  return el?.textContent.replace(/\s+/g, ' ').trim() ?? '';
}

/** Text that says something about the video, not a duration, count, time or button label. */
export function meaningful(value: string): boolean {
  return value.length >= 3 && !DURATION.test(value) && !COUNT.test(value) && !TIME_AGO.test(value) && !GENERIC.test(value);
}

export function longest(values: Iterable<string>): string {
  let best = '';
  for (const value of values) if (meaningful(value) && value.length > best.length) best = value;
  return best;
}

export function channelNamed(name: string): ChannelRef {
  return { name: cleanText(name, LIMITS.channelNameMax), handle: null, id: null };
}

/**
 * The first account named by a link in `container` (or by one of the item's own links, which on
 * some sites carry the account: /@user/video/ID, /user/reel/CODE/).
 */
export function channelFromLinks(container: Element, itemElements: readonly Element[], base: string, userOf: (href: string, base: string) => string | null): ChannelRef {
  for (const link of [...container.querySelectorAll('a[href]'), ...itemElements]) {
    const href = link.getAttribute('href');
    const user = href ? userOf(href, base) : null;
    if (user) return channelNamed(user);
  }
  return channelNamed('');
}
