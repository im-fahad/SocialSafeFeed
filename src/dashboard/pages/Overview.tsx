import { useEffect, useState, type JSX } from 'react';
import { locale, reasonText, t } from '../../i18n';
import { sendRequest } from '../../shared/messages';
import type { VideoRecord } from '../../shared/types';
import { localDay } from '../../shared/utils/async';
import { DecisionBadge, StatTile } from '../../ui/components';
import { formatRelative, lastDays } from '../../ui/format';
import { hiddenCount, useNow, useStats } from '../../ui/hooks';
import { CategoryBars } from '../charts/CategoryBars';
import { DailyChart } from '../charts/DailyChart';
import { PageHeader, Section, type PageProps } from './shared';

export function Overview({ settings, update, navigate }: PageProps): JSX.Element {
  const stats = useStats();
  const now = useNow();
  const [recent, setRecent] = useState<VideoRecord[] | null>(null);

  useEffect(() => {
    let alive = true;
    sendRequest({ type: 'get-history', query: { limit: 6 } })
      .then((r) => {
        if (alive) setRecent(r.records);
      })
      .catch(() => {
        if (alive) setRecent([]);
      });
    return () => {
      alive = false;
    };
  }, [stats.total]);

  const today = stats.daily[localDay(now)];
  const rows = lastDays(7, now).map((day) => {
    const c = stats.daily[day];
    return { day, shown: c?.allowed ?? 0, hidden: c ? hiddenCount(c) : 0 };
  });
  const since = new Date(stats.since).toLocaleDateString(locale(), { month: 'short', day: 'numeric', year: 'numeric' });

  return (
    <>
      <PageHeader
        title={t('Overview')}
        description={
          settings.enabled
            ? t('Only videos that match your approved categories and pass every safety check are shown.')
            : t('Filtering is off. YouTube is not being filtered right now.')
        }
        actions={
          <div className="button-row">
            <button type="button" className="btn" onClick={() => navigate('report')}>
              {t('Weekly report')}
            </button>
            {settings.setupDone ? (
              <button type="button" className="btn" onClick={() => navigate('setup')}>
                {t('Quick setup')}
              </button>
            ) : null}
          </div>
        }
      />

      {settings.setupDone ? null : (
        <div className="setup-prompt">
          <Section
          title={t('Quick setup')}
          description={t('Choose who uses this browser and add channel packs in three short steps. Nothing is saved until you apply.')}
        >
          <div className="button-row">
            <button type="button" className="btn primary" onClick={() => navigate('setup')}>
              {t('Start setup')}
            </button>
            <button type="button" className="btn" onClick={() => void update((s) => ({ ...s, setupDone: true }))}>
              {t('Not now')}
            </button>
          </div>
          </Section>
        </div>
      )}

      <div className="kpi-row">
        <StatTile label={t('Videos scanned')} value={stats.total} note={t('Since {date}', { date: since })} />
        <StatTile label={t('Shown')} value={stats.counts.allowed} />
        <StatTile
          label={t('Hidden')}
          value={hiddenCount(stats.counts)}
          note={t('{n} not verified', { n: stats.counts.unknown })}
        />
        <StatTile label={t('Hidden today')} value={today ? hiddenCount(today) : 0} />
      </div>

      <div className="two-col">
        <Section title={t('Last 7 days')} description={t('Each video is counted once per day.')}>
          <DailyChart rows={rows} />
        </Section>
        <Section title={t('By category')} description={t('Primary category of every scanned video, shown or hidden.')}>
          <CategoryBars byCategory={stats.byCategory} />
        </Section>
      </div>

      <Section
        title={t('Recent activity')}
        actions={
          <button type="button" className="btn small" onClick={() => navigate('history')}>
            {t('Open history')}
          </button>
        }
      >
        {recent === null ? (
          <p className="muted">{t('Loading…')}</p>
        ) : recent.length === 0 ? (
          <p className="muted">{t('No videos checked yet.')}</p>
        ) : (
          <ul className="activity">
            {recent.map((r) => (
              <li key={r.videoId}>
                <DecisionBadge decision={r.result.decision} />
                <div className="activity-text">
                  <div className="activity-title">{r.title || t('Untitled video')}</div>
                  <div className="small muted">
                    {r.channel.name || t('Unknown channel')} · {reasonText(r.result)}
                  </div>
                </div>
                <span className="small muted nowrap">{formatRelative(r.lastSeenAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </>
  );
}
