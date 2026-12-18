/**
 * Privacy, data and AI settings. Cloud AI is off by default and can only be turned on through
 * the consent panel, which states exactly what is sent and requests the optional host
 * permission inside the user's click.
 */
import { useEffect, useRef, useState, type ChangeEvent, type SubmitEvent, type JSX } from 'react';
import { msg, t } from '../../i18n';
import { AI_DAILY_LIMIT, ANTHROPIC_COST_PER_1000, ANTHROPIC_MODELS, ANTHROPIC_ORIGIN } from '../../shared/constants';
import { sendRequest, type AiStatus } from '../../shared/messages';
import { defaultSettings, settingsForExport, settingsFromImport } from '../../shared/settings';
import type { AiMode, AiProviderId, RetentionDays, Settings } from '../../shared/types';
import { errorMessage } from '../../shared/utils/async';
import { looksLikeAnthropicKey } from '../../storage/secret-storage';
import { Notice, Segmented } from '../../ui/components';
import { PageHeader, Section, type PageProps } from './shared';

type Message = { tone: 'info' | 'error'; text: string } | null;

const RETENTION_OPTIONS: readonly { value: RetentionDays; label: string }[] = [
  { value: 0, label: msg('Off (memory only)') },
  { value: 1, label: msg('1 day') },
  { value: 7, label: msg('7 days') },
  { value: 30, label: msg('30 days') },
];

const PROVIDER_OPTIONS = [
  { value: 'none', label: msg('Off') },
  { value: 'chrome-builtin', label: msg('On-device (Chrome)') },
  { value: 'anthropic', label: msg('Claude (cloud)') },
] as const satisfies readonly { value: AiProviderId; label: string }[];

const MODE_OPTIONS = [
  { value: 'unknown-only', label: msg('Undecided videos only') },
  { value: 'verify-all', label: msg('Also double-check shown videos') },
] as const satisfies readonly { value: AiMode; label: string }[];

function translated<T extends string>(options: readonly { value: T; label: string }[]): { value: T; label: string }[] {
  return options.map((o) => ({ value: o.value, label: t(o.label) }));
}

const MAX_IMPORT_BYTES = 1_000_000;

function isRetention(value: number): value is RetentionDays {
  return value === 0 || value === 1 || value === 7 || value === 30;
}

function revokeAnthropicAccess(): Promise<unknown> {
  return Promise.allSettled([sendRequest({ type: 'clear-api-key' }), chrome.permissions.remove({ origins: [ANTHROPIC_ORIGIN] })]);
}

function describeStatus(status: AiStatus | null, settings: Settings): string {
  if (!status) return t('Checking…');
  if (settings.ai.provider === 'none') return t('Off. Videos the filter cannot decide stay hidden.');
  switch (status.availability) {
    case 'available':
      return status.onDevice
        ? t('Ready. Runs on this device; nothing is sent anywhere.')
        : t('Ready. {used} of {limit} reviews used today.', { used: status.usedToday, limit: status.dailyLimit });
    case 'downloadable':
      return t(
        'Chrome has not downloaded its on-device model yet. Chrome downloads it in the background; until then undecided videos stay hidden.',
      );
    case 'unavailable':
      return t('Not available in this version of Chrome or on this device. Undecided videos stay hidden.');
    case 'needs-configuration':
      if (!status.hasHostPermission) return t('Access to api.anthropic.com is missing. Withdraw and give consent again.');
      return status.hasApiKey ? t('Not ready.') : t('Add your Claude API key to start.');
    case 'off':
      return t('Off.');
  }
}

function ConsentPanel({ onAgree, onCancel, busy }: { onAgree: () => void; onCancel: () => void; busy: boolean }): JSX.Element {
  return (
    <div className="consent" role="region" aria-labelledby="consent-title">
      <h3 id="consent-title">{t('Before you turn on Claude')}</h3>
      <p>
        {t(
          'Videos are sent to Anthropic’s Claude API using your own API key, and Anthropic bills your account for each review. This stays off until you agree here.',
        )}
      </p>
      <div className="two-col">
        <div>
          <p className="strong">{t('Sent for each reviewed video')}</p>
          <ul className="plain-list">
            <li>{t('Title')}</li>
            <li>{t('Channel name')}</li>
            <li>{t('The first {n} characters of the description', { n: 600 })}</li>
            <li>{t('Whether it is a Short')}</li>
          </ul>
        </div>
        <div>
          <p className="strong">{t('Never sent')}</p>
          <ul className="plain-list">
            <li>{t('The video’s address or ID, or the page you are on')}</li>
            <li>{t('Thumbnails or any other images')}</li>
            <li>{t('Your Google or YouTube account, cookies or passwords')}</li>
            <li>{t('Your watch or search history')}</li>
          </ul>
        </div>
      </div>
      <p className="small muted">
        {t(
          'Requests go only to api.anthropic.com, and Chrome will ask you to allow that. Server-side fallback is turned on: if a Claude model declines a request, Anthropic may answer it with another Claude model instead. Claude can hide a video, but it can never show one that your blocked words, blocked channels or the safety checks have hidden. You can withdraw consent at any time.',
        )}
      </p>
      <div className="button-row">
        <button type="button" className="btn primary" disabled={busy} onClick={onAgree}>
          {t('I agree, turn on Claude')}
        </button>
        <button type="button" className="btn" onClick={onCancel}>
          {t('Cancel')}
        </button>
      </div>
    </div>
  );
}

function ApiKeyField({ hasKey, onChanged }: { hasKey: boolean; onChanged: (message: Message) => void }): JSX.Element {
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);

  const save = async (event: SubmitEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    const key = draft.trim();
    if (!looksLikeAnthropicKey(key)) {
      onChanged({ tone: 'error', text: t('That does not look like a Claude API key. Keys start with “sk-ant-”.') });
      return;
    }
    setBusy(true);
    try {
      await sendRequest({ type: 'set-api-key', key });
      setDraft('');
      onChanged({ tone: 'info', text: t('API key saved on this device.') });
    } catch (e) {
      onChanged({ tone: 'error', text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  const remove = async (): Promise<void> => {
    try {
      await sendRequest({ type: 'clear-api-key' });
      onChanged({ tone: 'info', text: t('API key removed.') });
    } catch (e) {
      onChanged({ tone: 'error', text: errorMessage(e) });
    }
  };

  if (hasKey) {
    return (
      <div className="field">
        <span className="field-label">{t('API key')}</span>
        <div className="inline-row">
          <span>{t('A key is saved on this device. It is never shown again or sent anywhere except api.anthropic.com.')}</span>
          <button type="button" className="btn small" onClick={() => void remove()}>
            {t('Remove key')}
          </button>
        </div>
      </div>
    );
  }

  return (
    <form className="field" onSubmit={(e) => void save(e)}>
      <label className="field-label" htmlFor="api-key">
        {t('API key')}
      </label>
      <div className="inline-row">
        <input
          id="api-key"
          className="input grow"
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={draft}
          placeholder="sk-ant-…"
          onChange={(e) => setDraft(e.target.value)}
        />
        <button type="submit" className="btn" disabled={busy || !draft.trim()}>
          {t('Save key')}
        </button>
      </div>
      <p className="small muted">
        {t('Create a key in the Claude Console under Settings → API keys:')}{' '}
        <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noreferrer">
          console.anthropic.com
        </a>
        . {t('Use a key you can revoke, and set a spending limit there too.')}
      </p>
    </form>
  );
}

/** Keyed by the stored value, so it resets whenever the setting changes elsewhere. */
function DailyLimitField({ value, onCommit }: { value: number; onCommit: (next: number) => void }): JSX.Element {
  const [draft, setDraft] = useState(String(value));
  const commit = (): void => {
    const parsed = Number.parseInt(draft, 10);
    const next = Number.isFinite(parsed) ? Math.min(Math.max(parsed, AI_DAILY_LIMIT.min), AI_DAILY_LIMIT.max) : value;
    setDraft(String(next));
    if (next !== value) onCommit(next);
  };
  return (
    <div className="field">
      <label className="field-label" htmlFor="ai-limit">
        {t('Daily limit')}
      </label>
      <div className="inline-row">
        <input
          id="ai-limit"
          className="input narrow"
          type="number"
          inputMode="numeric"
          min={AI_DAILY_LIMIT.min}
          max={AI_DAILY_LIMIT.max}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
        />
        <span className="small muted">{t('reviews per day. After that, undecided videos stay hidden until tomorrow.')}</span>
      </div>
    </div>
  );
}

function AiSection({ settings, update }: Pick<PageProps, 'settings' | 'update'>): JSX.Element {
  const [status, setStatus] = useState<AiStatus | null>(null);
  const [consentOpen, setConsentOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message>(null);
  const { provider, cloudConsent, model, dailyLimit, mode } = settings.ai;

  const [statusRequest, setStatusRequest] = useState(0);
  const refreshStatus = (): void => setStatusRequest((n) => n + 1);

  useEffect(() => {
    let alive = true;
    sendRequest({ type: 'ai-status' }).then(
      (next) => {
        if (alive) setStatus(next);
      },
      (e: unknown) => {
        if (alive) setMessage({ tone: 'error', text: errorMessage(e) });
      },
    );
    return () => {
      alive = false;
    };
  }, [statusRequest, provider, model, dailyLimit, cloudConsent]);

  const chooseProvider = (next: AiProviderId): void => {
    setMessage(null);
    if (next === 'anthropic' && !(cloudConsent && status?.hasHostPermission)) {
      setConsentOpen(true);
      return;
    }
    setConsentOpen(false);
    void update((s) => ({ ...s, ai: { ...s.ai, provider: next } }));
  };

  const agree = async (): Promise<void> => {
    setBusy(true);
    try {
      // Must run inside the click: Chrome only shows the permission prompt for a user gesture.
      const granted = await chrome.permissions.request({ origins: [ANTHROPIC_ORIGIN] });
      if (!granted) {
        setMessage({ tone: 'error', text: t('Chrome did not allow access to api.anthropic.com, so Claude stays off.') });
        return;
      }
      const ok = await update((s) => ({ ...s, ai: { ...s.ai, provider: 'anthropic', cloudConsent: true, consentedAt: Date.now() } }));
      if (ok) setConsentOpen(false);
    } catch (e) {
      setMessage({ tone: 'error', text: errorMessage(e) });
    } finally {
      setBusy(false);
      refreshStatus();
    }
  };

  const withdraw = async (): Promise<void> => {
    if (!window.confirm(t('Turn off Claude, delete your saved API key and remove access to api.anthropic.com?'))) return;
    await update((s) => ({ ...s, ai: { ...s.ai, provider: 'none', cloudConsent: false, consentedAt: null } }));
    await revokeAnthropicAccess();
    setMessage({ tone: 'info', text: t('Consent withdrawn. Nothing will be sent to Anthropic.') });
    refreshStatus();
  };

  const test = async (): Promise<void> => {
    setBusy(true);
    setMessage({ tone: 'info', text: t('Testing with a sample video…') });
    try {
      const result = await sendRequest({ type: 'ai-test' });
      setMessage({ tone: result.ok ? 'info' : 'error', text: result.message });
    } catch (e) {
      setMessage({ tone: 'error', text: errorMessage(e) });
    } finally {
      setBusy(false);
      refreshStatus();
    }
  };

  const cloudActive = provider === 'anthropic' && cloudConsent;

  return (
    <Section
      title={t('AI review (optional)')}
      description={t(
        'An AI model can take a second look at videos the built-in rules cannot decide. It can hide videos, but never shows a video your rules or the safety checks have hidden.',
      )}
    >
      <div className="stack">
        <Segmented label={t('AI provider')} value={provider} options={translated(PROVIDER_OPTIONS)} onChange={chooseProvider} />
        {consentOpen ? <ConsentPanel busy={busy} onAgree={() => void agree()} onCancel={() => setConsentOpen(false)} /> : null}
        {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}

        {provider === 'none' ? null : (
          <>
            <p className="status-line" aria-live="polite">
              <span className="strong">{t('Status:')} </span>
              {describeStatus(status, settings)}
            </p>

            <div className="field">
              <span className="field-label">{t('What to review')}</span>
              <Segmented
                label={t('What to review')}
                value={mode}
                options={translated(MODE_OPTIONS)}
                onChange={(next) => void update((s) => ({ ...s, ai: { ...s.ai, mode: next } }))}
              />
            </div>

            {cloudActive ? (
              <>
                <ApiKeyField
                  hasKey={status?.hasApiKey ?? false}
                  onChanged={(m) => {
                    setMessage(m);
                    refreshStatus();
                  }}
                />
                <div className="field">
                  <label className="field-label" htmlFor="ai-model">
                    {t('Model')}
                  </label>
                  <select
                    id="ai-model"
                    className="select"
                    value={model}
                    onChange={(e) => {
                      const next = e.target.value;
                      void update((s) => ({ ...s, ai: { ...s.ai, model: next } }));
                    }}
                  >
                    {ANTHROPIC_MODELS.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label} · {t('{cost} per 1,000 videos', { cost: ANTHROPIC_COST_PER_1000[m.id] ?? '?' })}
                      </option>
                    ))}
                  </select>
                  <p className="small muted">{t('Costs are rough estimates from list prices; your Anthropic bill is what counts.')}</p>
                </div>
                <DailyLimitField
                  key={dailyLimit}
                  value={dailyLimit}
                  onCommit={(next) => void update((s) => ({ ...s, ai: { ...s.ai, dailyLimit: next } }))}
                />
              </>
            ) : null}

            <div className="button-row">
              <button type="button" className="btn" disabled={busy} onClick={() => void test()}>
                {t('Test with a sample video')}
              </button>
              {cloudConsent ? (
                <button type="button" className="btn danger" onClick={() => void withdraw()}>
                  {t('Withdraw consent')}
                </button>
              ) : null}
            </div>
          </>
        )}
      </div>
    </Section>
  );
}

function DataSection({ settings, update }: Pick<PageProps, 'settings' | 'update'>): JSX.Element {
  const [message, setMessage] = useState<Message>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const run = async (label: string, task: () => Promise<unknown>): Promise<void> => {
    try {
      await task();
      setMessage({ tone: 'info', text: label });
    } catch (e) {
      setMessage({ tone: 'error', text: errorMessage(e) });
    }
  };

  const clearHistory = (): void => {
    if (!window.confirm(t('Delete the filtering history?'))) return;
    void run(t('History deleted.'), () => sendRequest({ type: 'clear-history' }));
  };

  const clearAll = (): void => {
    if (!window.confirm(t('Delete everything: history, statistics, your API key, channel lists, keyword rules and settings?'))) return;
    void run(t('All data deleted. Settings are back to their defaults.'), async () => {
      await sendRequest({ type: 'clear-all-data' });
      await chrome.permissions.remove({ origins: [ANTHROPIC_ORIGIN] }).catch(() => false);
      // Keep the interface language: it is a preference, not data about anyone's browsing.
      if (!(await update((s) => ({ ...defaultSettings(), uiLanguage: s.uiLanguage })))) {
        throw new Error(t('History was deleted, but settings could not be reset.'));
      }
    });
  };

  const exportSettings = (): void => {
    const blob = new Blob([JSON.stringify(settingsForExport(settings), null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `youtube-safe-feed-settings-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1_000);
  };

  const importSettings = async (event: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (file.size > MAX_IMPORT_BYTES) {
      setMessage({ tone: 'error', text: t('That file is too large to be a settings file.') });
      return;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(await file.text());
    } catch {
      setMessage({ tone: 'error', text: t('That file is not valid JSON.') });
      return;
    }
    const next = settingsFromImport(parsed);
    if (!next) {
      setMessage({ tone: 'error', text: t('That file is not a YouTube Safe Feed settings file.') });
      return;
    }
    if (await update(() => next)) {
      setMessage({ tone: 'info', text: t('Settings imported. Cloud AI, if it was on, must be turned on again on this device.') });
    }
  };

  return (
    <Section
      title={t('Your data')}
      description={t(
        'Everything stays in this browser. Settings and statistics live in Chrome’s extension storage; the history (title, channel and decision of each checked video) lives in the extension’s own database.',
      )}
    >
      <div className="stack">
        {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}
        <div className="field">
          <label className="field-label" htmlFor="retention">
            {t('Keep filtering history for')}
          </label>
          <select
            id="retention"
            className="select"
            value={settings.privacy.historyRetentionDays}
            onChange={(e) => {
              const next = Number(e.target.value);
              if (isRetention(next)) void update((s) => ({ ...s, privacy: { historyRetentionDays: next } }));
            }}
          >
            {RETENTION_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {t(o.label)}
              </option>
            ))}
          </select>
          <p className="small muted">
            {t('“Off” writes nothing to disk: decisions are kept in memory only until Chrome closes, so videos are checked again after a restart.')}
          </p>
        </div>

        <div className="button-row">
          <button type="button" className="btn" onClick={exportSettings}>
            {t('Export settings')}
          </button>
          <button type="button" className="btn" onClick={() => fileRef.current?.click()}>
            {t('Import settings')}
          </button>
          <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={(e) => void importSettings(e)} />
          <button type="button" className="btn" onClick={clearHistory}>
            {t('Clear history')}
          </button>
          <button type="button" className="btn danger" onClick={clearAll}>
            {t('Delete all data')}
          </button>
        </div>
        <p className="small muted">{t('Exports contain your settings, channel lists and keyword rules, never your API key or history.')}</p>
      </div>
    </Section>
  );
}

export function Privacy({ settings, update }: PageProps): JSX.Element {
  return (
    <>
      <PageHeader
        title={t('Privacy & AI')}
        description={t('No account access, no tracking, no analytics. The extension reads YouTube pages only to filter them.')}
      />
      <div className="stack">
        <DataSection settings={settings} update={update} />
        <AiSection settings={settings} update={update} />
        <Section title={t('Permissions')}>
          <ul className="plain-list">
            <li>
              <span className="strong">{t('Storage')}</span>: {t('keeps your settings, lists and statistics in this browser.')}
            </li>
            <li>
              <span className="strong">youtube.com</span>:{' '}
              {t('reads and hides videos on YouTube pages; looks up titles through YouTube’s public oEmbed service when a page does not show them.')}
            </li>
            <li>
              <span className="strong">i.ytimg.com</span>: {t('downloads thumbnails to check them on this device. They are never stored or sent on.')}
            </li>
            <li>
              <span className="strong">{t('Network rules')}</span>:{' '}
              {t('add the header that turns on YouTube Restricted Mode to requests to YouTube. Nothing is read or changed otherwise.')}
            </li>
            <li>
              <span className="strong">{t('Scripting')}</span>: {t('runs the filter on Facebook, Instagram, TikTok and websites you add, only after you allow each one.')}
            </li>
            <li>
              <span className="strong">api.anthropic.com</span> {t('(optional): requested only if you turn on Claude above.')}
            </li>
          </ul>
        </Section>
      </div>
    </>
  );
}
