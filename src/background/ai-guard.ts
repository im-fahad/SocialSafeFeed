/**
 * Wraps an AI provider with the safety rails the engine should not have to know about:
 * a concurrency limit, a cached availability check, and (for cloud providers) a daily
 * request cap that protects the user's API budget. When a rail trips, classify() throws;
 * the engine then keeps the item hidden.
 */
import type { AiAvailability, AiInput, AiProvider, AiVerdict } from '../classifier/classifier.interface';
import { LIMITS, STORAGE_KEYS } from '../shared/constants';
import { Semaphore, localDay } from '../shared/utils/async';
import type { KeyValueArea } from '../storage/settings-storage';

const AVAILABILITY_TTL_MS = 60_000;

export interface AiUsage {
  day: string;
  count: number;
}

export async function readAiUsage(area: KeyValueArea, now: number): Promise<AiUsage> {
  const today = localDay(now);
  try {
    const raw = (await area.get(STORAGE_KEYS.aiUsage))[STORAGE_KEYS.aiUsage] as Partial<AiUsage> | undefined;
    if (raw?.day === today && typeof raw.count === 'number' && raw.count >= 0) return { day: today, count: Math.floor(raw.count) };
  } catch {
    // fall through
  }
  return { day: today, count: 0 };
}

export interface GuardOptions {
  dailyLimit: number;
  usageArea: KeyValueArea;
  now?: () => number;
}

export class GuardedAiProvider implements AiProvider {
  readonly id: AiProvider['id'];
  readonly onDevice: boolean;
  private readonly gate = new Semaphore(LIMITS.aiConcurrency);
  private availabilityCache: { value: AiAvailability; at: number } | null = null;
  private usage: Promise<AiUsage> | null = null;
  private readonly now: () => number;

  constructor(
    readonly inner: AiProvider,
    private readonly options: GuardOptions,
  ) {
    this.id = inner.id;
    this.onDevice = inner.onDevice;
    this.now = options.now ?? Date.now;
  }

  async availability(): Promise<AiAvailability> {
    const cached = this.availabilityCache;
    if (cached && this.now() - cached.at < AVAILABILITY_TTL_MS) return cached.value;
    const value = await this.inner.availability().catch((): AiAvailability => 'unavailable');
    this.availabilityCache = { value, at: this.now() };
    return value;
  }

  invalidateAvailability(): void {
    this.availabilityCache = null;
  }

  async usedToday(): Promise<number> {
    return (await this.currentUsage()).count;
  }

  private async currentUsage(): Promise<AiUsage> {
    this.usage ??= readAiUsage(this.options.usageArea, this.now());
    const usage = await this.usage;
    if (usage.day !== localDay(this.now())) {
      this.usage = Promise.resolve({ day: localDay(this.now()), count: 0 });
      return this.usage;
    }
    return usage;
  }

  /** Reserves one cloud request for today, or throws if the daily cap is reached. */
  private async reserve(): Promise<void> {
    if (this.onDevice) return;
    const usage = await this.currentUsage();
    if (usage.count >= this.options.dailyLimit) {
      throw new Error(`Daily AI limit of ${this.options.dailyLimit} requests reached`);
    }
    usage.count += 1;
    await this.options.usageArea.set({ [STORAGE_KEYS.aiUsage]: { ...usage } }).catch(() => undefined);
  }

  async classify(input: AiInput, signal: AbortSignal): Promise<AiVerdict> {
    const availability = await this.availability();
    if (availability !== 'available') throw new Error(`AI provider is ${availability}`);
    return this.gate.run(async () => {
      signal.throwIfAborted();
      await this.reserve();
      return this.inner.classify(input, signal);
    });
  }
}
