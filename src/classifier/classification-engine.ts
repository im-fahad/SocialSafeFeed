/**
 * Centralised classification engine. One instance per rules version (settings snapshot).
 *
 * Stages, cheapest first, stopping as soon as the outcome is final:
 *   text (keyword → risk → category)  →  thumbnail (only if it could still block an ALLOWED
 *   item, or before AI)  →  AI (only for UNKNOWN items, or all items in verify mode).
 * Any stage that fails for an otherwise-ALLOWED item yields ERROR, which is hidden.
 */
import { ALL_CATEGORY_IDS } from '../rules/categories';
import { findBlockedChannel } from '../rules/blocklist';
import { THRESHOLDS, TIMEOUTS, type ThresholdProfile } from '../shared/constants';
import { rulesFingerprint } from '../shared/settings';
import type {
  ClassificationResult,
  RiskScores,
  Settings,
  SignalSource,
  ThumbnailFeatures,
  VideoMetadata,
} from '../shared/types';
import { errorMessage, withTimeout } from '../shared/utils/async';
import { round2 } from '../shared/utils/matcher';
import { hasThumbnailSource, platformOfId } from '../shared/utils/platform';
import { CategoryClassifier } from './category-classifier';
import {
  prepareVideo,
  type AiProvider,
  type AiVerdict,
  type CategoryOutput,
  type ThumbnailAnalyzer,
} from './classifier.interface';
import { isCurrentModelScores } from './image-model';
import { KeywordClassifier } from './keyword-classifier';
import { aiDecision, categoryDecision, preScreen, riskScreen, type Decision } from './policy';
import { RiskClassifier, mergeRisk } from './risk-classifier';
import { thumbnailRisk } from './thumbnail-classifier';

export interface EngineDeps {
  thumbnail: ThumbnailAnalyzer | null;
  ai: AiProvider | null;
  now?: () => number;
  timeouts?: { thumbnailMs?: number; imageModelMs?: number; aiMs?: number };
}

export interface EngineOutput {
  result: ClassificationResult;
  /** Thumbnail features computed (or reused) during this run, for caching. */
  thumbnail: ThumbnailFeatures | null;
  /** AI verdict obtained (or reused) during this run, for caching. */
  aiVerdict: AiVerdict | null;
}

export interface ClassifyOptions {
  /** Previously computed thumbnail features for this video; avoids refetching. */
  thumbnail?: ThumbnailFeatures | null;
  /**
   * A verdict the current AI provider already gave for this exact metadata. AI verdicts do
   * not depend on the user's rules, so they survive rule changes and are not paid for twice.
   */
  aiVerdict?: AiVerdict | null;
}

/** Mutable state of one classification run. */
interface Run {
  meta: VideoMetadata;
  category: CategoryOutput;
  risk: RiskScores;
  thumbnail: ThumbnailFeatures | null;
  aiVerdict: AiVerdict | null;
  signals: Set<SignalSource>;
  matchedTerms: Set<string>;
  /** An optional stage failed; the decision may differ on retry. */
  transient: boolean;
}

const errorDecision = (reason: string): Decision => ({
  decision: 'ERROR',
  reasonCode: 'classifier-error',
  reason,
  category: null,
  confidence: 0,
});

export class ClassificationEngine {
  readonly rulesVersion: string;
  readonly thresholds: ThresholdProfile;
  private readonly keyword: KeywordClassifier;
  private readonly risk = new RiskClassifier();
  private readonly category: CategoryClassifier;
  private readonly now: () => number;
  private readonly thumbnailMs: number;
  private readonly imageModelMs: number;
  private readonly aiMs: number;

  constructor(
    readonly settings: Settings,
    private readonly deps: EngineDeps,
  ) {
    this.rulesVersion = rulesFingerprint(settings);
    this.thresholds = THRESHOLDS[settings.strictness];
    this.keyword = new KeywordClassifier(settings.keywords);
    this.category = new CategoryClassifier(settings.keywords, settings.channels.approved);
    this.now = deps.now ?? Date.now;
    this.thumbnailMs = deps.timeouts?.thumbnailMs ?? TIMEOUTS.thumbnailMs;
    this.imageModelMs = deps.timeouts?.imageModelMs ?? TIMEOUTS.imageModelMs;
    this.aiMs = deps.timeouts?.aiMs ?? TIMEOUTS.aiMs;
  }

  async classify(meta: VideoMetadata, options: ClassifyOptions = {}): Promise<EngineOutput> {
    const { settings, thresholds } = this;
    const video = prepareVideo(meta);
    const keyword = this.keyword.classify(video);
    const riskOut = this.risk.classify(video);
    const channelBlocked = findBlockedChannel(meta.channel, settings.channels.blocked);
    const run: Run = {
      meta,
      category: this.category.classify(video),
      risk: riskOut.risk,
      thumbnail: options.thumbnail ?? null,
      aiVerdict: options.aiVerdict ?? null,
      signals: new Set(['keyword', 'risk', 'category']),
      matchedTerms: new Set(Object.values(riskOut.matched).flat()),
      transient: false,
    };
    if (channelBlocked || run.category.approvedChannel || run.category.seedCategory) run.signals.add('channel');

    const early =
      preScreen({ isShort: meta.isShort, channelBlocked, keyword }, settings) ??
      riskScreen(run.risk, settings, thresholds, 'risk', riskOut.matched);
    if (early) return this.finish(run, early);

    if (!meta.title && !meta.extraText) {
      return this.finish(run, {
        decision: 'UNKNOWN',
        reasonCode: 'metadata-missing',
        reason: 'Video title unavailable, so it cannot be verified',
        category: null,
        confidence: 0,
      });
    }

    const decision = categoryDecision(run.category, keyword.allowedKeyword, settings, thresholds);
    if (decision.category) {
      for (const term of run.category.matched[decision.category] ?? []) run.matchedTerms.add(term);
    }
    if (decision.decision === 'BLOCKED') return this.finish(run, decision);

    // Cloud AI consent covers YouTube videos only: Facebook and website items never leave the
    // device (on-device AI may still review them).
    const aiAllowedHere = this.deps.ai !== null && (this.deps.ai.onDevice || platformOfId(meta.videoId) === 'youtube');
    const aiEligible =
      aiAllowedHere &&
      (decision.decision === 'UNKNOWN' || (settings.ai.mode === 'verify-all' && decision.reasonCode !== 'allowed-keyword'));

    const afterThumbnail = await this.thumbnailStage(run, decision, aiEligible);
    if (afterThumbnail) return this.finish(run, afterThumbnail);

    return this.finish(run, aiEligible ? await this.aiStage(run, decision) : decision);
  }

  /**
   * Returns a final decision if the thumbnail settles it, otherwise null to continue.
   * A Facebook item whose page showed no image (often the case in the reel player) has nothing
   * to check: it is decided on its text, like any video when thumbnail checks are turned off.
   * An image that exists but cannot be checked is a failure, and an ALLOWED item stays hidden;
   * with the image model on, that includes a model that cannot run.
   */
  private async thumbnailStage(run: Run, decision: Decision, aiEligible: boolean): Promise<Decision | null> {
    const analyzer = this.deps.thumbnail;
    if (!analyzer || !this.settings.thumbnailAnalysis) return null;
    const useModel = this.settings.imageModel;
    const hasSource = hasThumbnailSource(run.meta);
    // Cached features from before the model was on (or from another model) are checked again.
    if (useModel && hasSource && run.thumbnail && !isCurrentModelScores(run.thumbnail.model)) run.thumbnail = null;
    if (!run.thumbnail && !hasSource) return null;
    if (decision.decision !== 'ALLOWED' && !aiEligible) return null;
    try {
      run.thumbnail ??= await withTimeout(
        useModel ? 'Image check' : 'Thumbnail analysis',
        useModel ? this.imageModelMs : this.thumbnailMs,
        async (signal) => {
          const features = await analyzer.analyze(run.meta, signal, { model: useModel });
          if (useModel && !isCurrentModelScores(features.model)) throw new Error('The image model returned no scores');
          return features;
        },
      );
    } catch (error) {
      run.transient = true;
      // ALLOWED needs a passing thumbnail check; an UNKNOWN item simply stays hidden and is
      // not sent to AI without it.
      return decision.decision === 'ALLOWED' ? errorDecision(`Thumbnail check failed: ${errorMessage(error)}`) : decision;
    }
    run.signals.add('thumbnail');
    run.risk = mergeRisk(run.risk, thumbnailRisk(run.thumbnail, useModel));
    const blocked = riskScreen(run.risk, this.settings, this.thresholds);
    return blocked ? { ...blocked, reason: `Thumbnail: ${blocked.reason}` } : null;
  }

  private async aiStage(run: Run, decision: Decision): Promise<Decision> {
    const ai = this.deps.ai;
    if (!ai) return decision;
    const { meta } = run;
    try {
      run.aiVerdict ??= await withTimeout('AI review', this.aiMs, (signal) =>
        ai.classify(
          { title: meta.title || meta.extraText, channelName: meta.channel.name, description: meta.description, isShort: meta.isShort },
          signal,
        ),
      );
      const verdict = run.aiVerdict;
      run.signals.add('ai');
      const combined = aiDecision(decision, verdict, run.risk, this.settings, this.thresholds);
      run.risk = mergeRisk(run.risk, verdict.risk);
      return combined;
    } catch (error) {
      run.transient = true;
      if (decision.decision === 'ALLOWED') return errorDecision(`AI review failed: ${errorMessage(error)}`);
      return { ...decision, reason: `${decision.reason} (AI review unavailable)` };
    }
  }

  private finish(run: Run, decision: Decision): EngineOutput {
    const primary = decision.category;
    const scores = run.category.scores;
    const secondaryCategories = ALL_CATEGORY_IDS.filter((id) => id !== primary && scores[id] >= 0.35)
      .sort((a, b) => scores[b] - scores[a])
      .slice(0, 3);
    const result: ClassificationResult = {
      videoId: run.meta.videoId,
      category: primary,
      secondaryCategories,
      confidence: round2(decision.confidence),
      risk: {
        adult: round2(run.risk.adult),
        sexual: round2(run.risk.sexual),
        suggestive: round2(run.risk.suggestive),
        dance: round2(run.risk.dance),
        music: round2(run.risk.music),
      },
      decision: decision.decision,
      reasonCode: decision.reasonCode,
      reason: decision.reason,
      signals: [...run.signals],
      matchedTerms: [...run.matchedTerms].slice(0, 8),
      rulesVersion: this.rulesVersion,
      classifiedAt: this.now(),
      transient: run.transient || decision.decision === 'ERROR',
    };
    return { result, thumbnail: run.thumbnail, aiVerdict: run.aiVerdict };
  }
}
