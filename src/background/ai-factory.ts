/**
 * Builds the configured AI provider (or none). Cloud providers are only constructed when the
 * stored settings carry explicit consent; the provider itself also re-checks the optional
 * host permission and the saved key before every request.
 */
import { ChromeBuiltInAiProvider } from '../classifier/providers/chrome-builtin-provider';
import { AnthropicAiProvider } from '../classifier/providers/anthropic-provider';
import { ANTHROPIC_ORIGIN } from '../shared/constants';
import type { Settings } from '../shared/types';
import type { KeyValueArea } from '../storage/settings-storage';
import { getApiKey } from '../storage/secret-storage';
import { GuardedAiProvider } from './ai-guard';

export function hasAnthropicPermission(): Promise<boolean> {
  return chrome.permissions.contains({ origins: [ANTHROPIC_ORIGIN] }).catch(() => false);
}

export class AiProviderFactory {
  private cached: { key: string; provider: GuardedAiProvider } | null = null;

  constructor(private readonly usageArea: KeyValueArea) {}

  get(settings: Settings): GuardedAiProvider | null {
    const { provider, model, dailyLimit, cloudConsent } = settings.ai;
    if (provider === 'none') return null;
    if (provider === 'anthropic' && !cloudConsent) return null;
    const key = `${provider}|${model}|${dailyLimit}`;
    if (this.cached?.key === key) return this.cached.provider;

    const inner =
      provider === 'anthropic'
        ? new AnthropicAiProvider({ getApiKey, hasHostPermission: hasAnthropicPermission, model })
        : new ChromeBuiltInAiProvider();
    const guarded = new GuardedAiProvider(inner, { dailyLimit, usageArea: this.usageArea });
    this.cached = { key, provider: guarded };
    return guarded;
  }

  /** Call after the API key or permissions change. */
  invalidate(): void {
    this.cached?.provider.invalidateAvailability();
  }
}
