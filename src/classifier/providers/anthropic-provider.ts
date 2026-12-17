/**
 * Cloud classification through the Claude API. Off by default; only constructed when the
 * user has (1) chosen this provider, (2) given explicit consent in the Privacy page,
 * (3) granted the optional host permission for api.anthropic.com and (4) saved their own
 * API key, which is stored in the extension's IndexedDB (never in source, never readable by
 * content scripts). Only the fields of AiInput are sent: title, channel name, a description
 * snippet and whether the video is a Short. No URLs, history or account data.
 */
import Anthropic from '@anthropic-ai/sdk';
import { AI_OUTPUT_SCHEMA, AI_SYSTEM_PROMPT, AiOutputError, buildAiUserPrompt, parseAiVerdict } from '../ai-classifier';
import type { AiAvailability, AiInput, AiProvider, AiVerdict } from '../classifier.interface';
import { TIMEOUTS } from '../../shared/constants';

export interface AnthropicProviderDeps {
  getApiKey(): Promise<string | null>;
  hasHostPermission(): Promise<boolean>;
  model: string;
}

export class AnthropicAiProvider implements AiProvider {
  readonly id = 'anthropic' as const;
  readonly onDevice = false;
  private client: { key: string; instance: Anthropic } | null = null;

  constructor(private readonly deps: AnthropicProviderDeps) {}

  async availability(): Promise<AiAvailability> {
    const [key, permitted] = await Promise.all([this.deps.getApiKey(), this.deps.hasHostPermission()]);
    return key && permitted ? 'available' : 'needs-configuration';
  }

  private async getClient(): Promise<Anthropic> {
    const key = await this.deps.getApiKey();
    if (!key) throw new Error('No Claude API key saved');
    if (this.client?.key !== key) {
      this.client = {
        key,
        // The key belongs to the user and is only ever sent to api.anthropic.com.
        instance: new Anthropic({ apiKey: key, dangerouslyAllowBrowser: true, maxRetries: 1, timeout: TIMEOUTS.aiMs }),
      };
    }
    return this.client.instance;
  }

  async classify(input: AiInput, signal: AbortSignal): Promise<AiVerdict> {
    if (!(await this.deps.hasHostPermission())) throw new Error('Permission for api.anthropic.com was not granted');
    const client = await this.getClient();
    let response: Anthropic.Beta.BetaMessage;
    try {
      response = await client.beta.messages.create(
        {
          model: this.deps.model,
          max_tokens: 2048,
          // Re-run on the server-defined fallback model if the primary declines.
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
          system: AI_SYSTEM_PROMPT,
          output_config: { effort: 'low', format: { type: 'json_schema', schema: AI_OUTPUT_SCHEMA } },
          messages: [{ role: 'user', content: buildAiUserPrompt(input) }],
        },
        { signal },
      );
    } catch (error) {
      throw new Error(describeAnthropicError(error), { cause: error });
    }
    if (response.stop_reason === 'refusal') throw new AiOutputError('The model declined to classify this video');
    if (response.stop_reason === 'max_tokens') throw new AiOutputError('The model response was cut off');
    const text = response.content
      .filter((block): block is Anthropic.Beta.BetaTextBlock => block.type === 'text')
      .map((block) => block.text)
      .join('');
    return parseAiVerdict(text);
  }
}

export function describeAnthropicError(error: unknown): string {
  if (error instanceof Anthropic.AuthenticationError) return 'The Claude API key was rejected';
  if (error instanceof Anthropic.PermissionDeniedError) return 'The Claude API key lacks permission for this model';
  if (error instanceof Anthropic.RateLimitError) return 'Claude API rate limit reached; try again later';
  if (error instanceof Anthropic.APIConnectionError) return 'Could not reach the Claude API';
  if (error instanceof Anthropic.APIError) return `Claude API error (${error.status ?? 'unknown status'})`;
  return error instanceof Error ? error.message : 'Unknown Claude API error';
}
