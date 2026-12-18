/**
 * End-to-end behaviour of the classification engine with fake thumbnail and AI stages.
 */
import { describe, expect, it } from 'vitest';
import { ClassificationEngine, type EngineDeps } from '../../src/classifier/classification-engine';
import { channelKey } from '../../src/rules/channel-identity';
import type { Settings, VideoMetadata } from '../../src/shared/types';
import { FakeAi, FakeThumbnail, NO_RISK, REVEALING_THUMB, makeMeta, makeSettings, verdict } from '../helpers';

function engine(settings: Settings = makeSettings(), deps: Partial<EngineDeps> = {}): ClassificationEngine {
  return new ClassificationEngine(settings, { thumbnail: new FakeThumbnail(), ai: null, now: () => 1_000, ...deps });
}

const SCIENCE = makeMeta({ title: 'How black holes work - astrophysics explained', channel: { name: 'Space Lab', handle: null, id: null } });
const VAGUE = makeMeta({ title: 'Episode 12', channel: { name: 'Some Channel', handle: null, id: null } });

async function decide(e: ClassificationEngine, meta: VideoMetadata): Promise<string> {
  return (await e.classify(meta)).result.decision;
}

describe('strict allowlist', () => {
  it('shows only approved, clearly categorised content', async () => {
    const e = engine();
    expect(await decide(e, SCIENCE)).toBe('ALLOWED');
    expect(await decide(e, VAGUE)).toBe('UNKNOWN');
    expect(await decide(e, makeMeta({ title: 'Minecraft lets play part 7' }))).toBe('BLOCKED');
  });

  it('hides everything outside the enabled categories', async () => {
    const e = engine(makeSettings((s) => (s.categories.science = false)));
    expect(await decide(e, SCIENCE)).not.toBe('ALLOWED');
  });

  it('treats a missing title as UNKNOWN, not ALLOWED', async () => {
    const e = engine();
    const out = await e.classify(makeMeta({ title: '', channel: { name: 'NASA', handle: '@nasa', id: null } }));
    expect(out.result).toMatchObject({ decision: 'UNKNOWN', reasonCode: 'metadata-missing' });
  });

  it('does not trust category words alone when the content is risky', async () => {
    const e = engine();
    const out = await e.classify(makeMeta({ title: 'Science experiment bikini edition' }));
    expect(out.result.decision).toBe('BLOCKED');
    expect(out.result.reasonCode).toBe('risk');
  });

  it('hides dance and music videos by default', async () => {
    const e = engine();
    expect(await decide(e, makeMeta({ title: 'Cricket team celebration dance challenge' }))).toBe('BLOCKED');
    expect(await decide(e, makeMeta({ title: 'Football anthem (Official Music Video)' }))).toBe('BLOCKED');
  });
});

describe('precedence', () => {
  it('blocked safety terms override allowed keywords', async () => {
    const e = engine(makeSettings((s) => (s.keywords.allowed = ['robotics'])));
    const out = await e.classify(makeMeta({ title: 'Robotics nsfw build' }));
    expect(out.result).toMatchObject({ decision: 'BLOCKED', reasonCode: 'blocked-term' });
  });

  it('an approved channel is still checked for inappropriate content', async () => {
    const ref = { name: 'Trusted Science', handle: '@trustedscience', id: null };
    const settings = makeSettings((s) => {
      s.channels.approved = [{ ...ref, key: channelKey(ref), category: 'science', addedAt: 1 }];
    });
    const e = engine(settings);
    expect(await decide(e, makeMeta({ title: 'Lab day 4', channel: ref }))).toBe('ALLOWED');
    expect(await decide(e, makeMeta({ title: 'Lab day 5: sexy lab coats', channel: ref }))).toBe('BLOCKED');
    expect(await decide(e, makeMeta({ title: 'Lab day 6: bikini special', channel: ref }))).toBe('BLOCKED');
  });

  it('an approved channel does not make a gaming video allowed when gaming clearly dominates', async () => {
    const ref = { name: 'Trusted Science', handle: '@trustedscience', id: null };
    const settings = makeSettings((s) => {
      s.channels.approved = [{ ...ref, key: channelKey(ref), category: 'science', addedAt: 1 }];
    });
    const out = await engine(settings).classify(makeMeta({ title: 'Fortnite gameplay walkthrough lets play', channel: ref }));
    expect(out.result.decision).not.toBe('ALLOWED');
  });

  it('a blocked channel hides even approved-category content', async () => {
    const ref = { name: 'Space Lab', handle: null, id: null };
    const e = engine(makeSettings((s) => (s.channels.blocked = [{ ...ref, key: channelKey(ref), addedAt: 1 }])));
    expect((await e.classify(SCIENCE)).result.reasonCode).toBe('channel-blocked');
  });
});

describe('Shorts', () => {
  it('blocks every Short in block-all mode', async () => {
    const e = engine(makeSettings((s) => (s.shortsMode = 'block-all')));
    expect((await e.classify({ ...SCIENCE, isShort: true })).result.reasonCode).toBe('shorts-disabled');
  });

  it('applies the normal strict checks to Shorts in approved-only mode', async () => {
    const e = engine();
    expect(await decide(e, { ...SCIENCE, isShort: true })).toBe('ALLOWED');
    expect(await decide(e, { ...VAGUE, isShort: true })).toBe('UNKNOWN');
    expect(await decide(e, makeMeta({ title: 'Twerk tutorial #shorts', isShort: true }))).toBe('BLOCKED');
  });
});

describe('thumbnail stage', () => {
  it('blocks an otherwise allowed video with a revealing thumbnail', async () => {
    const e = engine(makeSettings(), { thumbnail: new FakeThumbnail(REVEALING_THUMB) });
    const out = await e.classify(SCIENCE);
    expect(out.result.decision).toBe('BLOCKED');
    expect(out.result.reason).toMatch(/^Thumbnail/);
  });

  it('fails closed: a thumbnail failure turns ALLOWED into ERROR (hidden) and marks it transient', async () => {
    const e = engine(makeSettings(), { thumbnail: new FakeThumbnail(new Error('network down')) });
    const out = await e.classify(SCIENCE);
    expect(out.result).toMatchObject({ decision: 'ERROR', reasonCode: 'classifier-error', transient: true });
  });

  it('times out a hanging thumbnail check as ERROR', async () => {
    const hanging = { analyze: () => new Promise<never>(() => undefined) };
    const e = engine(makeSettings(), { thumbnail: hanging, timeouts: { thumbnailMs: 20 } });
    expect((await e.classify(SCIENCE)).result.decision).toBe('ERROR');
  });

  it('skips the thumbnail for items that are already hidden and when disabled', async () => {
    const thumb = new FakeThumbnail();
    await engine(makeSettings(), { thumbnail: thumb }).classify(VAGUE);
    expect(thumb.calls).toBe(0);
    await engine(makeSettings((s) => (s.thumbnailAnalysis = false)), { thumbnail: thumb }).classify(SCIENCE);
    expect(thumb.calls).toBe(0);
  });

  it('checks a Facebook item against the image its page showed', async () => {
    const thumb = new FakeThumbnail(REVEALING_THUMB);
    const fb = { ...SCIENCE, videoId: 'fb:2129277550987850', thumbnailUrl: 'https://scontent.xx.fbcdn.net/a.jpg' };
    expect(await decide(engine(makeSettings(), { thumbnail: thumb }), fb)).toBe('BLOCKED');
    expect(thumb.calls).toBe(1);
  });

  it('decides a Facebook item with no image on its text alone (nothing to check is not a failure)', async () => {
    const thumb = new FakeThumbnail(new Error('must not be called'));
    const out = await engine(makeSettings(), { thumbnail: thumb }).classify({ ...SCIENCE, videoId: 'fb:2129277550987850' });
    expect(out.result.decision).toBe('ALLOWED');
    expect(out.result.signals).not.toContain('thumbnail');
    expect(thumb.calls).toBe(0);
  });

  it('still blocks Facebook text that is not safe, image or not', async () => {
    const fb = makeMeta({ videoId: 'fb:2129277550987850', title: 'hot sexy dance reel' });
    expect(await decide(engine(), fb)).toBe('BLOCKED');
  });

  it('reuses cached thumbnail features', async () => {
    const thumb = new FakeThumbnail();
    const out = await engine(makeSettings(), { thumbnail: thumb }).classify(SCIENCE, { thumbnail: REVEALING_THUMB });
    expect(thumb.calls).toBe(0);
    expect(out.result.decision).toBe('BLOCKED');
  });
});

describe('AI stage', () => {
  const withAi = (ai: FakeAi, mutate?: (s: Settings) => void): ClassificationEngine =>
    engine(makeSettings((s) => {
      s.ai.provider = 'chrome-builtin';
      mutate?.(s);
    }), { ai });

  it('can promote an UNKNOWN item to ALLOWED', async () => {
    const ai = new FakeAi(verdict({ category: 'education', confidence: 0.95 }));
    const out = await withAi(ai).classify(VAGUE);
    expect(out.result).toMatchObject({ decision: 'ALLOWED', reasonCode: 'ai-approved' });
    expect(out.aiVerdict?.category).toBe('education');
  });

  it('is not asked about items that are already allowed or blocked (unknown-only mode)', async () => {
    const ai = new FakeAi();
    await withAi(ai).classify(SCIENCE);
    await withAi(ai).classify(makeMeta({ title: 'nsfw clip' }));
    expect(ai.calls).toBe(0);
  });

  it('cannot override local risk', async () => {
    const ai = new FakeAi(verdict({ category: 'science', confidence: 1 }));
    const out = await withAi(ai).classify(makeMeta({ title: 'Seductive science' }));
    expect(out.result.decision).toBe('BLOCKED');
  });

  it('AI failure keeps an UNKNOWN item hidden and marks it transient', async () => {
    const out = await withAi(new FakeAi(new Error('quota'))).classify(VAGUE);
    expect(out.result).toMatchObject({ decision: 'UNKNOWN', transient: true });
    expect(out.result.reason).toContain('AI review unavailable');
  });

  it('in verify-all mode AI failure turns ALLOWED into ERROR', async () => {
    const out = await withAi(new FakeAi(new Error('offline')), (s) => (s.ai.mode = 'verify-all')).classify(SCIENCE);
    expect(out.result.decision).toBe('ERROR');
  });

  it('in verify-all mode AI risk blocks an allowed item', async () => {
    const ai = new FakeAi(verdict({ category: 'science', risk: { ...NO_RISK, suggestive: 0.95 } }));
    const out = await withAi(ai, (s) => (s.ai.mode = 'verify-all')).classify(SCIENCE);
    expect(out.result).toMatchObject({ decision: 'BLOCKED', reasonCode: 'ai-risk' });
  });

  it('reuses a cached verdict instead of asking again', async () => {
    const ai = new FakeAi();
    const out = await withAi(ai).classify(VAGUE, { aiVerdict: verdict({ category: 'news', confidence: 0.99 }) });
    expect(ai.calls).toBe(0);
    expect(out.result.category).toBe('news');
  });

  it('never sends Facebook items to a cloud AI, but lets on-device AI review them', async () => {
    const facebookItem = { ...VAGUE, videoId: 'fb:1888637352331132', source: 'facebook-feed' as const };
    const cloud = Object.assign(new FakeAi(verdict({ category: 'education', confidence: 0.95 })), { onDevice: false });
    const fromCloud = await withAi(cloud).classify(facebookItem);
    expect(cloud.calls).toBe(0);
    expect(fromCloud.result.decision).toBe('UNKNOWN');

    const onDevice = new FakeAi(verdict({ category: 'education', confidence: 0.95 }));
    const fromDevice = await withAi(onDevice).classify(facebookItem);
    expect(onDevice.calls).toBe(1);
    expect(fromDevice.result.decision).toBe('ALLOWED');

    // YouTube videos still go to the cloud AI the user consented to.
    await withAi(cloud).classify(VAGUE);
    expect(cloud.calls).toBe(1);
  });

  it('sends only title, channel name, description and the Short flag', async () => {
    const ai = new FakeAi();
    await withAi(ai).classify({ ...VAGUE, description: 'desc', channel: { name: 'Some Channel', handle: '@some', id: 'UC1234567890123456789012' } });
    expect(Object.keys(ai.inputs[0] ?? {}).sort()).toEqual(['channelName', 'description', 'isShort', 'title']);
  });
});

describe('result shape', () => {
  it('includes primary and secondary categories, risk, confidence and a reason', async () => {
    const out = await engine().classify(makeMeta({ title: 'NASA rocket launch documentary' }));
    const r = out.result;
    expect(r.category).not.toBeNull();
    expect(r.secondaryCategories.length).toBeGreaterThan(0);
    expect(Object.keys(r.risk).sort()).toEqual(['adult', 'dance', 'music', 'sexual', 'suggestive']);
    expect(r.confidence).toBeGreaterThan(0);
    expect(r.reason.length).toBeGreaterThan(0);
    expect(r.rulesVersion).toBe(engine().rulesVersion);
  });

  it('changes rulesVersion when a decision-relevant setting changes', () => {
    expect(engine(makeSettings((s) => (s.strictness = 'maximum'))).rulesVersion).not.toBe(engine().rulesVersion);
    expect(engine(makeSettings((s) => (s.privacy.historyRetentionDays = 30))).rulesVersion).toBe(engine().rulesVersion);
  });
});

describe('selectable categories', () => {
  const ch = { name: 'Some Channel', handle: null, id: null };
  const title = (t: string): VideoMetadata => makeMeta({ title: t, channel: ch });

  it('hides a new category until the user turns it on', async () => {
    const cartoon = title('Tom and Jerry | Classic Cartoon Compilation');
    expect(await decide(engine(), cartoon)).not.toBe('ALLOWED');
    expect(await decide(engine(makeSettings((s) => (s.categories.cartoons = true))), cartoon)).toBe('ALLOWED');
  });

  it('shows music only when the Music category is on, and still hides dance and explicit music videos', async () => {
    const song = title('Coke Studio Bangla | Season 3 | Official Music Video');
    expect(await decide(engine(), song)).toBe('BLOCKED');
    const musicOn = engine(makeSettings((s) => (s.categories.music = true)));
    expect(await decide(musicOn, song)).toBe('ALLOWED');
    expect(await decide(musicOn, title('Dance cover | Official Music Video'))).toBe('BLOCKED');
    expect(await decide(musicOn, title('New song (Explicit) | Official Music Video'))).toBe('BLOCKED');
    expect(await decide(musicOn, title('Item song | Official Music Video'))).toBe('BLOCKED');
  });

  it('keeps coding videos visible through Technology for users who have not turned Programming on', async () => {
    const upgraded = makeSettings((s) => (s.categories.programming = false));
    expect(await decide(engine(upgraded), title('React JS crash course'))).toBe('ALLOWED');
  });

  it('turning a category off hides content that is mostly that category', async () => {
    const gaming = title('Minecraft for kids: lets play gameplay');
    expect(await decide(engine(), gaming)).toBe('BLOCKED');
  });

  it('safety checks still win inside newly approved categories', async () => {
    const all = makeSettings((s) => {
      for (const id of Object.keys(s.categories) as (keyof typeof s.categories)[]) s.categories[id] = true;
    });
    const e = engine(all);
    expect(await decide(e, title('Family Guy funniest moments | cartoon compilation'))).toBe('BLOCKED');
    expect(await decide(e, title('Adult animation short film'))).toBe('BLOCKED');
    expect(await decide(e, title('Hot scenes from the movie | Official trailer'))).toBe('BLOCKED');
    expect(await decide(e, title('Gym girl workout routine'))).toBe('BLOCKED');
    expect(await decide(e, title('Animals mating in the wild'))).toBe('BLOCKED');
    expect(await decide(e, title('Anime fan service moments'))).toBe('BLOCKED');
    expect(await decide(e, title('Tom and Jerry | Classic Cartoon Compilation'))).toBe('ALLOWED');
  });

  it('Romance & dating can never be approved', async () => {
    const all = makeSettings((s) => {
      for (const id of Object.keys(s.categories) as (keyof typeof s.categories)[]) s.categories[id] = true;
    });
    expect(await decide(engine(all), title('How to flirt on a first date'))).not.toBe('ALLOWED');
  });
});
