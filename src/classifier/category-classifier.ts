import {
  ALL_CATEGORY_IDS,
  APPROVABLE_CATEGORIES,
  RESTRICTED_CATEGORIES,
  type ApprovableCategoryId,
  type CategoryId,
} from '../rules/categories';
import { findApprovedChannel } from '../rules/allowlist';
import { normalizeHandle } from '../rules/channel-identity';
import { CHANNEL_SIGNAL } from '../shared/constants';
import type { ApprovedChannel, KeywordRules } from '../shared/types';
import { PhraseMatcher, noisyOr } from '../shared/utils/matcher';
import { normalizeName } from '../shared/utils/text';
import type { CategoryOutput, PreparedVideo, TextClassifier } from './classifier.interface';
import { dropContainedMatches } from './risk-classifier';

interface TermData {
  category: CategoryId;
  weight: number;
}

function zeroScores(): Record<CategoryId, number> {
  return Object.fromEntries(ALL_CATEGORY_IDS.map((id) => [id, 0])) as Record<CategoryId, number>;
}

/**
 * Scores every category (approvable and restricted) from title, channel, description and
 * channel identity. Context matters: exclusion phrases cancel the tokens they cover, so
 * "Islamic State" does not count as Islamic content and "science fiction" is not science.
 */
export class CategoryClassifier implements TextClassifier<CategoryOutput> {
  readonly id = 'category';
  private readonly terms: PhraseMatcher<TermData>;
  private readonly exclusions: PhraseMatcher<CategoryId>;
  private readonly seeds = new Map<string, CategoryId>();

  constructor(
    keywordRules: KeywordRules,
    private readonly approvedChannels: readonly ApprovedChannel[],
  ) {
    const termEntries: { phrase: string; data: TermData }[] = [];
    const exclusionEntries: { phrase: string; data: CategoryId }[] = [];
    for (const def of [...APPROVABLE_CATEGORIES, ...RESTRICTED_CATEGORIES]) {
      const category = def.id;
      for (const [phrase, weight] of def.terms) termEntries.push({ phrase, data: { category, weight } });
      for (const phrase of def.exclude) exclusionEntries.push({ phrase, data: category });
      for (const ch of def.channels) {
        const key = ch.startsWith('@') ? normalizeHandle(ch) : normalizeName(ch);
        if (key && !this.seeds.has(key)) this.seeds.set(key, category);
      }
    }
    for (const [category, list] of Object.entries(keywordRules.category) as [ApprovableCategoryId, string[]][]) {
      for (const phrase of list) termEntries.push({ phrase, data: { category, weight: CHANNEL_SIGNAL.customKeyword } });
    }
    this.terms = new PhraseMatcher(termEntries);
    this.exclusions = new PhraseMatcher(exclusionEntries);
  }

  classify(video: PreparedVideo): CategoryOutput {
    const best = new Map<string, { category: CategoryId; value: number; term: string }>();

    for (const field of video.fields) {
      const excluded = this.exclusions.match(field.tokens);
      const matches = dropContainedMatches(this.terms.match(field.tokens));
      for (const m of matches) {
        const cancelled = excluded.some((x) => x.data === m.data.category && x.start <= m.start && m.end <= x.end);
        if (cancelled) continue;
        const value = m.data.weight * field.weight;
        const key = `${m.data.category}:${m.phrase}`;
        const prev = best.get(key);
        if (!prev || prev.value < value) best.set(key, { category: m.data.category, value, term: m.phrase });
      }
    }

    const evidence = new Map<CategoryId, number[]>();
    const matched: Partial<Record<CategoryId, string[]>> = {};
    for (const b of best.values()) {
      const list = evidence.get(b.category) ?? [];
      list.push(b.value);
      evidence.set(b.category, list);
      (matched[b.category] ??= []).push(b.term);
    }

    const seedCategory =
      (video.channelHandle ? this.seeds.get(video.channelHandle) : undefined) ??
      (video.channelName ? this.seeds.get(video.channelName) : undefined) ??
      null;
    if (seedCategory) {
      const list = evidence.get(seedCategory) ?? [];
      list.push(CHANNEL_SIGNAL.seed);
      evidence.set(seedCategory, list);
      (matched[seedCategory] ??= []).push(`channel: ${video.meta.channel.name || video.channelHandle || ''}`);
    }

    const approvedChannel = findApprovedChannel(video.meta.channel, this.approvedChannels);
    if (approvedChannel) {
      const list = evidence.get(approvedChannel.category) ?? [];
      list.push(CHANNEL_SIGNAL.approved);
      evidence.set(approvedChannel.category, list);
      (matched[approvedChannel.category] ??= []).push(`approved channel: ${approvedChannel.name}`);
    }

    const scores = zeroScores();
    for (const [category, values] of evidence) scores[category] = noisyOr(values);
    return { scores, matched, approvedChannel, seedCategory };
  }
}
