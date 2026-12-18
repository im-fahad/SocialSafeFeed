/**
 * Opened from the time-limit screen's "Ask a parent for more time" button. Asks for the parent
 * PIN and how much time to give; the service worker checks the PIN and records the extra time,
 * which every open tab picks up from storage.
 */
import { useEffect, useState, type JSX, type SubmitEvent } from 'react';
import { t } from '../../i18n';
import { LIMIT_OPTIONS, limitState, type ExtraMinutes } from '../../shared/limits';
import { sendRequest } from '../../shared/messages';
import { PIN_LENGTH } from '../../shared/pin';
import type { Settings } from '../../shared/types';
import { errorMessage } from '../../shared/utils/async';
import { Notice, Segmented } from '../../ui/components';
import { formatDuration, formatTime } from '../../ui/format';
import { useNow, useUsage } from '../../ui/hooks';
import { Icon } from '../../ui/icons';
import { PinInput, useLock } from '../../ui/lock';
import { closeThisTab } from './ShowOnce';

/** Reads ?tab= from the route: the tab that asked, focused again once time is given. */
export function parseMoreTimeQuery(query: URLSearchParams): { tabId: number | null } {
  const raw = query.get('tab');
  const tab = Number(raw ?? '');
  return { tabId: raw !== null && Number.isInteger(tab) && tab >= 0 ? tab : null };
}

const MINUTE_VALUES = LIMIT_OPTIONS.extraMinutes.map((m) => String(m));
type MinuteValue = (typeof MINUTE_VALUES)[number];

function toExtraMinutes(value: string): ExtraMinutes | null {
  return LIMIT_OPTIONS.extraMinutes.find((m) => String(m) === value) ?? null;
}

export function MoreTime({ query, settings }: { query: URLSearchParams; settings: Settings | null }): JSX.Element {
  const { tabId } = parseMoreTimeQuery(query);
  const { status } = useLock();
  const usage = useUsage();
  const now = useNow(15_000);
  const [minutes, setMinutes] = useState<MinuteValue>('30');
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  useEffect(() => {
    document.title = `${t('More time')} · YouTube Safe Feed`;
  }, []);

  const hasPin = status?.hasPin ?? true;
  const state = settings && usage ? limitState(settings.limits, usage, now) : null;

  const submit = async (event: SubmitEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    const extra = toExtraMinutes(minutes);
    if (busy || extra === null) return;
    setBusy(true);
    try {
      const answer = await sendRequest({ type: 'grant-more-time', minutes: extra, pin, tabId });
      setResult(answer);
      if (answer.ok && tabId !== null) await closeThisTab().catch(() => undefined);
    } catch (e) {
      setResult({ ok: false, message: errorMessage(e) });
    } finally {
      setPin('');
      setBusy(false);
    }
  };

  return (
    <div className="lock-screen">
      <div className="card lock-card">
        <span className="lock-mark" aria-hidden="true">
          <Icon name="timer" size={22} />
        </span>
        <h1>{t('Give more time?')}</h1>
        {state ? (
          <p className="small muted">
            {state.allowanceSeconds !== null
              ? t('Used today: {used} of {allowed}.', { used: formatDuration(state.usedSeconds), allowed: formatDuration(state.allowanceSeconds) })
              : t('Used today: {used}.', { used: formatDuration(state.usedSeconds) })}{' '}
            {state.shortsCap !== null ? t('Shorts and reels: {n} of {cap}.', { n: state.shortsWatched, cap: state.shortsCap }) : null}
            {state.blocked === 'bedtime' && state.until !== null ? ` ${t('Bedtime until {time}.', { time: formatTime(state.until) })}` : null}
          </p>
        ) : null}
        {state?.extraUntil ? <Notice>{t('Extra time until {time}: the limits are paused until then.', { time: formatTime(state.extraUntil) })}</Notice> : null}
        <p className="muted">{t('Extra time pauses every limit (daily time, bedtime, Shorts and reels). The rules do not change.')}</p>
        {result?.ok ? (
          <Notice>{result.message}</Notice>
        ) : (
          <form className="unlock-form" onSubmit={(e) => void submit(e)}>
            <Segmented
              label={t('How much more time')}
              value={minutes}
              options={MINUTE_VALUES.map((value) => ({ value, label: `+${formatDuration(Number(value) * 60)}` }))}
              onChange={setMinutes}
              disabled={busy}
            />
            {hasPin ? (
              <PinInput id="more-time-pin" label={t('Parent PIN')} value={pin} onChange={setPin} autoFocus disabled={busy} />
            ) : (
              <Notice>{t('No parent PIN is set, so anyone can give more time. Set one under Lock & protection.')}</Notice>
            )}
            <button type="submit" className="btn primary" disabled={busy || (hasPin && pin.length < PIN_LENGTH.min)}>
              {t('Give more time')}
            </button>
            {result && !result.ok ? <Notice tone="error">{result.message}</Notice> : null}
          </form>
        )}
        <div className="button-row">
          <button type="button" className="btn ghost" onClick={() => void closeThisTab().catch(() => undefined)}>
            {t('Close')}
          </button>
        </div>
      </div>
    </div>
  );
}
