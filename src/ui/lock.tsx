/**
 * Parent PIN UI: a hook that follows the lock state, the PIN field and the unlock form.
 * The lock is enforced again where changes are written (useSettings.update and the service
 * worker), so these screens are the friendly front of the check, not the check itself.
 */
import { useCallback, useEffect, useState, type JSX, type SubmitEvent } from 'react';
import { PIN_LENGTH } from '../shared/pin';
import { errorMessage } from '../shared/utils/async';
import { LockStore, onLockChanged, type LockStatus, type VerifyResult } from '../storage/lock-storage';
import { Notice } from './components';
import { Icon } from './icons';

export interface LockState {
  /** null while loading. */
  status: LockStatus | null;
  /** True when a PIN is set and the lock is closed, or while the state is still loading. */
  locked: boolean;
  store: LockStore;
}

let sharedStore: LockStore | null = null;

/** One store per page. Created lazily so modules can load where chrome.storage is missing. */
export function lockStore(): LockStore {
  sharedStore ??= new LockStore();
  return sharedStore;
}

export function useLock(): LockState {
  const store = lockStore();
  const [status, setStatus] = useState<LockStatus | null>(null);

  const refresh = useCallback(() => {
    store
      .status()
      .then(setStatus)
      .catch(() => setStatus({ hasPin: true, unlocked: false, unlockedUntil: 0, waitMs: 0, autoLockMinutes: 15 }));
  }, [store]);

  useEffect(() => {
    refresh();
    return onLockChanged(refresh);
  }, [refresh]);

  // Close the lock on screen when the unlock time runs out, and end the wait after wrong guesses.
  useEffect(() => {
    if (!status) return;
    const now = Date.now();
    const deadlines = [status.unlocked ? status.unlockedUntil : 0, status.waitMs > 0 ? now + status.waitMs : 0].filter((t) => t > now);
    if (deadlines.length === 0) return;
    const id = setTimeout(refresh, Math.min(...deadlines) - now + 250);
    return () => clearTimeout(id);
  }, [status, refresh]);

  return { status, locked: status === null || (status.hasPin && !status.unlocked), store };
}

/** Message for a failed PIN check. */
export function verifyMessage(result: Exclude<VerifyResult, { ok: true }>): string {
  const seconds = Math.ceil(result.waitMs / 1000);
  if (result.reason === 'wait' || seconds > 0) {
    const wait = seconds >= 90 ? `${String(Math.ceil(seconds / 60))} minutes` : `${String(seconds)} seconds`;
    return result.reason === 'wrong' ? `That PIN is not right. Too many tries: wait ${wait}.` : `Too many wrong PINs. Try again in ${wait}.`;
  }
  return 'That PIN is not right.';
}

export function PinInput({
  id,
  value,
  onChange,
  label,
  autoFocus = false,
  disabled = false,
}: {
  id: string;
  value: string;
  onChange: (next: string) => void;
  label: string;
  autoFocus?: boolean;
  disabled?: boolean;
}): JSX.Element {
  return (
    <label className="field" htmlFor={id}>
      <span className="field-label">{label}</span>
      <input
        id={id}
        className="input pin-input"
        type="password"
        inputMode="numeric"
        autoComplete="off"
        pattern="[0-9]*"
        maxLength={PIN_LENGTH.max}
        value={value}
        // Digits only; anything else is dropped as it is typed.
        onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, PIN_LENGTH.max))}
        autoFocus={autoFocus}
        disabled={disabled}
      />
    </label>
  );
}

export function UnlockForm({ store, status, idPrefix = 'unlock' }: { store: LockStore; status: LockStatus; idPrefix?: string }): JSX.Element {
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const waiting = status.waitMs > 0;

  const submit = async (event: SubmitEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (busy || pin.length === 0) return;
    setBusy(true);
    try {
      const result = await store.unlock(pin);
      if (!result.ok) setMessage(verifyMessage(result));
      else setMessage(null);
    } catch (e) {
      setMessage(`Could not check the PIN: ${errorMessage(e)}`);
    } finally {
      setPin('');
      setBusy(false);
    }
  };

  return (
    <form className="unlock-form" onSubmit={(e) => void submit(e)}>
      <PinInput id={`${idPrefix}-pin`} label="Parent PIN" value={pin} onChange={setPin} autoFocus disabled={busy || waiting} />
      <button type="submit" className="btn primary" disabled={busy || waiting || pin.length < PIN_LENGTH.min}>
        <Icon name="key" size={14} />
        Unlock
      </button>
      {waiting && !message ? (
        <Notice tone="error">{verifyMessage({ ok: false, reason: 'wait', waitMs: status.waitMs })}</Notice>
      ) : null}
      {message ? <Notice tone="error">{message}</Notice> : null}
    </form>
  );
}

/** Full-page lock shown in place of the dashboard. */
export function LockScreen({ store, status }: { store: LockStore; status: LockStatus }): JSX.Element {
  return (
    <div className="lock-screen">
      <div className="card lock-card">
        <span className="lock-mark" aria-hidden="true">
          <Icon name="lock" size={22} />
        </span>
        <h1>Settings are locked</h1>
        <p className="muted">A parent set a PIN for these settings. Enter it to see or change them.</p>
        <UnlockForm store={store} status={status} />
        <p className="small muted">
          Forgot the PIN? Remove the extension from chrome://extensions and add it again. That clears every setting, so the
          approved channels and categories have to be set up again.
        </p>
      </div>
    </div>
  );
}

/** "Unlocked until 14:05" with a Lock now button, for page headers. */
export function LockBadge({ store, status }: { store: LockStore; status: LockStatus }): JSX.Element | null {
  if (!status.hasPin || !status.unlocked) return null;
  const until = new Date(status.unlockedUntil).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return (
    <div className="lock-badge">
      <span className="small muted">Unlocked until {until}</span>
      <button type="button" className="btn small" onClick={() => void store.lockNow()}>
        <Icon name="lock" size={12} />
        Lock now
      </button>
    </div>
  );
}
