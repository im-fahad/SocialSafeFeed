/**
 * Parent lock state. The PIN hash and the wrong-guess counter live in chrome.storage.local;
 * "unlocked until" lives in chrome.storage.session, so closing Chrome always locks again.
 *
 * Reads fail closed: if the PIN record cannot be read, the lock reports a PIN and stays locked.
 */
import { t } from '../i18n';
import { STORAGE_KEYS } from '../shared/constants';
import {
  NO_ATTEMPTS,
  afterFailure,
  createPinRecord,
  pinMatches,
  sanitizeAttempts,
  sanitizePinRecord,
  waitMs,
  type AutoLockMinutes,
  type PinRecord,
} from '../shared/pin';
import type { KeyValueArea } from './settings-storage';

export interface LockStatus {
  hasPin: boolean;
  unlocked: boolean;
  /** When the current unlock ends (0 when locked). */
  unlockedUntil: number;
  /** How long until another guess is accepted. */
  waitMs: number;
  autoLockMinutes: AutoLockMinutes;
}

export type VerifyResult = { ok: true } | { ok: false; waitMs: number; reason: 'wrong' | 'wait' };

export class LockedError extends Error {
  constructor() {
    super(t('Settings are locked. Enter the PIN to make changes.'));
    this.name = 'LockedError';
  }
}

export interface LockAreas {
  local: KeyValueArea;
  session: KeyValueArea;
}

export function chromeLockAreas(): LockAreas {
  return { local: chrome.storage.local, session: chrome.storage.session };
}

export class LockStore {
  constructor(
    private readonly areas: LockAreas = chromeLockAreas(),
    private readonly now: () => number = Date.now,
  ) {}

  /** The PIN record; `undefined` means it could not be read. */
  private async pinRecord(): Promise<PinRecord | null | undefined> {
    try {
      const raw = await this.areas.local.get(STORAGE_KEYS.lock);
      return sanitizePinRecord(raw[STORAGE_KEYS.lock]);
    } catch {
      return undefined;
    }
  }

  private async unlockedUntil(): Promise<number> {
    try {
      const raw = await this.areas.session.get(STORAGE_KEYS.unlockedUntil);
      const value = raw[STORAGE_KEYS.unlockedUntil];
      return typeof value === 'number' && Number.isFinite(value) ? value : 0;
    } catch {
      return 0;
    }
  }

  private async attempts(): Promise<ReturnType<typeof sanitizeAttempts>> {
    try {
      const raw = await this.areas.local.get(STORAGE_KEYS.lockAttempts);
      return sanitizeAttempts(raw[STORAGE_KEYS.lockAttempts]);
    } catch {
      return NO_ATTEMPTS;
    }
  }

  async status(): Promise<LockStatus> {
    const [record, until, attempts] = await Promise.all([this.pinRecord(), this.unlockedUntil(), this.attempts()]);
    const now = this.now();
    if (record === null) return { hasPin: false, unlocked: true, unlockedUntil: 0, waitMs: 0, autoLockMinutes: 15 };
    const unlocked = record !== undefined && until > now;
    return {
      hasPin: true,
      unlocked,
      unlockedUntil: unlocked ? until : 0,
      waitMs: waitMs(attempts, now),
      autoLockMinutes: record?.autoLockMinutes ?? 15,
    };
  }

  /** Throws LockedError unless there is no PIN or the lock is open. */
  async assertCanEdit(): Promise<void> {
    const status = await this.status();
    if (!status.unlocked) throw new LockedError();
  }

  /** Checks a PIN, counting wrong guesses. True when there is no PIN at all. */
  async verify(pin: string): Promise<VerifyResult> {
    const record = await this.pinRecord();
    if (record === null) return { ok: true };
    const now = this.now();
    const attempts = await this.attempts();
    const wait = waitMs(attempts, now);
    if (wait > 0) return { ok: false, waitMs: wait, reason: 'wait' };
    if (record !== undefined && (await pinMatches(record, pin))) {
      if (attempts.failures > 0) await this.areas.local.set({ [STORAGE_KEYS.lockAttempts]: NO_ATTEMPTS });
      return { ok: true };
    }
    const next = afterFailure(attempts, now);
    await this.areas.local.set({ [STORAGE_KEYS.lockAttempts]: next });
    return { ok: false, waitMs: waitMs(next, now), reason: 'wrong' };
  }

  /** Opens the lock for the configured number of minutes if the PIN is right. */
  async unlock(pin: string): Promise<VerifyResult> {
    const result = await this.verify(pin);
    if (result.ok) await this.openFor((await this.status()).autoLockMinutes);
    return result;
  }

  private async openFor(minutes: number): Promise<void> {
    await this.areas.session.set({ [STORAGE_KEYS.unlockedUntil]: this.now() + minutes * 60_000 });
  }

  async lockNow(): Promise<void> {
    await this.areas.session.set({ [STORAGE_KEYS.unlockedUntil]: 0 });
  }

  /** Sets or changes the PIN. Changing it needs the lock to be open. */
  async setPin(pin: string, autoLockMinutes?: AutoLockMinutes): Promise<void> {
    const status = await this.status();
    if (!status.unlocked) throw new LockedError();
    const record = await createPinRecord(pin, autoLockMinutes ?? status.autoLockMinutes, this.now());
    // Whoever just chose the PIN stays in for this session. Opened first, so pages watching the
    // lock never see "PIN set, lock closed" in between.
    await this.openFor(record.autoLockMinutes);
    await this.areas.local.set({ [STORAGE_KEYS.lock]: record, [STORAGE_KEYS.lockAttempts]: NO_ATTEMPTS });
  }

  async setAutoLock(minutes: AutoLockMinutes): Promise<void> {
    await this.assertCanEdit();
    const record = await this.pinRecord();
    if (!record) return;
    await this.areas.local.set({ [STORAGE_KEYS.lock]: { ...record, autoLockMinutes: minutes } });
    await this.openFor(minutes);
  }

  async removePin(): Promise<void> {
    await this.assertCanEdit();
    await this.areas.local.set({ [STORAGE_KEYS.lock]: null, [STORAGE_KEYS.lockAttempts]: NO_ATTEMPTS });
    await this.lockNow();
  }
}

/** Calls `listener` whenever the PIN, the wrong-guess counter or the unlock time changes. */
export function onLockChanged(listener: () => void): () => void {
  const keys = new Set<string>([STORAGE_KEYS.lock, STORAGE_KEYS.lockAttempts, STORAGE_KEYS.unlockedUntil]);
  const handler = (changes: Record<string, chrome.storage.StorageChange>): void => {
    if (Object.keys(changes).some((key) => keys.has(key))) listener();
  };
  chrome.storage.onChanged.addListener(handler);
  return () => chrome.storage.onChanged.removeListener(handler);
}
