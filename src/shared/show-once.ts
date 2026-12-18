/**
 * "Show once": a parent lets one hidden video play, for a few hours, without changing any rule.
 *
 * Only videos hidden because they are not in an approved category qualify. A video hidden for a
 * safety reason (a blocked word, a risk score, a blocked channel, the AI's objection, a category
 * that can never be approved) cannot be shown this way: the parent has to change the rules.
 */
import type { DecisionSummary, ReasonCode } from './types';

export const SHOW_ONCE_MS = 3 * 60 * 60 * 1000;
const MAX_GRANTS = 50;

const SHOWABLE: ReadonlySet<ReasonCode> = new Set<ReasonCode>(['category-disabled', 'low-confidence', 'no-category', 'metadata-missing']);

export function canShowOnce(decision: Pick<DecisionSummary, 'decision' | 'reasonCode'>): boolean {
  return decision.decision === 'UNKNOWN' || decision.decision === 'BLOCKED' ? SHOWABLE.has(decision.reasonCode) : false;
}

/** The ALLOWED answer given instead of `decision` while a grant is active. */
export function shownOnce(decision: DecisionSummary): DecisionSummary {
  return { ...decision, decision: 'ALLOWED', reasonCode: 'shown-once', reason: 'Shown once by a parent' };
}

/** Grants as stored: video id → expiry time. Expired and malformed entries are dropped. */
export type ShowOnceGrants = Record<string, number>;

export function sanitizeGrants(raw: unknown, now: number): ShowOnceGrants {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {};
  const live = Object.entries(raw as Record<string, unknown>)
    .filter((entry): entry is [string, number] => typeof entry[1] === 'number' && entry[1] > now && entry[0].length <= 40)
    .sort((a, b) => b[1] - a[1])
    .slice(0, MAX_GRANTS);
  return Object.fromEntries(live);
}

export function withGrant(grants: ShowOnceGrants, videoId: string, now: number): ShowOnceGrants {
  return sanitizeGrants({ ...grants, [videoId]: now + SHOW_ONCE_MS }, now);
}
