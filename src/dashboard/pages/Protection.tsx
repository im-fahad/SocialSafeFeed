/**
 * Lock & protection: the parent PIN, "Show once", and Chrome policy files that stop the filter
 * being bypassed through Incognito, Guest mode, a new profile or chrome://extensions.
 */
import { useState, type JSX, type SubmitEvent } from 'react';
import { t } from '../../i18n';
import { chromePolicies, isWebStoreInstall, macProfile, windowsReg, type PolicyOptions } from '../../shared/chrome-policy';
import { AUTO_LOCK_MINUTES, PIN_LENGTH, pinFormatError, type AutoLockMinutes } from '../../shared/pin';
import { errorMessage } from '../../shared/utils/async';
import type { LockStatus, LockStore } from '../../storage/lock-storage';
import { Notice, Segmented, ToggleRow } from '../../ui/components';
import { Icon } from '../../ui/icons';
import { PinInput, useLock } from '../../ui/lock';
import { PageHeader, Section, type PageProps } from './shared';

type Message = { tone: 'info' | 'error'; text: string } | null;

const autoLockOptions = (): { value: `${AutoLockMinutes}`; label: string }[] =>
  AUTO_LOCK_MINUTES.map((m) => ({ value: String(m) as `${AutoLockMinutes}`, label: t('{n} min', { n: m }) }));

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
    const problem = pin === confirm ? pinFormatError(pin) : t('The two PINs are different. Type the same PIN twice.');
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
      onDone({ tone: 'info', text: status.hasPin ? t('PIN changed.') : t('PIN set. Settings now need the PIN after they lock.') });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="pin-form" onSubmit={(e) => void submit(e)}>
      <div className="pin-fields">
        <PinInput id="new-pin" label={status.hasPin ? t('New PIN') : t('PIN')} value={pin} onChange={setPin} />
        <PinInput id="confirm-pin" label={t('Type it again')} value={confirm} onChange={setConfirm} />
      </div>
      {status.hasPin ? null : (
        <div className="field fit">
          <span className="field-label">{t('Lock again after')}</span>
          <Segmented
            label={t('Lock again after')}
            value={`${autoLock}`}
            options={autoLockOptions()}
            onChange={(v) => setAutoLock(toAutoLock(v))}
          />
        </div>
      )}
      <p className="small muted">
        {t('{min} to {max} digits. Avoid easy PINs such as 1234 or 0000, and dates a child would know.', {
          min: PIN_LENGTH.min,
          max: PIN_LENGTH.max,
        })}
      </p>
      {error ? <Notice tone="error">{error}</Notice> : null}
      <div className="button-row">
        <button type="submit" className="btn primary" disabled={busy || pin.length < PIN_LENGTH.min}>
          <Icon name="key" size={14} />
          {status.hasPin ? t('Change PIN') : t('Set PIN')}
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
      title={t('Stop the filter being bypassed')}
      description={t(
        'The PIN protects these settings. It cannot stop someone opening an Incognito or Guest window, adding a new Chrome profile, or turning the extension off on the extensions page. Chrome’s own policies can, and they apply to every profile on this computer.',
      )}
    >
      {fromStore ? (
        <Notice>
          {t(
            'This copy was installed from the Chrome Web Store, so the policy file can also make Chrome keep the extension installed and switched on.',
          )}
        </Notice>
      ) : (
        <Notice>
          {t(
            'This copy was loaded with “Load unpacked”, so Chrome cannot force it to stay installed. Blocking the extensions page is the closest option: nobody, parent included, can open chrome://extensions until the policy is removed.',
          )}
        </Notice>
      )}
      <ToggleRow
        label={t('Block the Chrome extensions page')}
        description={t('chrome://extensions cannot be opened, so the extension cannot be switched off there.')}
        checked={blockExtensionsPage}
        onChange={setBlockExtensionsPage}
      />
      <p className="strong">{t('The file sets these Chrome policies')}</p>
      <ul className="plain-list policy-list">
        {policies.map((p) => (
          <li key={p.name}>
            <code>{p.name}</code> {t(p.effect)}
          </li>
        ))}
      </ul>
      <div className="two-col">
        <div>
          <p className="strong">macOS</p>
          <ol className="plain-list numbered">
            <li>{t('Download the profile.')}</li>
            <li>
              {t(
                'Open System Settings → Privacy & Security → Profiles, double-click “YouTube Safe Feed – Chrome protection” and install it.',
              )}
            </li>
            <li>{t('Quit Chrome and open it again. chrome://policy lists the policies.')}</li>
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
            {t('Download macOS profile')}
          </button>
        </div>
        <div>
          <p className="strong">Windows</p>
          <ol className="plain-list numbered">
            <li>{t('Download the registry file.')}</li>
            <li>{t('Double-click it and accept. This needs an administrator account.')}</li>
            <li>{t('Quit Chrome and open it again. chrome://policy lists the policies.')}</li>
          </ol>
          <button type="button" className="btn" onClick={() => download('youtube-safe-feed-chrome.reg', windowsReg(options), 'text/plain')}>
            <Icon name="download" size={14} />
            {t('Download Windows file')}
          </button>
        </div>
      </div>
      <p className="small muted">
        {t(
          'To undo: remove the profile in System Settings on macOS, or delete the {key} key on Windows. Children should use a standard (not administrator) account on the computer, or they can remove these policies too. Other browsers are not covered.',
          { key: 'HKEY_LOCAL_MACHINE\\SOFTWARE\\Policies\\Google\\Chrome' },
        )}
      </p>
    </Section>
  );
}

export function Protection({ settings }: Pick<PageProps, 'settings'>): JSX.Element {
  const { status, store } = useLock();
  const [message, setMessage] = useState<Message>(null);

  if (!status) return <p className="muted">{t('Loading…')}</p>;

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
        title={t('Lock & protection')}
        description={t('Keep children from changing the filter, and let a parent show a single hidden video without changing any rule.')}
      />
      {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}

      <Section
        title={t('Parent PIN')}
        description={
          status.hasPin
            ? t(
                'Settings, the on/off switch, approved channels and “Show once” all need the PIN. The lock closes on its own and whenever Chrome closes.',
              )
            : t('Without a PIN, anyone using this computer can turn the filter off or approve channels.')
        }
      >
        <PinForm key={status.hasPin ? 'change' : 'set'} store={store} status={status} onDone={setMessage} />
        {status.hasPin ? (
          <>
            <div className="field fit">
              <span className="field-label">{t('Lock again after')}</span>
              <Segmented
                label={t('Lock again after')}
                value={`${status.autoLockMinutes}`}
                options={autoLockOptions()}
                onChange={(v) => void run(() => store.setAutoLock(toAutoLock(v)), t('Saved.'))}
              />
            </div>
            <div className="button-row">
              <button type="button" className="btn" onClick={() => void store.lockNow()}>
                <Icon name="lock" size={14} />
                {t('Lock now')}
              </button>
              <button
                type="button"
                className="btn danger"
                onClick={() => {
                  if (window.confirm(t('Remove the PIN? Anyone will be able to change the filter.'))) {
                    void run(() => store.removePin(), t('PIN removed.'));
                  }
                }}
              >
                {t('Remove PIN')}
              </button>
            </div>
            <p className="small muted">
              {t('Forgot the PIN? Remove the extension from chrome://extensions and add it again. That also clears every setting.')}
            </p>
          </>
        ) : null}
      </Section>

      <Section
        title={t('Show once')}
        description={t(
          'When a video is hidden only because its category is not approved, or the filter could not tell what it is, its “not approved” card has a “Show once (parent)” button.',
        )}
      >
        <ul className="plain-list">
          <li>{t('It opens a page here that asks for the PIN. With the right PIN that one video plays.')}</li>
          <li>{t('The video stays allowed for {n} hours, or until Chrome closes. No rule changes.', { n: 3 })}</li>
          <li>{t('Videos hidden for a safety reason (blocked words, blocked channels, risky content) cannot be shown this way.')}</li>
        </ul>
      </Section>

      <PolicySection youtubeRestrict={settings.restrictedMode} />
    </>
  );
}
