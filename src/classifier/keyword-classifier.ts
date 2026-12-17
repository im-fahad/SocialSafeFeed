import { HARD_BLOCK_TERMS } from '../rules/blocked-terms';
import type { KeywordRules, RiskDimension } from '../shared/types';
import { PhraseMatcher } from '../shared/utils/matcher';
import type { KeywordOutput, PreparedVideo, TextClassifier } from './classifier.interface';

interface BlockData {
  source: 'builtin' | 'user';
  dimension: RiskDimension | 'user';
}

/**
 * Hard rules: built-in safety terms and the user's blocked keywords/phrases, which always
 * block, and the user's allowed keywords, which count as an explicit approval signal.
 * Blocked terms are matched against de-obfuscated text and win over every allow rule.
 */
export class KeywordClassifier implements TextClassifier<KeywordOutput> {
  readonly id = 'keyword';
  private readonly blocked: PhraseMatcher<BlockData>;
  private readonly allowed: PhraseMatcher<null>;

  constructor(rules: KeywordRules) {
    this.blocked = new PhraseMatcher<BlockData>([
      ...HARD_BLOCK_TERMS.map(([phrase, dimension]) => ({ phrase, data: { source: 'builtin' as const, dimension } })),
      ...[...rules.blocked, ...rules.blockedPhrases].map((phrase) => ({
        phrase,
        data: { source: 'user' as const, dimension: 'user' as const },
      })),
    ]);
    this.allowed = new PhraseMatcher(rules.allowed.map((phrase) => ({ phrase, data: null })));
  }

  classify(video: PreparedVideo): KeywordOutput {
    for (const field of video.fields) {
      for (const tokens of field.riskTokens) {
        const hit = this.blocked.match(tokens)[0];
        if (hit) return { hardBlock: { term: hit.phrase, ...hit.data }, allowedKeyword: null };
      }
    }
    let allowedKeyword: string | null = null;
    for (const field of video.fields) {
      if (field.name === 'channel') continue;
      const hit = this.allowed.match(field.tokens)[0];
      if (hit) {
        allowedKeyword = hit.phrase;
        break;
      }
    }
    return { hardBlock: null, allowedKeyword };
  }
}
