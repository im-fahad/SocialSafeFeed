/**
 * A hash of the built-in rule tables: category terms, exclusions and channel seeds, and the
 * blocked and risk word lists. It is part of every cached decision's rules version, so editing
 * a word list makes old cached decisions stale without anyone having to remember a version bump.
 *
 * Changes to scoring code or thresholds are not covered: bump ENGINE_VERSION for those.
 */
import { fnv1a, stableStringify } from '../shared/utils/hash';
import { HARD_BLOCK_TERMS, MUSIC_DAMPENING_CONTEXT, MUSIC_DAMPENING_FACTOR, RISK_TERMS } from './blocked-terms';
import { APPROVABLE_CATEGORIES, RESTRICTED_CATEGORIES } from './categories';

export const BUILT_IN_RULE_TABLES = {
  approvable: APPROVABLE_CATEGORIES,
  restricted: RESTRICTED_CATEGORIES,
  hardBlock: HARD_BLOCK_TERMS,
  risk: RISK_TERMS,
  musicContext: MUSIC_DAMPENING_CONTEXT,
  musicFactor: MUSIC_DAMPENING_FACTOR,
} as const;

export function ruleTablesHash(tables: unknown): string {
  return fnv1a(stableStringify(tables));
}

export const BUILT_IN_RULES_HASH: string = ruleTablesHash(BUILT_IN_RULE_TABLES);
