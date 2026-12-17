/**
 * Chrome's built-in on-device model (Prompt API / Gemini Nano). Inference runs locally:
 * no metadata leaves the browser. Availability depends on the Chrome version, hardware and
 * whether the API is exposed to extension service workers; it is detected at runtime and
 * reported as "unavailable" otherwise.
 */
import { AI_OUTPUT_SCHEMA, AI_SYSTEM_PROMPT, buildAiUserPrompt, parseAiVerdict } from '../ai-classifier';
import type { AiAvailability, AiInput, AiProvider, AiVerdict } from '../classifier.interface';

interface LanguageModelSession {
  prompt(input: string, options?: { signal?: AbortSignal; responseConstraint?: unknown }): Promise<string>;
  clone?(options?: { signal?: AbortSignal }): Promise<LanguageModelSession>;
  destroy(): void;
}

interface LanguageModelStatic {
  availability(options?: Record<string, unknown>): Promise<string>;
  create(options?: Record<string, unknown>): Promise<LanguageModelSession>;
}

function getLanguageModel(): LanguageModelStatic | null {
  const candidate = (globalThis as { LanguageModel?: unknown }).LanguageModel;
  if (typeof candidate !== 'function' && typeof candidate !== 'object') return null;
  const lm = candidate as Partial<LanguageModelStatic> | null;
  return lm && typeof lm.availability === 'function' && typeof lm.create === 'function'
    ? (lm as LanguageModelStatic)
    : null;
}

const MODEL_OPTIONS = {
  expectedInputs: [{ type: 'text', languages: ['en'] }],
  expectedOutputs: [{ type: 'text', languages: ['en'] }],
};

export class ChromeBuiltInAiProvider implements AiProvider {
  readonly id = 'chrome-builtin' as const;
  readonly onDevice = true;
  private session: Promise<LanguageModelSession> | null = null;

  async availability(): Promise<AiAvailability> {
    const lm = getLanguageModel();
    if (!lm) return 'unavailable';
    try {
      const status = await lm.availability(MODEL_OPTIONS);
      if (status === 'available') return 'available';
      if (status === 'downloadable' || status === 'downloading') return 'downloadable';
      return 'unavailable';
    } catch {
      return 'unavailable';
    }
  }

  async classify(input: AiInput, signal: AbortSignal): Promise<AiVerdict> {
    const lm = getLanguageModel();
    if (!lm) throw new Error('Chrome built-in AI is not available in this browser');
    this.session ??= lm.create({ ...MODEL_OPTIONS, initialPrompts: [{ role: 'system', content: AI_SYSTEM_PROMPT }] });
    let base: LanguageModelSession;
    try {
      base = await this.session;
    } catch (error) {
      this.session = null;
      throw error;
    }
    // Each video gets a fresh conversation (cloned from the primed base session) so one
    // video's metadata can never influence the next verdict.
    const session = base.clone
      ? await base.clone({ signal })
      : await lm.create({ ...MODEL_OPTIONS, initialPrompts: [{ role: 'system', content: AI_SYSTEM_PROMPT }] });
    try {
      const output = await session.prompt(buildAiUserPrompt(input), { signal, responseConstraint: AI_OUTPUT_SCHEMA });
      return parseAiVerdict(output);
    } finally {
      session.destroy();
    }
  }
}
