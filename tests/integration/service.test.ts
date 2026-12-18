/**
 * ClassificationService: caching, rules-version reconciliation, transient results, statistics
 * and history retention, wired to the real engine with fake optional stages.
 */
import { describe, expect, it } from 'vitest';
import { ClassificationService, type ServiceDeps } from '../../src/background/classification-service';
import type { StatsRecorder } from '../../src/background/stats-accumulator';
import { ClassificationEngine } from '../../src/classifier/classification-engine';
import type { AiVerdict } from '../../src/classifier/classifier.interface';
import { rulesFingerprint } from '../../src/shared/settings';
import type { Settings, VideoMetadata } from '../../src/shared/types';
import { MemoryClassificationStore } from '../../src/storage/classification-storage';
import type { CountChange } from '../../src/storage/stats-storage';
import { FakeAi, FakeThumbnail, makeMeta, makeSettings, verdict, vid } from '../helpers';

class RecordingStats implements StatsRecorder {
  changes: CountChange[] = [];
  record(change: CountChange): void {
    this.changes.push(change);
  }
  reset(): Promise<void> {
    this.changes = [];
    return Promise.resolve();
  }
  flush(): Promise<void> {
    return Promise.resolve();
  }
}

interface Harness {
  service: ClassificationService;
  store: MemoryClassificationStore;
  stats: RecordingStats;
  thumb: FakeThumbnail;
  ai: FakeAi | null;
  engines: number;
  clock: { now: number };
  setSettings(next: Settings): void;
  fetchMetadata: { result: VideoMetadata | Error; calls: number };
  /** Videos a parent chose to show once; set `grantsFail` to make the lookup throw. */
  grants: Set<string>;
  grantsFail: boolean;
}

function harness(initial: Settings = makeSettings(), aiResult: AiVerdict | Error | null = null): Harness {
  let settings = initial;
  const h: Harness = {
    store: new MemoryClassificationStore(),
    stats: new RecordingStats(),
    thumb: new FakeThumbnail(),
    ai: aiResult ? new FakeAi(aiResult) : null,
    engines: 0,
    clock: { now: new Date(2026, 11, 18, 10).getTime() },
    setSettings: (next) => {
      settings = next;
    },
    fetchMetadata: { result: new Error('offline'), calls: 0 },
    grants: new Set(),
    grantsFail: false,
    service: null as unknown as ClassificationService,
  };
  const deps: ServiceDeps = {
    loadSettings: () => Promise.resolve(settings),
    store: h.store,
    stats: h.stats,
    createEngine: (s) => {
      h.engines++;
      return new ClassificationEngine(s, { thumbnail: h.thumb, ai: h.ai, now: () => h.clock.now });
    },
    fetchMetadata: () => {
      h.fetchMetadata.calls++;
      const r = h.fetchMetadata.result;
      return r instanceof Error ? Promise.reject(r) : Promise.resolve(r);
    },
    now: () => h.clock.now,
    log: () => undefined,
    isShownOnce: (videoId) => (h.grantsFail ? Promise.reject(new Error('session storage')) : Promise.resolve(h.grants.has(videoId))),
  };
  h.service = new ClassificationService(deps);
  return h;
}

const science = (n: number, title = 'How black holes work - astrophysics explained'): VideoMetadata =>
  makeMeta({ videoId: vid(n), title, channel: { name: 'Space Lab', handle: null, id: null } });
const vague = (n: number): VideoMetadata => makeMeta({ videoId: vid(n), title: 'Episode 12' });

describe('caching', () => {
  it('reuses a decision for the same video, metadata and rules', async () => {
    const h = harness();
    await h.service.classifyBatch([science(1)]);
    await h.service.classifyBatch([science(1)]);
    expect(h.thumb.calls).toBe(1);
  });

  it('re-classifies when the metadata changes (e.g. a recycled element shows a new title)', async () => {
    const h = harness();
    await h.service.classifyBatch([science(1)]);
    const out = await h.service.classifyBatch([science(1, 'Twerk compilation')]);
    expect(out.decisions[0]?.decision).toBe('BLOCKED');
  });

  it('de-duplicates the same video within a batch and concurrent batches', async () => {
    const h = harness();
    await Promise.all([h.service.classifyBatch([science(1), science(1)]), h.service.classifyBatch([science(1)])]);
    expect(h.thumb.calls).toBe(1);
  });

  it('never reuses a transient (failed optional stage) result', async () => {
    const h = harness();
    h.thumb.result = new Error('offline');
    expect((await h.service.classifyBatch([science(1)])).decisions[0]?.decision).toBe('ERROR');
    h.thumb.result = { skinRatio: 0, largestRegionRatio: 0, contentRatio: 1 };
    expect((await h.service.classifyBatch([science(1)])).decisions[0]?.decision).toBe('ALLOWED');
  });

  it('falls back to classifying again when the store fails, never to allowing', async () => {
    const h = harness();
    h.store.getMany = () => Promise.reject(new Error('disk'));
    h.store.putMany = () => Promise.reject(new Error('disk'));
    const out = await h.service.classifyBatch([science(1), vague(2)]);
    expect(out.decisions.map((d) => d.decision)).toEqual(['ALLOWED', 'UNKNOWN']);
  });

  it('ignores malformed stored records', async () => {
    const h = harness();
    await h.store.putMany([{ videoId: vid(1), result: { decision: 'ALLOWED' } } as never]);
    const out = await h.service.classifyBatch([vague(1)]);
    expect(out.decisions[0]?.decision).toBe('UNKNOWN');
  });
});

describe('rules version', () => {
  it('reloads settings when a content script reports a newer rules version', async () => {
    const before = makeSettings();
    const h = harness(before);
    expect((await h.service.classifyBatch([science(1)], rulesFingerprint(before))).decisions[0]?.decision).toBe('ALLOWED');

    const after = makeSettings((s) => (s.categories.science = false));
    h.setSettings(after);
    const out = await h.service.classifyBatch([science(1)], rulesFingerprint(after));
    expect(out.rulesVersion).toBe(rulesFingerprint(after));
    expect(out.decisions[0]?.decision).not.toBe('ALLOWED');
  });

  it('cached results from older rules are not reused after applySettings', async () => {
    const h = harness();
    await h.service.classifyBatch([science(1)]);
    h.service.applySettings(makeSettings((s) => (s.keywords.blocked = ['black holes'])));
    expect((await h.service.classifyBatch([science(1)])).decisions[0]?.decision).toBe('BLOCKED');
  });

  it('reuses a paid-for AI verdict across rule changes', async () => {
    const withAi = (mutate?: (s: Settings) => void): Settings =>
      makeSettings((s) => {
        s.ai.provider = 'chrome-builtin';
        mutate?.(s);
      });
    const h = harness(withAi(), verdict({ category: 'education', confidence: 0.95 }));
    await h.service.classifyBatch([vague(1)]);
    h.service.applySettings(withAi((s) => (s.strictness = 'standard')));
    await h.service.classifyBatch([vague(1)]);
    expect(h.ai?.calls).toBe(1);
  });
});

describe('statistics', () => {
  it('counts each video once per day', async () => {
    const h = harness();
    await h.service.classifyBatch([science(1), vague(2)]);
    await h.service.classifyBatch([science(1), vague(2)]);
    expect(h.stats.changes).toHaveLength(2);
    expect(h.stats.changes.every((c) => c.previous === null)).toBe(true);
  });

  it('moves the count when a decision changes on the same day', async () => {
    const h = harness();
    await h.service.classifyBatch([science(1)]);
    h.service.applySettings(makeSettings((s) => (s.categories.science = false)));
    await h.service.classifyBatch([science(1)]);
    expect(h.stats.changes).toHaveLength(2);
    expect(h.stats.changes[1]?.previous?.decision).toBe('ALLOWED');
  });

  it('counts the video again on a new day', async () => {
    const h = harness();
    await h.service.classifyBatch([science(1)]);
    h.clock.now += 86_400_000;
    await h.service.classifyBatch([science(1)]);
    expect(h.stats.changes).toHaveLength(2);
    expect(h.stats.changes[1]?.previous).toBeNull();
  });
});

describe('history and retention', () => {
  it('persists records when retention is on and serves history from the store', async () => {
    const h = harness();
    await h.service.classifyBatch([science(1), vague(2)]);
    expect(await h.store.count()).toBe(2);
    const page = await h.service.history({ decision: 'UNKNOWN' });
    expect(page.persisted).toBe(true);
    expect(page.records.map((r) => r.videoId)).toEqual([vid(2)]);
  });

  it('writes nothing to disk when retention is 0', async () => {
    const h = harness(makeSettings((s) => (s.privacy.historyRetentionDays = 0)));
    await h.service.classifyBatch([science(1)]);
    expect(await h.store.count()).toBe(0);
    const page = await h.service.history({});
    expect(page).toMatchObject({ persisted: false });
    expect(page.records).toHaveLength(1);
  });

  it('clears stored history when retention is turned off', async () => {
    const h = harness();
    await h.service.classifyBatch([science(1)]);
    await h.service.ready();
    h.service.applySettings(makeSettings((s) => (s.privacy.historyRetentionDays = 0)));
    await Promise.resolve();
    expect(await h.store.count()).toBe(0);
  });

  it('stores no description or thumbnail pixels', async () => {
    const h = harness();
    await h.service.classifyBatch([{ ...science(1), description: 'secret description text' }]);
    const [record] = (await h.service.history({})).records;
    expect(JSON.stringify(record)).not.toContain('secret description text');
  });
});

describe('classifyById (watch page / Shorts player)', () => {
  it('uses oEmbed metadata when available', async () => {
    const h = harness();
    h.fetchMetadata.result = science(5);
    const out = await h.service.classifyById({ videoId: vid(5), isShort: false, source: 'watch', fallback: null });
    expect(out.decision.decision).toBe('ALLOWED');
  });

  it('falls back to page metadata when oEmbed fails', async () => {
    const h = harness();
    const out = await h.service.classifyById({ videoId: vid(6), isShort: false, source: 'watch', fallback: science(6) });
    expect(out.decision.decision).toBe('ALLOWED');
  });

  it('hides the video when no metadata is available and does not cache that verdict', async () => {
    const h = harness();
    const req = { videoId: vid(7), isShort: false, source: 'watch' as const, fallback: null };
    expect((await h.service.classifyById(req)).decision.decision).toBe('UNKNOWN');
    h.fetchMetadata.result = science(7);
    expect((await h.service.classifyById(req)).decision.decision).toBe('ALLOWED');
    expect(h.fetchMetadata.calls).toBe(2);
  });

  it('applies the Shorts policy', async () => {
    const h = harness(makeSettings((s) => (s.shortsMode = 'block-all')));
    h.fetchMetadata.result = { ...science(8), isShort: true };
    const out = await h.service.classifyById({ videoId: vid(8), isShort: true, source: 'shorts-player', fallback: null });
    expect(out.decision.reasonCode).toBe('shorts-disabled');
  });
});

describe('classifyById for Facebook', () => {
  const FB = 'fb:2129277550987850';
  const reel = (title: string): VideoMetadata => ({ ...science(1, title), videoId: FB, isShort: true, source: 'facebook-player' });

  it('classifies what the page shows, without any lookup', async () => {
    const h = harness();
    const out = await h.service.classifyById({ videoId: FB, isShort: true, source: 'facebook-player', fallback: reel('How black holes work - astrophysics explained') });
    expect(out.decision).toMatchObject({ videoId: FB, decision: 'ALLOWED' });
    expect(h.fetchMetadata.calls).toBe(0);
  });

  it('re-checks when the page shows different text for the same reel', async () => {
    const h = harness();
    const req = { videoId: FB, isShort: true, source: 'facebook-player' as const };
    expect((await h.service.classifyById({ ...req, fallback: reel('Episode 12') })).decision.decision).toBe('UNKNOWN');
    expect((await h.service.classifyById({ ...req, fallback: reel('How black holes work - astrophysics explained') })).decision.decision).toBe('ALLOWED');
  });

  it('hides a reel the page says nothing about', async () => {
    const h = harness();
    const out = await h.service.classifyById({ videoId: FB, isShort: true, source: 'facebook-player', fallback: null });
    expect(out.decision).toMatchObject({ decision: 'UNKNOWN', reasonCode: 'metadata-missing' });
    expect(h.fetchMetadata.calls).toBe(0);
  });

  it('applies "block all Shorts" to reels too', async () => {
    const h = harness(makeSettings((s) => (s.shortsMode = 'block-all')));
    const out = await h.service.classifyById({ videoId: FB, isShort: true, source: 'facebook-player', fallback: reel('How black holes work - astrophysics explained') });
    expect(out.decision.reasonCode).toBe('shorts-disabled');
  });
});

describe('show once', () => {
  const byId = (n: number) => ({ videoId: vid(n), isShort: false, source: 'watch' as const, fallback: null });

  it('lets a granted, not-approved video play without changing the stored verdict or the statistics', async () => {
    const h = harness();
    h.fetchMetadata.result = vague(20);
    expect((await h.service.classifyById(byId(20))).decision.decision).toBe('UNKNOWN');

    h.grants.add(vid(20));
    const out = await h.service.classifyById(byId(20));
    expect(out.decision).toMatchObject({ decision: 'ALLOWED', reasonCode: 'shown-once' });
    expect((await h.service.record(vid(20)))?.result.decision).toBe('UNKNOWN');
    expect(h.stats.changes.every((c) => c.decision !== 'ALLOWED')).toBe(true);
    expect(await h.service.currentDecision(vid(20), false)).toMatchObject({ decision: 'UNKNOWN', reasonCode: 'no-category' });
  });

  it('never overrides a safety block', async () => {
    const h = harness(makeSettings((s) => (s.keywords.blocked = ['prank'])));
    h.fetchMetadata.result = science(21, 'Black holes prank');
    h.grants.add(vid(21));
    const out = await h.service.classifyById(byId(21));
    expect(out.decision).toMatchObject({ decision: 'BLOCKED', reasonCode: 'blocked-term' });
  });

  it('keeps the real verdict when the grant lookup fails', async () => {
    const h = harness();
    h.fetchMetadata.result = vague(22);
    h.grants.add(vid(22));
    h.grantsFail = true;
    expect((await h.service.classifyById(byId(22))).decision.decision).toBe('UNKNOWN');
  });

  it('does not affect the feed', async () => {
    const h = harness();
    h.grants.add(vid(23));
    const [decision] = (await h.service.classifyBatch([vague(23)])).decisions;
    expect(decision?.decision).toBe('UNKNOWN');
  });
});
