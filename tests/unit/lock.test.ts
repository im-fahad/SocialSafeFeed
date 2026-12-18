/** Parent PIN: format rules, hashing, wrong-guess waits, and the lock store's fail-closed reads. */
import { describe, expect, it } from 'vitest';
import { STORAGE_KEYS } from '../../src/shared/constants';
import {
  ATTEMPTS,
  NO_ATTEMPTS,
  afterFailure,
  createPinRecord,
  pinFormatError,
  pinMatches,
  sanitizeAttempts,
  sanitizePinRecord,
  waitMs,
} from '../../src/shared/pin';
import { LockStore, LockedError } from '../../src/storage/lock-storage';
import { memoryArea } from '../helpers';

describe('pinFormatError', () => {
  it('accepts 4 to 8 digits that are not trivial', () => {
    for (const pin of ['4826', '90517', '73019264']) expect(pinFormatError(pin)).toBeNull();
  });

  it('rejects wrong lengths, non-digits and easy PINs', () => {
    for (const pin of ['', '482', '123456789', 'abcd', '48 26', '４８２６', '1111', '000000', '1234', '6789', '9876', '43210']) {
      expect(pinFormatError(pin), pin).not.toBeNull();
    }
  });
});

describe('PIN records', () => {
  it('stores a salted hash, never the PIN, and checks it', async () => {
    const a = await createPinRecord('4826', 15, 1);
    const b = await createPinRecord('4826', 15, 1);
    expect(JSON.stringify(a)).not.toContain('4826');
    expect(a.salt).not.toBe(b.salt);
    expect(a.hash).not.toBe(b.hash);
    expect(await pinMatches(a, '4826')).toBe(true);
    expect(await pinMatches(a, '4827')).toBe(false);
    expect(await pinMatches(a, '')).toBe(false);
    expect(await pinMatches(a, '4826; drop')).toBe(false);
  });

  it('refuses to create a record for a bad PIN', async () => {
    await expect(createPinRecord('1234', 15, 1)).rejects.toThrow();
  });

  it('treats malformed stored records as "no record"', async () => {
    const good = await createPinRecord('4826', 60, 5);
    expect(sanitizePinRecord(good)).toEqual(good);
    expect(sanitizePinRecord(null)).toBeNull();
    expect(sanitizePinRecord({ ...good, v: 2 })).toBeNull();
    expect(sanitizePinRecord({ ...good, salt: '<script>' })).toBeNull();
    expect(sanitizePinRecord({ ...good, iterations: 1 })).toBeNull();
    expect(sanitizePinRecord({ ...good, autoLockMinutes: 9999 })?.autoLockMinutes).toBe(15);
  });
});

describe('wrong-guess waits', () => {
  it('allows a few free guesses, then doubles the wait up to the maximum', () => {
    let state = NO_ATTEMPTS;
    const now = 1_000_000;
    for (let i = 1; i < ATTEMPTS.free; i++) {
      state = afterFailure(state, now);
      expect(waitMs(state, now)).toBe(0);
    }
    state = afterFailure(state, now);
    expect(waitMs(state, now)).toBe(ATTEMPTS.firstWaitMs);
    state = afterFailure(state, now);
    expect(waitMs(state, now)).toBe(ATTEMPTS.firstWaitMs * 2);
    for (let i = 0; i < 20; i++) state = afterFailure(state, now);
    expect(waitMs(state, now)).toBe(ATTEMPTS.maxWaitMs);
    expect(waitMs(state, now + ATTEMPTS.maxWaitMs)).toBe(0);
  });

  it('sanitizes the stored counter', () => {
    expect(sanitizeAttempts('x')).toEqual(NO_ATTEMPTS);
    expect(sanitizeAttempts({ failures: -3, blockedUntil: 'soon' })).toEqual(NO_ATTEMPTS);
    expect(sanitizeAttempts({ failures: 7, blockedUntil: 50 })).toEqual({ failures: 7, blockedUntil: 50 });
  });
});

function lockHarness() {
  const clock = { now: 10_000_000 };
  const local = memoryArea();
  const session = memoryArea();
  const store = new LockStore({ local, session }, () => clock.now);
  return { clock, local, session, store };
}

describe('LockStore', () => {
  it('is open when no PIN is set', async () => {
    const { store } = lockHarness();
    expect(await store.status()).toMatchObject({ hasPin: false, unlocked: true });
    await expect(store.assertCanEdit()).resolves.toBeUndefined();
    expect(await store.verify('')).toEqual({ ok: true });
  });

  it('stays open for the auto-lock time after the PIN is set, then locks', async () => {
    const { store, clock } = lockHarness();
    await store.setPin('4826', 5);
    expect(await store.status()).toMatchObject({ hasPin: true, unlocked: true, autoLockMinutes: 5 });

    clock.now += 5 * 60_000 + 1;
    expect(await store.status()).toMatchObject({ hasPin: true, unlocked: false, unlockedUntil: 0 });
    await expect(store.assertCanEdit()).rejects.toBeInstanceOf(LockedError);
    await expect(store.setPin('9051', 5)).rejects.toBeInstanceOf(LockedError);
    await expect(store.removePin()).rejects.toBeInstanceOf(LockedError);
    await expect(store.setAutoLock(60)).rejects.toBeInstanceOf(LockedError);
  });

  it('unlocks only with the right PIN, and Lock now closes it', async () => {
    const { store, clock } = lockHarness();
    await store.setPin('4826', 15);
    await store.lockNow();
    expect((await store.status()).unlocked).toBe(false);

    expect(await store.unlock('4827')).toMatchObject({ ok: false, reason: 'wrong' });
    expect((await store.status()).unlocked).toBe(false);

    expect(await store.unlock('4826')).toEqual({ ok: true });
    expect(await store.status()).toMatchObject({ unlocked: true, unlockedUntil: clock.now + 15 * 60_000 });
  });

  it('makes the caller wait after too many wrong PINs, even for the right one', async () => {
    const { store, clock, local } = lockHarness();
    await store.setPin('4826', 15);
    await store.lockNow();
    for (let i = 0; i < ATTEMPTS.free; i++) await store.verify('1357');
    const blocked = await store.verify('4826');
    expect(blocked).toMatchObject({ ok: false, reason: 'wait' });
    expect((await store.status()).waitMs).toBeGreaterThan(0);

    clock.now += ATTEMPTS.firstWaitMs;
    expect(await store.verify('4826')).toEqual({ ok: true });
    expect(local.data[STORAGE_KEYS.lockAttempts]).toEqual(NO_ATTEMPTS);
  });

  it('fails closed when the PIN record cannot be read', async () => {
    const { store, local } = lockHarness();
    await store.setPin('4826', 15);
    local.fail = new Error('disk');
    expect(await store.status()).toMatchObject({ hasPin: true, unlocked: false });
    await expect(store.assertCanEdit()).rejects.toBeInstanceOf(LockedError);
  });

  it('treats a missing session as locked (Chrome was closed)', async () => {
    const { store, session } = lockHarness();
    await store.setPin('4826', 60);
    session.data = {}; // what Chrome's session storage holds after a restart
    expect((await store.status()).unlocked).toBe(false);
  });

  it('removes the PIN when unlocked', async () => {
    const { store, local } = lockHarness();
    await store.setPin('4826', 15);
    await store.removePin();
    expect(local.data[STORAGE_KEYS.lock]).toBeNull();
    expect(await store.status()).toMatchObject({ hasPin: false, unlocked: true });
  });

  it('changes the auto-lock time and keeps the lock open', async () => {
    const { store, clock } = lockHarness();
    await store.setPin('4826', 5);
    await store.setAutoLock(60);
    expect(await store.status()).toMatchObject({ autoLockMinutes: 60, unlockedUntil: clock.now + 60 * 60_000 });
  });
});
