/**
 * The service worker's classification front end: caching, rules-version reconciliation,
 * de-duplication of concurrent work, history and statistics. It has no chrome.* access of
 * its own; everything platform-specific is injected, so it can be integration-tested.
 *
 * Cache rules (fail closed):
 *   - a cached result is reused only if it was produced under the current rules version,
 *     from the same metadata, and was not transient (no failed optional stage);
 *   - storage failures degrade to "classify again", never to "allow".
 */
import type { ClassificationEngine } from '../classifier/classification-engine';
import { LIMITS } from '../shared/constants';
import { canShowOnce, shownOnce } from '../shared/show-once';
import type { DecisionSummary, MetadataSource, Settings, VideoMetadata, VideoRecord } from '../shared/types';
import { LruMap, errorMessage, localDay } from '../shared/utils/async';
import { platformOfId } from '../shared/utils/platform';
import { metadataHash } from '../shared/utils/youtube';
import { queryRecords, type ClassificationStore, type HistoryQuery } from '../storage/classification-storage';
import type { StatsRecorder } from './stats-accumulator';

const DAY_MS = 86_400_000;
const PRUNE_INTERVAL_MS = 60 * 60 * 1000;
/** Re-save lastSeenAt for a re-seen video at most this often. */
const TOUCH_INTERVAL_MS = 5 * 60 * 1000;

/** Identifies which AI produced a cached verdict; a different provider or model re-asks. */
export function aiCacheKey(settings: Settings): string {
  return `${settings.ai.provider}|${settings.ai.model}`;
}

export interface ServiceDeps {
  loadSettings(): Promise<Settings>;
  store: ClassificationStore;
  stats: StatsRecorder;
  createEngine(settings: Settings): ClassificationEngine;
  fetchMetadata(videoId: string, isShort: boolean, source: MetadataSource): Promise<VideoMetadata>;
  /** Whether a parent chose to show this video once (player pages only). */
  isShownOnce?(videoId: string): Promise<boolean>;
  now?: () => number;
  log?: (message: string, error?: unknown) => void;
}

export function summarize(record: VideoRecord): DecisionSummary {
  const r = record.result;
  return {
    videoId: r.videoId,
    decision: r.decision,
    category: r.category,
    confidence: r.confidence,
    reasonCode: r.reasonCode,
    reason: r.reason,
  };
}

export interface ByIdRequest {
  videoId: string;
  isShort: boolean;
  source: MetadataSource;
  fallback: VideoMetadata | null;
}

export class ClassificationService {
  private settings: Settings | null = null;
  private engine: ClassificationEngine | null = null;
  private reloading: Promise<void> | null = null;
  private readonly memory = new LruMap<string, VideoRecord>(LIMITS.memoryCacheSize);
  private readonly inflight = new Map<string, Promise<VideoRecord>>();
  private lastPruneAt = 0;
  private readonly now: () => number;
  private readonly log: (message: string, error?: unknown) => void;

  constructor(private readonly deps: ServiceDeps) {
    this.now = deps.now ?? Date.now;
    this.log = deps.log ?? ((message, error) => console.warn(`[YouTube Safe Feed] ${message}`, error ?? ''));
  }

  applySettings(settings: Settings): void {
    const previous = this.settings;
    this.settings = settings;
    this.engine = this.deps.createEngine(settings);
    const historyTurnedOff = previous !== null && previous.privacy.historyRetentionDays > 0 && settings.privacy.historyRetentionDays === 0;
    if (historyTurnedOff) {
      this.deps.store.clear().catch((error: unknown) => this.log('Could not clear history', error));
    }
  }

  /** Current engine; reloads settings first if the caller expects a different rules version. */
  async ready(expectedRulesVersion?: string): Promise<{ engine: ClassificationEngine; settings: Settings }> {
    const stale = expectedRulesVersion !== undefined && expectedRulesVersion !== '' && expectedRulesVersion !== this.engine?.rulesVersion;
    if (!this.engine || stale) {
      this.reloading ??= this.deps
        .loadSettings()
        .then((settings) => this.applySettings(settings))
        .finally(() => {
          this.reloading = null;
        });
      await this.reloading;
    }
    if (!this.engine || !this.settings) throw new Error('Classifier not initialised');
    return { engine: this.engine, settings: this.settings };
  }

  private get persist(): boolean {
    return (this.settings?.privacy.historyRetentionDays ?? 0) > 0;
  }

  async classifyBatch(items: readonly VideoMetadata[], expectedRulesVersion?: string): Promise<{ rulesVersion: string; decisions: DecisionSummary[] }> {
    const { engine } = await this.ready(expectedRulesVersion);
    const unique = [...new Map(items.map((m) => [m.videoId, m])).values()];
    const previous = await this.lookupMany(unique.map((m) => m.videoId));
    const dirty: VideoRecord[] = [];
    const records = await Promise.all(
      unique.map(async (meta) => {
        const { record, changed } = await this.resolve(engine, meta, previous.get(meta.videoId) ?? null);
        if (changed) dirty.push(record);
        return record;
      }),
    );
    await this.save(dirty);
    this.maybePrune();
    return { rulesVersion: engine.rulesVersion, decisions: records.map(summarize) };
  }

  /**
   * Watch page / Shorts player: classify a video from its id alone. YouTube videos are looked
   * up through oEmbed. Facebook has no public lookup, so its player sends what the page shows,
   * and that is classified (and cached by its metadata) like a feed item.
   */
  async classifyById(request: ByIdRequest, expectedRulesVersion?: string): Promise<{ rulesVersion: string; decision: DecisionSummary }> {
    const answer = await this.classifyByIdOnly(request, expectedRulesVersion);
    // A "show once" grant changes the answer for the player only; the stored verdict, the feed
    // and the statistics keep the real decision.
    if (canShowOnce(answer.decision) && (await this.shownOnce(request.videoId))) {
      return { ...answer, decision: shownOnce(answer.decision) };
    }
    return answer;
  }

  private async shownOnce(videoId: string): Promise<boolean> {
    try {
      return (await this.deps.isShownOnce?.(videoId)) ?? false;
    } catch {
      return false;
    }
  }

  /** The last stored result for a video, for the parent's "show once" page. */
  async record(videoId: string): Promise<VideoRecord | null> {
    await this.ready();
    return (await this.lookupMany([videoId])).get(videoId) ?? null;
  }

  /**
   * The current verdict for a video a parent wants to show once: the stored one, or for YouTube
   * a fresh check by id. Null when there is nothing to go on (a Facebook video not seen lately).
   */
  async currentDecision(videoId: string, isShort: boolean): Promise<DecisionSummary | null> {
    const { engine } = await this.ready();
    const record = await this.record(videoId);
    if (record && this.isReusable(record, engine)) return summarize(record);
    if (platformOfId(videoId) !== 'youtube') return record ? summarize(record) : null;
    const answer = await this.classifyByIdOnly({ videoId, isShort, source: isShort ? 'shorts-player' : 'watch', fallback: null });
    return answer.decision;
  }

  private async classifyByIdOnly(request: ByIdRequest, expectedRulesVersion?: string): Promise<{ rulesVersion: string; decision: DecisionSummary }> {
    const { engine } = await this.ready(expectedRulesVersion);
    const previous = (await this.lookupMany([request.videoId])).get(request.videoId) ?? null;
    if (platformOfId(request.videoId) !== 'youtube') {
      const meta = request.fallback
        ? { ...request.fallback, isShort: request.isShort, source: request.source }
        : emptyMetadata(request);
      const { record, changed } = await this.resolve(engine, meta, previous);
      if (changed) await this.save([record]);
      return { rulesVersion: engine.rulesVersion, decision: summarize(record) };
    }
    if (
      previous &&
      this.isReusable(previous, engine) &&
      previous.isShort === request.isShort &&
      previous.result.reasonCode !== 'metadata-missing'
    ) {
      const changed = this.touch(previous);
      if (changed) await this.save([previous]);
      return { rulesVersion: engine.rulesVersion, decision: summarize(previous) };
    }

    let meta: VideoMetadata;
    let lookupFailed = false;
    try {
      meta = await this.deps.fetchMetadata(request.videoId, request.isShort, request.source);
    } catch (error) {
      this.log('Video details lookup failed', errorMessage(error));
      lookupFailed = true;
      meta = request.fallback?.title
        ? { ...request.fallback, isShort: request.isShort, source: request.source }
        : emptyMetadata(request);
    }
    const { record } = await this.resolve(engine, meta, previous);
    if (lookupFailed && !meta.title) {
      // A network failure must not be cached as a lasting verdict; retry next time.
      record.result = { ...record.result, transient: true };
    }
    await this.save([record]);
    return { rulesVersion: engine.rulesVersion, decision: summarize(record) };
  }

  private isReusable(record: VideoRecord, engine: ClassificationEngine, hash?: string): boolean {
    return (
      record.result.rulesVersion === engine.rulesVersion &&
      !record.result.transient &&
      (hash === undefined || record.inputHash === hash)
    );
  }

  private async resolve(
    engine: ClassificationEngine,
    meta: VideoMetadata,
    previous: VideoRecord | null,
  ): Promise<{ record: VideoRecord; changed: boolean }> {
    const hash = metadataHash(meta);
    if (previous && this.isReusable(previous, engine, hash)) {
      const changed = this.touch(previous);
      this.memory.set(previous.videoId, previous);
      return { record: previous, changed };
    }
    const key = `${meta.videoId}|${hash}|${engine.rulesVersion}`;
    let pending = this.inflight.get(key);
    if (!pending) {
      const aiKey = aiCacheKey(engine.settings);
      const cachedAi = previous?.inputHash === hash && previous.ai?.key === aiKey ? previous.ai.verdict : null;
      pending = engine
        .classify(meta, { thumbnail: previous?.thumbnail ?? null, aiVerdict: cachedAi })
        .then((out) =>
          this.commit(meta, hash, out.result, out.thumbnail, out.aiVerdict ? { key: aiKey, verdict: out.aiVerdict } : null, previous),
        )
        .finally(() => this.inflight.delete(key));
      this.inflight.set(key, pending);
    }
    return { record: await pending, changed: true };
  }

  private commit(
    meta: VideoMetadata,
    hash: string,
    result: VideoRecord['result'],
    thumbnail: VideoRecord['thumbnail'],
    ai: VideoRecord['ai'],
    previous: VideoRecord | null,
  ): VideoRecord {
    const now = this.now();
    const existing = this.memory.get(meta.videoId) ?? previous;
    const record: VideoRecord = {
      videoId: meta.videoId,
      inputHash: hash,
      title: meta.title || meta.extraText,
      channel: meta.channel,
      isShort: meta.isShort,
      result,
      thumbnail,
      ai,
      firstSeenAt: existing?.firstSeenAt ?? now,
      lastSeenAt: now,
      countedDay: existing?.countedDay ?? '',
      countedDecision: existing?.countedDecision ?? result.decision,
      countedCategory: existing?.countedCategory ?? 'none',
    };
    this.count(record);
    this.memory.set(record.videoId, record);
    return record;
  }

  /** Counts each video once per day; moves the count if its decision changed today. */
  private count(record: VideoRecord): boolean {
    const today = localDay(this.now());
    const decision = record.result.decision;
    const category = record.result.category ?? 'none';
    if (record.countedDay !== today) {
      this.deps.stats.record({ day: today, decision, category, previous: null });
    } else if (record.countedDecision !== decision || record.countedCategory !== category) {
      this.deps.stats.record({
        day: today,
        decision,
        category,
        previous: { decision: record.countedDecision, category: record.countedCategory },
      });
    } else {
      return false;
    }
    record.countedDay = today;
    record.countedDecision = decision;
    record.countedCategory = category;
    return true;
  }

  /** Marks a cached record as seen again. Returns true if it needs saving. */
  private touch(record: VideoRecord): boolean {
    const now = this.now();
    const counted = this.count(record);
    const stale = now - record.lastSeenAt > TOUCH_INTERVAL_MS;
    if (stale) record.lastSeenAt = now;
    return counted || stale;
  }

  private async lookupMany(videoIds: readonly string[]): Promise<Map<string, VideoRecord>> {
    const found = new Map<string, VideoRecord>();
    const missing: string[] = [];
    for (const id of videoIds) {
      const hit = this.memory.get(id);
      if (hit) found.set(id, hit);
      else missing.push(id);
    }
    if (missing.length > 0 && this.persist) {
      try {
        const stored = await this.deps.store.getMany(missing);
        for (const [id, record] of stored) {
          if (isWellFormedRecord(record)) found.set(id, record);
        }
      } catch (error) {
        this.log('Could not read the classification cache; classifying again', error);
      }
    }
    return found;
  }

  private async save(records: readonly VideoRecord[]): Promise<void> {
    if (records.length === 0 || !this.persist) return;
    try {
      await this.deps.store.putMany(records);
    } catch (error) {
      this.log('Could not save classification history', error);
    }
  }

  maybePrune(force = false): void {
    const now = this.now();
    if (!force && now - this.lastPruneAt < PRUNE_INTERVAL_MS) return;
    this.lastPruneAt = now;
    const days = this.settings?.privacy.historyRetentionDays ?? 0;
    if (days === 0) return;
    this.deps.store.prune(now - days * DAY_MS).catch((error: unknown) => this.log('Could not prune history', error));
  }

  async history(query: HistoryQuery): Promise<{ records: VideoRecord[]; persisted: boolean }> {
    await this.ready();
    if (this.persist) return { records: await this.deps.store.query(query), persisted: true };
    return { records: queryRecords(this.memory.values(), query), persisted: false };
  }

  async clearHistory(): Promise<void> {
    this.memory.clear();
    await this.deps.store.clear();
  }
}

function emptyMetadata(request: ByIdRequest): VideoMetadata {
  return {
    videoId: request.videoId,
    title: '',
    channel: { name: '', handle: null, id: null },
    description: '',
    extraText: '',
    isShort: request.isShort,
    source: request.source,
  };
}

/** Records read back from IndexedDB are checked before reuse; anything odd is reclassified. */
function isWellFormedRecord(record: unknown): record is VideoRecord {
  if (typeof record !== 'object' || record === null) return false;
  const r = record as Partial<VideoRecord>;
  return (
    typeof r.videoId === 'string' &&
    typeof r.inputHash === 'string' &&
    typeof r.lastSeenAt === 'number' &&
    typeof r.result === 'object' &&
    typeof r.result.rulesVersion === 'string' &&
    typeof r.result.decision === 'string'
  );
}
