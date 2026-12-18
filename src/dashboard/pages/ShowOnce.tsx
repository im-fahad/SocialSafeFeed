/**
 * Opened from a blocked video's "Show once (parent)" button. Asks for the parent PIN; the
 * service worker checks the PIN and that the video qualifies, then tells the video's tab.
 */
import { useEffect, useState, type JSX, type SubmitEvent } from 'react';
import { reasonText, t } from '../../i18n';
import { sendRequest } from '../../shared/messages';
import { PIN_LENGTH } from '../../shared/pin';
import { canShowOnce } from '../../shared/show-once';
import type { VideoRecord } from '../../shared/types';
import { errorMessage } from '../../shared/utils/async';
import { isItemId } from '../../shared/utils/platform';
import { Notice } from '../../ui/components';
import { Icon } from '../../ui/icons';
import { PinInput, useLock } from '../../ui/lock';

export interface ShowOnceTarget {
  videoId: string;
  isShort: boolean;
  tabId: number | null;
}

/** Reads ?v=&short=&tab= from the route. Anything malformed makes the page refuse. */
export function parseShowOnceQuery(query: URLSearchParams): ShowOnceTarget | null {
  const videoId = query.get('v');
  if (!isItemId(videoId)) return null;
  const tab = Number(query.get('tab') ?? '');
  return {
    videoId,
    isShort: query.get('short') === '1',
    tabId: Number.isInteger(tab) && tab >= 0 && query.get('tab') !== null ? tab : null,
  };
}

/** Closes the tab this page is in (it was opened by the extension for one question). */
export async function closeThisTab(): Promise<void> {
  const tab = await chrome.tabs.getCurrent();
  if (tab?.id !== undefined) await chrome.tabs.remove(tab.id);
  else window.close();
}

export function ShowOnce({ query }: { query: URLSearchParams }): JSX.Element {
  const target = parseShowOnceQuery(query);
  const { status } = useLock();
  const [record, setRecord] = useState<VideoRecord | null | undefined>(undefined);
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const videoId = target?.videoId ?? null;

  useEffect(() => {
    if (!videoId) return;
    let alive = true;
    sendRequest({ type: 'get-record', videoId })
      .then((r) => alive && setRecord(r))
      .catch(() => alive && setRecord(null));
    return () => {
      alive = false;
    };
  }, [videoId]);

  useEffect(() => {
    document.title = `${t('Show once')} · YouTube Safe Feed`;
  }, []);

  if (!target) {
    return (
      <div className="lock-screen">
        <div className="card lock-card">
          <h1>{t('Nothing to show')}</h1>
          <p className="muted">{t('This page needs a video. Press “Show once (parent)” on a hidden video to open it.')}</p>
        </div>
      </div>
    );
  }

  const hasPin = status?.hasPin ?? true;
  // Unknown here means "let the service worker decide"; it checks again either way.
  const eligible = !record || record.result.decision === 'ALLOWED' || canShowOnce(record.result);

  const submit = async (event: SubmitEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const answer = await sendRequest({ type: 'grant-show-once', videoId: target.videoId, isShort: target.isShort, pin, tabId: target.tabId });
      setResult(answer);
      if (answer.ok && target.tabId !== null) await closeThisTab().catch(() => undefined);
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
          <Icon name="key" size={22} />
        </span>
        <h1>{t('Show this video once?')}</h1>
        {record ? (
          <div className="show-once-video">
            <div className="strong">{record.title || t('Untitled video')}</div>
            <div className="small muted">{record.channel.name || t('Unknown channel')}</div>
            <div className="small">{t('Hidden because: {reason}', { reason: reasonText(record.result) })}</div>
          </div>
        ) : record === null ? (
          <p className="small muted">{t('Video {id}', { id: target.videoId })}</p>
        ) : (
          <p className="small muted">{t('Loading…')}</p>
        )}
        {eligible ? (
          <>
            <p className="muted">{t('It will play in its tab and stay allowed for {n} hours. No rules change.', { n: 3 })}</p>
            {result?.ok ? (
              <Notice>{result.message}</Notice>
            ) : (
              <form className="unlock-form" onSubmit={(e) => void submit(e)}>
                {hasPin ? (
                  <PinInput id="show-once-pin" label={t('Parent PIN')} value={pin} onChange={setPin} autoFocus disabled={busy} />
                ) : (
                  <Notice>
                    {t('No parent PIN is set, so anyone can use this button. Set one under Lock & protection in the dashboard.')}
                  </Notice>
                )}
                <button type="submit" className="btn primary" disabled={busy || (hasPin && pin.length < PIN_LENGTH.min)}>
                  {t('Show once')}
                </button>
                {result && !result.ok ? <Notice tone="error">{result.message}</Notice> : null}
              </form>
            )}
          </>
        ) : (
          <Notice tone="error">
            {t('This video was hidden for a safety reason, so it cannot be shown once. A parent can change the rules in the dashboard instead.')}
          </Notice>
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
