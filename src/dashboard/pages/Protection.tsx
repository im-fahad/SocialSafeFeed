/**
 * Lock & protection: the parent PIN, "Show once", and Chrome policy files that stop the filter
 * being bypassed through Incognito, Guest mode, a new profile or chrome://extensions.
 */
import { useState, type JSX, type SubmitEvent } from 'react';
import { chromePolicies, isWebStoreInstall, macProfile, windowsReg, type PolicyOptions } from '../../shared/chrome-policy';
import { AUTO_LOCK_MINUTES, PIN_LENGTH, pinFormatError, type AutoLockMinutes } from '../../shared/pin';
import { errorMessage } from '../../shared/utils/async';
import type { LockStatus, LockStore } from '../../storage/lock-storage';
import { Notice, Segmented, ToggleRow } from '../../ui/components';
import { Icon } from '../../ui/icons';
import { PinInput, useLock } from '../../ui/lock';
import { PageHeader, Section, type PageProps } from './shared';

type Message = { tone: 'info' | 'error'; text: string } | null;

const AUTO_LOCK_OPTIONS = AUTO_LOCK_MINUTES.map((m) => ({ value: String(m) as `${AutoLockMinutes}`, label: `${String(m)} min` }));

function toAutoLock(value: string): AutoLockMinutes {
  return AUTO_LOCK_MINUTES.find((m) => String(m) === value) ?? 15;
}

function PinForm({ store, status, onDone }: { store: LockStore; status: LockStatus; onDone: (message: Message) => void }): JSX.Element {
  const [pin, setPin] = useState('');
  const [confirm, setConfirm] = useState('');
  const [autoLock, setAutoLock] = useState<AutoLockMinutes>(status.autoLockMinutes);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: SubmitEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    const problem = pin === confirm ? pinFormatError(pin) : 'The two PINs are different. Type the same PIN twice.';
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    try {
      await store.setPin(pin, autoLock);
      setPin('');
      setConfirm('');
      setError(null);
      onDone({ tone: 'info', text: status.hasPin ? 'PIN changed.' : 'PIN set. Settings now need the PIN after they lock.' });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="pin-form" onSubmit={(e) => void submit(e)}>
      <div className="pin-fields">
        <PinInput id="new-pin" label={status.hasPin ? 'New PIN' : 'PIN'} value={pin} onChange={setPin} />
        <PinInput id="confirm-pin" label="Type it again" value={confirm} onChange={setConfirm} />
      </div>
      {status.hasPin ? null : (
        <div className="field fit">
          <span className="field-label">Lock again after</span>
          <Segmented label="Lock again after" value={`${autoLock}`} options={AUTO_LOCK_OPTIONS} onChange={(v) => setAutoLock(toAutoLock(v))} />
        </div>
      )}
      <p className="small muted">
        {PIN_LENGTH.min} to {PIN_LENGTH.max} digits. Avoid easy PINs such as 1234 or 0000, and dates a child would know.
      </p>
      {error ? <Notice tone="error">{error}</Notice> : null}
      <div className="button-row">
        <button type="submit" className="btn primary" disabled={busy || pin.length < PIN_LENGTH.min}>
          <Icon name="key" size={14} />
          {status.hasPin ? 'Change PIN' : 'Set PIN'}
        </button>
      </div>
    </form>
  );
}

function download(filename: string, text: string, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function PolicySection({ youtubeRestrict }: { youtubeRestrict: PolicyOptions['youtubeRestrict'] }): JSX.Element {
  const manifest = chrome.runtime.getManifest();
  const fromStore = isWebStoreInstall(manifest.update_url);
  const [blockExtensionsPage, setBlockExtensionsPage] = useState(!fromStore);
  const options: PolicyOptions = { blockExtensionsPage, youtubeRestrict, storeExtensionId: fromStore ? chrome.runtime.id : null };
  const policies = chromePolicies(options);

  return (
    <Section
      title="Stop the filter being bypassed"
      description="The PIN protects these settings. It cannot stop someone opening an Incognito or Guest window, adding a new Chrome profile, or turning the extension off on the extensions page. Chrome’s own policies can, and they apply to every profile on this computer."
    >
      {fromStore ? (
        <Notice>
          This copy was installed from the Chrome Web Store, so the policy file can also make Chrome keep the extension installed and switched
          on.
        </Notice>
      ) : (
        <Notice>
          This copy was loaded with “Load unpacked”, so Chrome cannot force it to stay installed. Blocking the extensions page is the closest
          option: nobody, parent included, can open chrome://extensions until the policy is removed.
        </Notice>
      )}
      <ToggleRow
        label="Block the Chrome extensions page"
        description="chrome://extensions cannot be opened, so the extension cannot be switched off there."
        checked={blockExtensionsPage}
        onChange={setBlockExtensionsPage}
      />
      <p className="strong">The file sets these Chrome policies</p>
      <ul className="plain-list policy-list">
        {policies.map((p) => (
          <li key={p.name}>
            <code>{p.name}</code> {p.effect}
          </li>
        ))}
      </ul>
      <div className="two-col">
        <div>
          <p className="strong">macOS</p>
          <ol className="plain-list numbered">
            <li>Download the profile.</li>
            <li>Open System Settings → Privacy &amp; Security → Profiles, double-click “YouTube Safe Feed – Chrome protection” and install it.</li>
            <li>Quit Chrome and open it again. chrome://policy lists the policies.</li>
          </ol>
          <button
            type="button"
            className="btn"
            onClick={() =>
              download(
                'youtube-safe-feed-chrome.mobileconfig',
                macProfile(options, { profileUuid: crypto.randomUUID(), payloadUuid: crypto.randomUUID() }),
                'application/x-apple-aspen-config',
              )
            }
          >
            <Icon name="download" size={14} />
            Download macOS profile
          </button>
        </div>
        <div>
          <p className="strong">Windows</p>
          <ol className="plain-list numbered">
            <li>Download the registry file.</li>
            <li>Double-click it and accept. This needs an administrator account.</li>
            <li>Quit Chrome and open it again. chrome://policy lists the policies.</li>
          </ol>
          <button type="button" className="btn" onClick={() => download('youtube-safe-feed-chrome.reg', windowsReg(options), 'text/plain')}>
            <Icon name="download" size={14} />
            Download Windows file
          </button>
        </div>
      </div>
      <p className="small muted">
        To undo: remove the profile in System Settings on macOS, or delete the HKEY_LOCAL_MACHINE\SOFTWARE\Policies\Google\Chrome key on
        Windows. Children should use a standard (not administrator) account on the computer, or they can remove these policies too. Other
        browsers are not covered.
      </p>
    </Section>
  );
}

export function Protection({ settings }: Pick<PageProps, 'settings'>): JSX.Element {
  const { status, store } = useLock();
  const [message, setMessage] = useState<Message>(null);

  if (!status) return <p className="muted">Loading…</p>;

  const run = async (action: () => Promise<void>, done: string): Promise<void> => {
    try {
      await action();
      setMessage({ tone: 'info', text: done });
    } catch (e) {
      setMessage({ tone: 'error', text: errorMessage(e) });
    }
  };

  return (
    <>
      <PageHeader
        title="Lock & protection"
        description="Keep children from changing the filter, and let a parent show a single hidden video without changing any rule."
      />
      {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}

      <Section
        title="Parent PIN"
        description={
          status.hasPin
            ? 'Settings, the on/off switch, approved channels and “Show once” all need the PIN. The lock closes on its own and whenever Chrome closes.'
            : 'Without a PIN, anyone using this computer can turn the filter off or approve channels.'
        }
      >
        <PinForm key={status.hasPin ? 'change' : 'set'} store={store} status={status} onDone={setMessage} />
        {status.hasPin ? (
          <>
            <div className="field fit">
              <span className="field-label">Lock again after</span>
              <Segmented
                label="Lock again after"
                value={`${status.autoLockMinutes}`}
                options={AUTO_LOCK_OPTIONS}
                onChange={(v) => void run(() => store.setAutoLock(toAutoLock(v)), 'Saved.')}
              />
            </div>
            <div className="button-row">
              <button type="button" className="btn" onClick={() => void store.lockNow()}>
                <Icon name="lock" size={14} />
                Lock now
              </button>
              <button
                type="button"
                className="btn danger"
                onClick={() => {
                  if (window.confirm('Remove the PIN? Anyone will be able to change the filter.')) {
                    void run(() => store.removePin(), 'PIN removed.');
                  }
                }}
              >
                Remove PIN
              </button>
            </div>
            <p className="small muted">
              Forgot the PIN? Remove the extension from chrome://extensions and add it again. That also clears every setting.
            </p>
          </>
        ) : null}
      </Section>

      <Section
        title="Show once"
        description="When a video is hidden only because its category is not approved, or the filter could not tell what it is, its “not approved” card has a “Show once (parent)” button."
      >
        <ul className="plain-list">
          <li>It opens a page here that asks for the PIN. With the right PIN that one video plays.</li>
          <li>The video stays allowed for 3 hours, or until Chrome closes. No rule changes.</li>
          <li>Videos hidden for a safety reason (blocked words, blocked channels, risky content) cannot be shown this way.</li>
        </ul>
      </Section>

      <PolicySection youtubeRestrict={settings.restrictedMode} />
    </>
  );
}
