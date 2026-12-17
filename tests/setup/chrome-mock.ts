/**
 * Minimal in-memory stand-in for the chrome.* APIs the extension uses. Recreated before each
 * test so state never leaks between tests.
 */
import { beforeEach } from 'vitest';

type ChangeListener = (changes: Record<string, { oldValue?: unknown; newValue?: unknown }>, area: string) => void;

export interface ChromeMock {
  data: Map<string, unknown>;
  granted: Set<string>;
  /** When set, storage calls reject with this error (simulates quota or I/O failures). */
  failStorage: Error | null;
  /** Answer the next permissions.request with this value. */
  permissionAnswer: boolean;
  sent: unknown[];
  api: unknown;
}

function createChromeMock(): ChromeMock {
  const listeners = new Set<ChangeListener>();
  const state: ChromeMock = {
    data: new Map(),
    granted: new Set(),
    failStorage: null,
    permissionAnswer: true,
    sent: [],
    api: null,
  };

  const emit = (changes: Record<string, { oldValue?: unknown; newValue?: unknown }>): void => {
    for (const listener of listeners) listener(changes, 'local');
  };
  const check = (): void => {
    if (state.failStorage) throw state.failStorage;
  };

  const local = {
    get(keys?: string | string[] | null): Promise<Record<string, unknown>> {
      return Promise.resolve().then(() => {
        check();
        const wanted = keys === null || keys === undefined ? [...state.data.keys()] : Array.isArray(keys) ? keys : [keys];
        const out: Record<string, unknown> = {};
        for (const key of wanted) if (state.data.has(key)) out[key] = structuredClone(state.data.get(key));
        return out;
      });
    },
    set(items: Record<string, unknown>): Promise<void> {
      return Promise.resolve().then(() => {
        check();
        const changes: Record<string, { oldValue?: unknown; newValue?: unknown }> = {};
        for (const [key, value] of Object.entries(items)) {
          changes[key] = { oldValue: state.data.get(key), newValue: structuredClone(value) };
          state.data.set(key, structuredClone(value));
        }
        emit(changes);
      });
    },
    remove(keys: string | string[]): Promise<void> {
      return Promise.resolve().then(() => {
        check();
        for (const key of Array.isArray(keys) ? keys : [keys]) state.data.delete(key);
      });
    },
    clear(): Promise<void> {
      state.data.clear();
      return Promise.resolve();
    },
  };

  state.api = {
    storage: {
      local,
      onChanged: {
        addListener: (l: ChangeListener) => listeners.add(l),
        removeListener: (l: ChangeListener) => listeners.delete(l),
      },
    },
    permissions: {
      contains: ({ origins = [] }: { origins?: string[] }) => Promise.resolve(origins.every((o) => state.granted.has(o))),
      request: ({ origins = [] }: { origins?: string[] }) => {
        if (state.permissionAnswer) for (const o of origins) state.granted.add(o);
        return Promise.resolve(state.permissionAnswer);
      },
      remove: ({ origins = [] }: { origins?: string[] }) => {
        for (const o of origins) state.granted.delete(o);
        return Promise.resolve(true);
      },
    },
    runtime: {
      id: 'test-extension-id',
      getURL: (p: string) => `chrome-extension://test-extension-id/${p.replace(/^\//, '')}`,
      sendMessage: (message: unknown) => {
        state.sent.push(message);
        return Promise.resolve(undefined);
      },
      onMessage: { addListener: () => undefined, removeListener: () => undefined },
    },
  };
  return state;
}

let current: ChromeMock = createChromeMock();

/** The mock behind globalThis.chrome for the running test. */
export function chromeMock(): ChromeMock {
  return current;
}

beforeEach(() => {
  current = createChromeMock();
  Object.defineProperty(globalThis, 'chrome', { value: current.api, configurable: true, writable: true });
});
