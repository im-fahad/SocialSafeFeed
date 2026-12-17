import { MUSIC_DAMPENING_CONTEXT, MUSIC_DAMPENING_FACTOR, RISK_TERMS } from '../rules/blocked-terms';
import { RISK_DIMENSIONS, type RiskDimension, type RiskScores } from '../shared/types';
import { PhraseMatcher, noisyOr, type PhraseMatch } from '../shared/utils/matcher';
import type { PreparedVideo, RiskOutput, TextClassifier } from './classifier.interface';

interface RiskData {
  dimension: RiskDimension;
  weight: number;
}

export function emptyRisk(): RiskScores {
  return { adult: 0, sexual: 0, suggestive: 0, dance: 0, music: 0 };
}

/** Drops matches whose span lies inside a longer match ("dance" inside "dance challenge"). */
export function dropContainedMatches<T>(matches: readonly PhraseMatch<T>[]): PhraseMatch<T>[] {
  const sorted = [...matches].sort((a, b) => b.end - b.start - (a.end - a.start));
  const kept: PhraseMatch<T>[] = [];
  for (const m of sorted) {
    const contained = kept.some((k) => k.start <= m.start && m.end <= k.end && (k.end - k.start) > (m.end - m.start));
    if (!contained) kept.push(m);
  }
  return kept;
}

/**
 * Weighted text risk per dimension (adult, sexual, suggestive, dance, music). Evidence from
 * different terms is combined with a probabilistic OR; each field's matches are scaled by
 * the field weight (a title counts more than a description).
 */
export class RiskClassifier implements TextClassifier<RiskOutput> {
  readonly id = 'risk';
  private readonly matcher: PhraseMatcher<RiskData>;
  private readonly musicContext: PhraseMatcher<null>;

  constructor() {
    const entries: { phrase: string; data: RiskData }[] = [];
    for (const dimension of RISK_DIMENSIONS) {
      for (const [phrase, weight] of RISK_TERMS[dimension]) entries.push({ phrase, data: { dimension, weight } });
    }
    this.matcher = new PhraseMatcher(entries);
    this.musicContext = new PhraseMatcher(MUSIC_DAMPENING_CONTEXT.map((phrase) => ({ phrase, data: null })));
  }

  classify(video: PreparedVideo): RiskOutput {
    // Strongest evidence per (dimension, term) across fields and text variants.
    const best = new Map<string, { dimension: RiskDimension; value: number; term: string }>();
    let musicDampened = false;

    for (const field of video.fields) {
      if (!musicDampened && this.musicContext.match(field.tokens).length > 0) musicDampened = true;
      for (const tokens of field.riskTokens) {
        for (const m of dropContainedMatches(this.matcher.match(tokens))) {
          const value = m.data.weight * field.weight;
          const key = `${m.data.dimension}:${m.phrase}`;
          const prev = best.get(key);
          if (!prev || prev.value < value) best.set(key, { dimension: m.data.dimension, value, term: m.phrase });
        }
      }
    }

    const risk = emptyRisk();
    const matched: Partial<Record<RiskDimension, string[]>> = {};
    for (const dimension of RISK_DIMENSIONS) {
      const hits = [...best.values()].filter((b) => b.dimension === dimension);
      if (hits.length === 0) continue;
      risk[dimension] = noisyOr(hits.map((h) => h.value));
      matched[dimension] = hits.sort((a, b) => b.value - a.value).map((h) => h.term);
    }
    if (musicDampened) risk.music *= MUSIC_DAMPENING_FACTOR;
    return { risk, matched, musicDampened };
  }
}

/** Element-wise maximum of risk scores. */
export function mergeRisk(...scores: Partial<RiskScores>[]): RiskScores {
  const out = emptyRisk();
  for (const s of scores) {
    for (const dimension of RISK_DIMENSIONS) {
      const v = s[dimension];
      if (v !== undefined && v > out[dimension]) out[dimension] = v;
    }
  }
  return out;
}
