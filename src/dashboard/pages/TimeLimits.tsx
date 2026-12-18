/**
 * Time limits: a daily allowance, bedtime and a daily cap on Shorts and reels, with today's
 * usage and any extra time a parent gave. Limits are enforced in the page (content scripts);
 * the usage record is written only by the service worker.
 */
import { useState, type JSX } from 'react';
import { t } from '../../i18n';
import { LIMIT_OPTIONS, limitState, minutesToTime, timeToMinutes } from '../../shared/limits';
import { sendRequest } from '../../shared/messages';
import type { TimeLimits as Limits } from '../../shared/types';
import { errorMessage } from '../../shared/utils/async';
import { Notice, StatTile, ToggleRow } from '../../ui/components';
import { formatDuration, formatTime } from '../../ui/format';
import { useNow, useUsage } from '../../ui/hooks';
import { useLock } from '../../ui/lock';
import { PageHeader, Section, type PageProps } from './shared';

function minutesLabel(minutes: number): string {
  return minutes === 0 ? t('No limit') : formatDuration(minutes * 60);
}

function shortsLabel(count: number): string {
  return count === 0 ? t('No limit') : t('{n} a day', { n: count });
}

function Today({ limits }: { limits: Limits }): JSX.Element {
  const usage = useUsage();
  const now = useNow(15_000);
  const [error, setError] = useState<string | null>(null);
  if (!usage) return <p className="muted">{t('Loading…')}</p>;
  const state = limitState(limits, usage, now);
  const left = state.allowanceSeconds === null ? null : Math.max(0, state.allowanceSeconds - state.usedSeconds);

  const endExtra = async (): Promise<void> => {
    try {
      await sendRequest({ type: 'end-more-time' });
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <div className="stack">
      <div className="kpi-row">
        <StatTile label={t('Used today')} value={Math.floor(state.usedSeconds / 60)} note={t('minutes')} />
        {left !== null ? <StatTile label={t('Left today')} value={Math.floor(left / 60)} note={t('minutes')} /> : null}
        <StatTile
          label={t('Shorts and reels today')}
          value={state.shortsWatched}
          {...(state.shortsCap !== null ? { note: t('of {n}', { n: state.shortsCap }) } : {})}
        />
      </div>
      {state.blocked === 'bedtime' && state.until !== null ? (
        <Notice>{t('Bedtime now: YouTube is closed until {time}.', { time: formatTime(state.until) })}</Notice>
      ) : null}
      {state.blocked === 'daily-limit' ? <Notice>{t('Today’s time is used up: YouTube is closed until tomorrow.')}</Notice> : null}
      {state.shortsCapReached && state.blocked === null ? (
        <Notice>{t('Today’s Shorts and reels are used up. Other videos can still be watched.')}</Notice>
      ) : null}
      {state.extraUntil !== null ? (
        <div className="inline-row">
          <Notice>{t('Extra time until {time}: the limits are paused until then.', { time: formatTime(state.extraUntil) })}</Notice>
          <button type="button" className="btn" onClick={() => void endExtra()}>
            {t('End extra time now')}
          </button>
        </div>
      ) : null}
      {error ? <Notice tone="error">{error}</Notice> : null}
    </div>
  );
}

export function TimeLimits({ settings, update }: PageProps): JSX.Element {
  const limits = settings.limits;
  const { status } = useLock();
  const set = (mutate: (current: Limits) => Limits): void => {
    void update((s) => ({ ...s, limits: mutate(s.limits) }));
  };

  return (
    <>
      <PageHeader
        title={t('Time limits')}
        description={t(
          'How long videos on YouTube, Facebook, Instagram and TikTok may be watched each day, when they close for the night, and how many Shorts and reels are allowed.',
        )}
      />

      <Section title={t('Today')}>
        <Today limits={limits} />
      </Section>

      <Section
        title={t('Daily time limit')}
        description={t(
          'Time counts while YouTube is open in front, or while a video or music plays. On Facebook, Instagram and TikTok only videos count. When the time is used up, YouTube closes until midnight.',
        )}
      >
        <div className="field">
          <label className="field-label" htmlFor="daily-limit">
            {t('Each day')}
          </label>
          <select
            id="daily-limit"
            className="select"
            value={limits.dailyMinutes}
            onChange={(e) => {
              const next = Number(e.target.value);
              set((l) => ({ ...l, dailyMinutes: next }));
            }}
          >
            {(LIMIT_OPTIONS.dailyMinutes.some((m) => m === limits.dailyMinutes)
              ? LIMIT_OPTIONS.dailyMinutes
              : [...LIMIT_OPTIONS.dailyMinutes, limits.dailyMinutes]
            ).map((m) => (
              <option key={m} value={m}>
                {minutesLabel(m)}
              </option>
            ))}
          </select>
        </div>
      </Section>

      <Section title={t('Bedtime')} description={t('Videos on YouTube, Facebook, Instagram and TikTok close between these times, every day.')}>
        <div className="stack">
          <ToggleRow
            label={t('Close at bedtime')}
            checked={limits.bedtime.enabled}
            onChange={(enabled) => set((l) => ({ ...l, bedtime: { ...l.bedtime, enabled } }))}
          />
          <div className="inline-row">
            <div className="field">
              <label className="field-label" htmlFor="bedtime-start">
                {t('From')}
              </label>
              <input
                id="bedtime-start"
                className="input"
                type="time"
                value={minutesToTime(limits.bedtime.start)}
                disabled={!limits.bedtime.enabled}
                onChange={(e) => {
                  const start = timeToMinutes(e.target.value);
                  if (start !== null) set((l) => ({ ...l, bedtime: { ...l.bedtime, start } }));
                }}
              />
            </div>
            <div className="field">
              <label className="field-label" htmlFor="bedtime-end">
                {t('Until')}
              </label>
              <input
                id="bedtime-end"
                className="input"
                type="time"
                value={minutesToTime(limits.bedtime.end)}
                disabled={!limits.bedtime.enabled}
                onChange={(e) => {
                  const end = timeToMinutes(e.target.value);
                  if (end !== null) set((l) => ({ ...l, bedtime: { ...l.bedtime, end } }));
                }}
              />
            </div>
          </div>
        </div>
      </Section>

      <Section
        title={t('Shorts and reels')}
        description={t('After this many in a day, new Shorts and reels stay closed. Ones already watched today can be watched again.')}
      >
        <div className="field">
          <label className="field-label" htmlFor="shorts-cap">
            {t('Each day')}
          </label>
          <select
            id="shorts-cap"
            className="select"
            value={limits.shortsPerDay}
            onChange={(e) => {
              const next = Number(e.target.value);
              set((l) => ({ ...l, shortsPerDay: next }));
            }}
          >
            {(LIMIT_OPTIONS.shortsPerDay.some((n) => n === limits.shortsPerDay)
              ? LIMIT_OPTIONS.shortsPerDay
              : [...LIMIT_OPTIONS.shortsPerDay, limits.shortsPerDay]
            ).map((n) => (
              <option key={n} value={n}>
                {shortsLabel(n)}
              </option>
            ))}
          </select>
        </div>
      </Section>

      <Section
        title={t('More time')}
        description={t(
          'When a limit is reached, the screen offers “Ask a parent for more time”. It opens a page where a parent enters the PIN and gives 15, 30 or 60 minutes.',
        )}
      >
        {status && !status.hasPin ? (
          <Notice tone="error">{t('No parent PIN is set, so anyone can give more time. Set one under Lock & protection.')}</Notice>
        ) : (
          <p className="small muted">{t('Extra time pauses all limits until it runs out.')}</p>
        )}
      </Section>
    </>
  );
}
