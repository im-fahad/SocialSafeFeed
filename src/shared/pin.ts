/**
 * The parent PIN. Pure functions over WebCrypto, usable in the service worker, extension pages
 * and tests.
 *
 * The PIN is never stored. A salted PBKDF2-SHA-256 hash is. This keeps the PIN out of settings
 * exports and out of sight on screen, but it is not strong protection against someone with
 * DevTools open on an extension page: a short PIN can be guessed offline from the hash. The
 * dashboard explains how to turn DevTools off with Chrome's own policies.
 */
import { t } from '../i18n';

export const PIN_LENGTH = { min: 4, max: 8 } as const;
export const PIN_ITERATIONS = 150_000;
export const AUTO_LOCK_MINUTES = [5, 15, 60] as const;
export type AutoLockMinutes = (typeof AUTO_LOCK_MINUTES)[number];

/** Wrong guesses allowed before a wait is imposed, and the first and longest wait. */
export const ATTEMPTS = { free: 5, firstWaitMs: 30_000, maxWaitMs: 15 * 60_000 } as const;

export interface PinRecord {
  v: 1;
  salt: string;
  hash: string;
  iterations: number;
  autoLockMinutes: AutoLockMinutes;
  updatedAt: number;
}

export interface AttemptState {
  failures: number;
  /** No guesses are checked before this time. */
  blockedUntil: number;
}

export const NO_ATTEMPTS: AttemptState = { failures: 0, blockedUntil: 0 };

/** Why a PIN cannot be used, or null if it is fine. */
export function pinFormatError(pin: string): string | null {
  if (!/^\d+$/.test(pin)) return t('Use digits only.');
  if (pin.length < PIN_LENGTH.min || pin.length > PIN_LENGTH.max) {
    return t('Use {min} to {max} digits.', { min: PIN_LENGTH.min, max: PIN_LENGTH.max });
  }
  if (/^(\d)\1+$/.test(pin)) return t('Do not use the same digit for every place.');
  if ('0123456789'.includes(pin) || '9876543210'.includes(pin)) return t('Do not use a run of digits such as 1234.');
  return null;
}

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  const raw = atob(text);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

async function derive(pin: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256);
  return toBase64(new Uint8Array(bits));
}

export async function createPinRecord(pin: string, autoLockMinutes: AutoLockMinutes, now: number): Promise<PinRecord> {
  const error = pinFormatError(pin);
  if (error) throw new Error(error);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return { v: 1, salt: toBase64(salt), hash: await derive(pin, salt, PIN_ITERATIONS), iterations: PIN_ITERATIONS, autoLockMinutes, updatedAt: now };
}

/** Compares in time that does not depend on where the strings first differ. */
function sameText(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

export async function pinMatches(record: PinRecord, pin: string): Promise<boolean> {
  if (!/^\d{1,16}$/.test(pin)) return false;
  return sameText(await derive(pin, fromBase64(record.salt), record.iterations), record.hash);
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

/** A stored PIN record, or null for anything else (no PIN set, or corrupted). */
export function sanitizePinRecord(raw: unknown): PinRecord | null {
  if (!isRecord(raw) || raw['v'] !== 1) return null;
  const { salt, hash, iterations } = raw;
  if (typeof salt !== 'string' || typeof hash !== 'string' || !BASE64.test(salt) || !BASE64.test(hash)) return null;
  if (typeof iterations !== 'number' || !Number.isInteger(iterations) || iterations < 10_000 || iterations > 10_000_000) return null;
  const minutes = AUTO_LOCK_MINUTES.find((m) => m === raw['autoLockMinutes']) ?? 15;
  const updatedAt = typeof raw['updatedAt'] === 'number' && Number.isFinite(raw['updatedAt']) ? raw['updatedAt'] : 0;
  return { v: 1, salt, hash, iterations, autoLockMinutes: minutes, updatedAt };
}

export function sanitizeAttempts(raw: unknown): AttemptState {
  if (!isRecord(raw)) return NO_ATTEMPTS;
  const failures = typeof raw['failures'] === 'number' && Number.isInteger(raw['failures']) && raw['failures'] >= 0 ? Math.min(raw['failures'], 1_000) : 0;
  const blockedUntil = typeof raw['blockedUntil'] === 'number' && Number.isFinite(raw['blockedUntil']) ? raw['blockedUntil'] : 0;
  return { failures, blockedUntil };
}

/** After a wrong PIN: the first few are free, then each wait doubles up to the maximum. */
export function afterFailure(state: AttemptState, now: number): AttemptState {
  const failures = state.failures + 1;
  if (failures < ATTEMPTS.free) return { failures, blockedUntil: 0 };
  const wait = Math.min(ATTEMPTS.firstWaitMs * 2 ** (failures - ATTEMPTS.free), ATTEMPTS.maxWaitMs);
  return { failures, blockedUntil: now + wait };
}

export function waitMs(state: AttemptState, now: number): number {
  return Math.max(0, state.blockedUntil - now);
}
