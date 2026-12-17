import type { ApprovedChannel, ChannelRef } from '../shared/types';
import { channelMatches } from './channel-identity';

/**
 * Finds the user's approval for a channel. An approval only contributes a category signal
 * to the engine; it never skips safety checks.
 */
export function findApprovedChannel(seen: ChannelRef, approved: readonly ApprovedChannel[]): ApprovedChannel | null {
  for (const entry of approved) {
    if (channelMatches(entry, seen)) return entry;
  }
  return null;
}
