/**
 * Strict-allowlist policy. Pure functions: signals in, decision out.
 *
 * Precedence (first match wins):
 *   1. Shorts disabled                    → BLOCKED
 *   2. Blocked channel                    → BLOCKED
 *   3. Built-in / user blocked term       → BLOCKED   (overrides allowed keywords & approvals)
 *   4. Risk at or above threshold         → BLOCKED   (overrides category & channel approval)
 *   5. Allowed keyword                    → ALLOWED
 *   6. Restricted / disabled category wins→ BLOCKED
 *   7. Enabled category, enough confidence→ ALLOWED
 *   8. Anything else                      → UNKNOWN   (hidden)
 * Classifier failures produce ERROR (hidden). Nothing reaches ALLOWED by default.
 */
import {
  APPROVABLE_CATEGORY_IDS,
  RESTRICTED_CATEGORY_IDS,
  areRelated,
  categoryLabel,
  isApprovableCategory,
  type CategoryId,
} from '../rules/categories';
import type { ThresholdProfile } from '../shared/constants';
import type { FinalDecision, ReasonCode, RiskDimension, RiskScores, Settings } from '../shared/types';
import type { AiVerdict, CategoryOutput, KeywordOutput } from './classifier.interface';

export interface Decision {
  decision: FinalDecision;
  reasonCode: ReasonCode;
  reason: string;
  category: CategoryId | null;
  confidence: number;
}

const pct = (v: number): string => `${Math.round(v * 100)}%`;

const RISK_LABEL: Record<RiskDimension, string> = {
  adult: 'Adult-content',
  sexual: 'Sexual-content',
  suggestive: 'Suggestive-content',
  dance: 'Dance-content',
  music: 'Music-content',
};

/** Steps 1–3: rules that do not depend on scores. */
export function preScreen(
  input: { isShort: boolean; channelBlocked: { name: string } | null; keyword: KeywordOutput },
  settings: Settings,
): Decision | null {
  if (input.isShort && settings.shortsMode === 'block-all') {
    return { decision: 'BLOCKED', reasonCode: 'shorts-disabled', reason: 'Shorts are turned off', category: null, confidence: 1 };
  }
  if (input.channelBlocked) {
    return {
      decision: 'BLOCKED',
      reasonCode: 'channel-blocked',
      reason: `Channel "${input.channelBlocked.name}" is blocked`,
      category: null,
      confidence: 1,
    };
  }
  const hard = input.keyword.hardBlock;
  if (hard) {
    const reason =
      hard.source === 'user'
        ? `Matches your blocked keyword "${hard.term}"`
        : `Matches a built-in safety term (${RISK_LABEL[hard.dimension as RiskDimension].toLowerCase()})`;
    return { decision: 'BLOCKED', reasonCode: 'blocked-term', reason, category: null, confidence: 1 };
  }
  return null;
}

/**
 * Which risk dimensions can block under the current settings, in precedence order.
 * Approving the Music category is an explicit choice to see music, so the music filter
 * steps aside; adult, sexual, suggestive and (if on) dance checks still apply.
 */
export function activeRiskDimensions(settings: Settings): RiskDimension[] {
  const dims: RiskDimension[] = ['adult', 'sexual', 'suggestive'];
  if (settings.blockDance) dims.push('dance');
  if (musicFilterActive(settings)) dims.push('music');
  return dims;
}

export function musicFilterActive(settings: Settings): boolean {
  return settings.blockMusic && !settings.categories.music;
}

/** Step 4: risk always takes precedence over category approval. */
export function riskScreen(
  risk: RiskScores,
  settings: Settings,
  thresholds: ThresholdProfile,
  reasonCode: ReasonCode = 'risk',
  evidence?: Partial<Record<RiskDimension, string[]>>,
): Decision | null {
  for (const dim of activeRiskDimensions(settings)) {
    const limit = thresholds.risk[dim];
    if (risk[dim] >= limit) {
      const terms = evidence?.[dim]?.slice(0, 2).map((t) => `"${t}"`).join(', ');
      const via = terms ? ` (matched ${terms})` : '';
      return {
        decision: 'BLOCKED',
        reasonCode,
        reason: `${RISK_LABEL[dim]} risk ${pct(risk[dim])} is at or above the ${pct(limit)} limit${via}`,
        category: null,
        confidence: risk[dim],
      };
    }
  }
  return null;
}

interface Ranked {
  id: CategoryId;
  score: number;
}

function top(ids: readonly CategoryId[], scores: Record<CategoryId, number>): Ranked {
  let best: Ranked = { id: ids[0] ?? 'kids', score: 0 };
  for (const id of ids) if (scores[id] > best.score) best = { id, score: scores[id] };
  return best;
}

/** Steps 5–8. */
export function categoryDecision(
  category: CategoryOutput,
  allowedKeyword: string | null,
  settings: Settings,
  thresholds: ThresholdProfile,
): Decision {
  const { scores } = category;
  const enabled = APPROVABLE_CATEGORY_IDS.filter((id) => settings.categories[id]);
  const disabled = APPROVABLE_CATEGORY_IDS.filter((id) => !settings.categories[id]);
  const topEnabled = top(enabled, scores);
  // A turned-off category that overlaps the best enabled one (Programming vs Technology,
  // Cartoons vs Kids) is not a rival: the enabled category still has to match on its own.
  const rivals = topEnabled.score > 0 ? disabled.filter((id) => !areRelated(id, topEnabled.id)) : disabled;
  const topDisabled = top(rivals, scores);
  const topRestricted = top(RESTRICTED_CATEGORY_IDS, scores);
  const competitor = Math.max(topDisabled.score, topRestricted.score);
  const effective = topEnabled.score * (1 - thresholds.competitionPenalty * competitor);

  if (allowedKeyword) {
    return {
      decision: 'ALLOWED',
      reasonCode: 'allowed-keyword',
      reason: `Matches your allowed keyword "${allowedKeyword}"`,
      category: topEnabled.score > 0 ? topEnabled.id : null,
      confidence: 1,
    };
  }

  if (topRestricted.score >= thresholds.restrictedBlock && topRestricted.score > topEnabled.score) {
    return {
      decision: 'BLOCKED',
      reasonCode: 'restricted-category',
      reason: `Looks like ${categoryLabel(topRestricted.id)} content, which is not an approved category`,
      category: topRestricted.id,
      confidence: topRestricted.score,
    };
  }

  if (topDisabled.score >= thresholds.minConfidence && topDisabled.score > topEnabled.score) {
    return {
      decision: 'BLOCKED',
      reasonCode: 'category-disabled',
      reason: `Looks like ${categoryLabel(topDisabled.id)} content, which is turned off`,
      category: topDisabled.id,
      confidence: topDisabled.score,
    };
  }

  if (topEnabled.score === 0) {
    const overall = top([...APPROVABLE_CATEGORY_IDS, ...RESTRICTED_CATEGORY_IDS], scores);
    return {
      decision: 'UNKNOWN',
      reasonCode: 'no-category',
      reason: 'No approved category detected',
      category: overall.score > 0 ? overall.id : null,
      confidence: 0,
    };
  }

  if (effective >= thresholds.minConfidence) {
    return {
      decision: 'ALLOWED',
      reasonCode: 'category-match',
      reason: category.approvedChannel?.category === topEnabled.id
        ? `Matches enabled ${categoryLabel(topEnabled.id)} category (approved channel, safety checks passed)`
        : `Matches enabled ${categoryLabel(topEnabled.id)} category`,
      category: topEnabled.id,
      confidence: effective,
    };
  }

  const competing = competitor > 0 ? `; competes with ${categoryLabel(topRestricted.score >= topDisabled.score ? topRestricted.id : topDisabled.id)}` : '';
  return {
    decision: 'UNKNOWN',
    reasonCode: 'low-confidence',
    reason: `Possibly ${categoryLabel(topEnabled.id)}, but confidence ${pct(effective)} is below ${pct(thresholds.minConfidence)}${competing}`,
    category: topEnabled.id,
    confidence: effective,
  };
}

/**
 * Combines a preliminary local decision with an AI verdict. AI risk can block anything; AI
 * can promote UNKNOWN to ALLOWED only for an enabled category with high confidence; in
 * verify mode, a confident AI disagreement demotes ALLOWED to UNKNOWN.
 */
export function aiDecision(
  prelim: Decision,
  verdict: AiVerdict,
  localRisk: RiskScores,
  settings: Settings,
  thresholds: ThresholdProfile,
): Decision {
  const merged = { ...localRisk };
  for (const k of Object.keys(merged) as RiskDimension[]) merged[k] = Math.max(merged[k], verdict.risk[k]);
  const risky = riskScreen(merged, settings, thresholds, 'ai-risk');
  if (risky) return { ...risky, reason: `AI review: ${risky.reason}` };

  const aiCategory = verdict.category;
  const aiEnabled = aiCategory !== 'other' && isApprovableCategory(aiCategory) && settings.categories[aiCategory];
  const confident = verdict.confidence >= thresholds.aiMinConfidence;

  if (prelim.decision === 'UNKNOWN') {
    if (aiEnabled && confident) {
      return {
        decision: 'ALLOWED',
        reasonCode: 'ai-approved',
        reason: `AI review: ${categoryLabel(aiCategory)} (${pct(verdict.confidence)} confidence)${verdict.rationale ? ` — ${verdict.rationale}` : ''}`,
        category: aiCategory,
        confidence: verdict.confidence,
      };
    }
    return prelim;
  }

  if (prelim.decision === 'ALLOWED' && prelim.reasonCode !== 'allowed-keyword' && !aiEnabled && confident) {
    return {
      decision: 'UNKNOWN',
      reasonCode: 'ai-disagrees',
      reason: `AI review classified this as ${aiCategory === 'other' ? 'another topic' : categoryLabel(aiCategory)}, not an enabled category`,
      category: aiCategory === 'other' ? prelim.category : aiCategory,
      confidence: verdict.confidence,
    };
  }
  return prelim;
}
