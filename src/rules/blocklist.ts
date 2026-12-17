import type { BlockedChannel, ChannelRef } from '../shared/types';
import { channelMatches } from './channel-identity';

/** Blocked channels are hidden regardless of category, keywords or approvals. */
export function findBlockedChannel(seen: ChannelRef, blocked: readonly BlockedChannel[]): BlockedChannel | null {
  for (const entry of blocked) {
    if (channelMatches(entry, seen)) return entry;
  }
  return null;
}
