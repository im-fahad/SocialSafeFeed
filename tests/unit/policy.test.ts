import { describe, expect, it } from 'vitest';
import type { CategoryOutput, KeywordOutput } from '../../src/classifier/classifier.interface';
import { activeRiskDimensions, aiDecision, categoryDecision, preScreen, riskScreen, type Decision } from '../../src/classifier/policy';
import { ALL_CATEGORY_IDS, type CategoryId } from '../../src/rules/categories';
import { THRESHOLDS } from '../../src/shared/constants';
import { NO_RISK, makeSettings, verdict } from '../helpers';

const strict = THRESHOLDS.strict;
const noKeyword: KeywordOutput = { hardBlock: null, allowedKeyword: null };

function categories(scores: Partial<Record<CategoryId, number>>): CategoryOutput {
  const all = Object.fromEntries(ALL_CATEGORY_IDS.map((id) => [id, 0])) as Record<CategoryId, number>;
  return { scores: { ...all, ...scores }, matched: {}, approvedChannel: null, seedCategory: null };
}

describe('preScreen', () => {
  it('blocks Shorts when Shorts are turned off', () => {
    const s = makeSettings((x) => (x.shortsMode = 'block-all'));
    expect(preScreen({ isShort: true, channelBlocked: null, keyword: noKeyword }, s)?.reasonCode).toBe('shorts-disabled');
    expect(preScreen({ isShort: false, channelBlocked: null, keyword: noKeyword }, s)).toBeNull();
  });

  it('does not block Shorts in approved-only mode (they go through the normal checks)', () => {
    expect(preScreen({ isShort: true, channelBlocked: null, keyword: noKeyword }, makeSettings())).toBeNull();
  });

  it('blocks a blocked channel and a hard-blocked term', () => {
    expect(preScreen({ isShort: false, channelBlocked: { name: 'X' }, keyword: noKeyword }, makeSettings())?.reasonCode).toBe('channel-blocked');
    const keyword: KeywordOutput = { hardBlock: { term: 'nsfw', source: 'builtin', dimension: 'adult' }, allowedKeyword: null };
    expect(preScreen({ isShort: false, channelBlocked: null, keyword }, makeSettings())?.reasonCode).toBe('blocked-term');
  });
});

describe('riskScreen', () => {
  it('blocks at or above the threshold of the active strictness profile', () => {
    const s = makeSettings();
    expect(riskScreen({ ...NO_RISK, suggestive: strict.risk.suggestive }, s, strict)?.decision).toBe('BLOCKED');
    expect(riskScreen({ ...NO_RISK, suggestive: strict.risk.suggestive - 0.01 }, s, strict)).toBeNull();
  });

  it('ignores music and dance risk when those filters are turned off', () => {
    const s = makeSettings((x) => {
      x.blockMusic = false;
      x.blockDance = false;
    });
    expect(activeRiskDimensions(s)).toEqual(['adult', 'sexual', 'suggestive']);
    expect(riskScreen({ ...NO_RISK, music: 1, dance: 1 }, s, strict)).toBeNull();
  });

  it('steps the music filter aside when the Music category is approved, but keeps dance and safety checks', () => {
    const s = makeSettings((x) => (x.categories.music = true));
    expect(s.blockMusic).toBe(true);
    expect(activeRiskDimensions(s)).toEqual(['adult', 'sexual', 'suggestive', 'dance']);
    expect(riskScreen({ ...NO_RISK, music: 1 }, s, strict)).toBeNull();
    expect(riskScreen({ ...NO_RISK, music: 1, dance: 0.9 }, s, strict)?.decision).toBe('BLOCKED');
    expect(riskScreen({ ...NO_RISK, music: 1, suggestive: 0.9 }, s, strict)?.decision).toBe('BLOCKED');
  });

  it('keeps the music filter while the Music category is off', () => {
    expect(activeRiskDimensions(makeSettings())).toContain('music');
  });

  it('stricter profiles block lower risk', () => {
    const s = makeSettings();
    const risk = { ...NO_RISK, adult: 0.35 };
    expect(riskScreen(risk, s, THRESHOLDS.standard)).toBeNull();
    expect(riskScreen(risk, s, THRESHOLDS.maximum)?.decision).toBe('BLOCKED');
  });
});

describe('categoryDecision (strict allowlist)', () => {
  const s = makeSettings();

  it('allows an enabled category with enough confidence', () => {
    const d = categoryDecision(categories({ science: 0.95 }), null, s, strict);
    expect(d).toMatchObject({ decision: 'ALLOWED', reasonCode: 'category-match', category: 'science' });
  });

  it('hides content with no approved category as UNKNOWN', () => {
    expect(categoryDecision(categories({}), null, s, strict)).toMatchObject({ decision: 'UNKNOWN', reasonCode: 'no-category' });
  });

  it('hides low-confidence matches as UNKNOWN', () => {
    const d = categoryDecision(categories({ science: strict.minConfidence - 0.05 }), null, s, strict);
    expect(d).toMatchObject({ decision: 'UNKNOWN', reasonCode: 'low-confidence' });
  });

  it('competing turned-off categories lower confidence', () => {
    const d = categoryDecision(categories({ technology: 0.7, gaming: 0.55 }), null, s, strict);
    expect(d.decision).toBe('UNKNOWN');
    expect(d.reason).toContain('Gaming');
  });

  it('competing restricted categories lower confidence', () => {
    const d = categoryDecision(categories({ technology: 0.7, romance: 0.55 }), null, s, strict);
    expect(d.decision).toBe('UNKNOWN');
    expect(d.reason).toContain('Romance');
  });

  it('blocks when a restricted category clearly wins', () => {
    const d = categoryDecision(categories({ technology: 0.4, romance: 0.9 }), null, s, strict);
    expect(d).toMatchObject({ decision: 'BLOCKED', reasonCode: 'restricted-category', category: 'romance' });
  });

  it('blocks when a turned-off category such as Gaming clearly wins', () => {
    const d = categoryDecision(categories({ kids: 0.85, gaming: 0.9 }), null, s, strict);
    expect(d).toMatchObject({ decision: 'BLOCKED', reasonCode: 'category-disabled', category: 'gaming' });
  });

  it('a turned-off related category neither competes nor blocks', () => {
    const off = makeSettings((x) => (x.categories.programming = false));
    const d = categoryDecision(categories({ technology: 0.7, programming: 0.97 }), null, off, strict);
    expect(d).toMatchObject({ decision: 'ALLOWED', category: 'technology', confidence: 0.7 });
  });

  it('a related category does not lift a weak enabled match', () => {
    const d = categoryDecision(categories({ kids: 0.4, cartoons: 0.95 }), null, s, strict);
    expect(d.decision).toBe('UNKNOWN');
  });

  it('with nothing enabled matching, a related turned-off category still explains the block', () => {
    const d = categoryDecision(categories({ cartoons: 0.95 }), null, s, strict);
    expect(d).toMatchObject({ decision: 'BLOCKED', reasonCode: 'category-disabled', category: 'cartoons' });
  });

  it('allows a newly approved category', () => {
    const on = makeSettings((x) => (x.categories.cartoons = true));
    expect(categoryDecision(categories({ kids: 0.4, cartoons: 0.95 }), null, on, strict)).toMatchObject({
      decision: 'ALLOWED',
      category: 'cartoons',
    });
  });

  it('blocks a category the user turned off', () => {
    const off = makeSettings((x) => (x.categories.sports = false));
    expect(categoryDecision(categories({ sports: 0.95 }), null, off, strict)).toMatchObject({ decision: 'BLOCKED', reasonCode: 'category-disabled' });
  });

  it('allows an allowed keyword even with no category', () => {
    expect(categoryDecision(categories({}), 'robotics', s, strict)).toMatchObject({ decision: 'ALLOWED', reasonCode: 'allowed-keyword' });
  });

  it('never allows anything when every category is off', () => {
    const none = makeSettings((x) => {
      for (const id of Object.keys(x.categories) as (keyof typeof x.categories)[]) x.categories[id] = false;
    });
    expect(categoryDecision(categories({ science: 0.99 }), null, none, strict).decision).not.toBe('ALLOWED');
  });
});

describe('aiDecision', () => {
  const s = makeSettings();
  const unknown: Decision = { decision: 'UNKNOWN', reasonCode: 'no-category', reason: 'x', category: null, confidence: 0 };
  const allowed: Decision = { decision: 'ALLOWED', reasonCode: 'category-match', reason: 'x', category: 'science', confidence: 0.9 };

  it('promotes UNKNOWN only for a confident, enabled category', () => {
    expect(aiDecision(unknown, verdict({ category: 'science', confidence: 0.9 }), NO_RISK, s, strict).decision).toBe('ALLOWED');
    expect(aiDecision(unknown, verdict({ category: 'science', confidence: 0.5 }), NO_RISK, s, strict).decision).toBe('UNKNOWN');
    expect(aiDecision(unknown, verdict({ category: 'gaming', confidence: 0.99 }), NO_RISK, s, strict).decision).toBe('UNKNOWN');
    expect(aiDecision(unknown, verdict({ category: 'other', confidence: 0.99 }), NO_RISK, s, strict).decision).toBe('UNKNOWN');
  });

  it('AI risk blocks even an allowed item', () => {
    const d = aiDecision(allowed, verdict({ risk: { ...NO_RISK, sexual: 0.9 } }), NO_RISK, s, strict);
    expect(d).toMatchObject({ decision: 'BLOCKED', reasonCode: 'ai-risk' });
  });

  it('AI can never lower local risk', () => {
    const localRisk = { ...NO_RISK, suggestive: 0.9 };
    expect(aiDecision(unknown, verdict({ category: 'science', confidence: 1 }), localRisk, s, strict).decision).toBe('BLOCKED');
  });

  it('a confident disagreement demotes ALLOWED to UNKNOWN', () => {
    expect(aiDecision(allowed, verdict({ category: 'entertainment', confidence: 0.95 }), NO_RISK, s, strict)).toMatchObject({
      decision: 'UNKNOWN',
      reasonCode: 'ai-disagrees',
    });
  });
});
