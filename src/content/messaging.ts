/**
 * Content-script side of messaging. Adds a timeout to every request and detects the
 * "extension context invalidated" state (the extension was reloaded or updated while this
 * tab stayed open), in which this script can no longer reach the extension at all.
 */
import type { ContentRequest, Envelope, ResponseMap } from '../shared/messages';
import { TimeoutError, errorMessage } from '../shared/utils/async';

export class ExtensionGoneError extends Error {
  constructor() {
    super('The extension was reloaded or updated; reload this page.');
    this.name = 'ExtensionGoneError';
  }
}

export function extensionAlive(): boolean {
  try {
    // chrome.runtime disappears when the extension is reloaded under a running page.
    const api = chrome as { runtime?: { id?: string } } | undefined;
    return typeof api?.runtime?.id === 'string';
  } catch {
    return false;
  }
}

function isContextInvalidated(error: unknown): boolean {
  return /context invalidated|Extension context|message port closed before a response|Receiving end does not exist/i.test(
    errorMessage(error),
  ) && !extensionAlive();
}

export async function request<T extends ContentRequest>(message: T, timeoutMs: number): Promise<ResponseMap[T['type']]> {
  if (!extensionAlive()) throw new ExtensionGoneError();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new TimeoutError(message.type, timeoutMs)), timeoutMs);
  });
  try {
    const response = (await Promise.race([chrome.runtime.sendMessage(message), timeout])) as
      | Envelope<ResponseMap[T['type']]>
      | undefined;
    if (!response) throw new Error('Empty response from the extension');
    if (!response.ok) throw new Error(response.error);
    return response.data;
  } catch (error) {
    if (isContextInvalidated(error)) throw new ExtensionGoneError();
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

/** Fire-and-forget message (page stats). Errors are ignored. */
export function notify(message: ContentRequest): void {
  if (!extensionAlive()) return;
  try {
    chrome.runtime.sendMessage(message).catch(() => undefined);
  } catch {
    // context gone; nothing to do
  }
}
