/**
 * Weekly report: the last 7 days in one page a parent can read or print. Built here from what
 * this computer already keeps (statistics, time per profile, filtering history); nothing is sent.
 */
import { useEffect, useState, type JSX } from 'react';
import { msg, t } from '../../i18n';
import { sendRequest } from '../../shared/messages';
import { profileLabel } from '../../shared/profiles';
import { buildWeeklyReport, percentChange, REPORT_DAYS, reportDays, type ProfileUsage, type WeeklyReport } from '../../shared/report';
import type { ReasonCode, VideoRecord } from '../../shared/types';
import { Notice, StatTile } from '../../ui/components';
import { formatCount, formatDuration, formatFullDay } from '../../ui/format';
import { useNow, useProfiles, useStats, useUsage } from '../../ui/hooks';
import { Icon } from '../../ui/icons';
import { CategoryBars } from '../charts/CategoryBars';
import { DailyChart } from '../charts/DailyChart';
import { PageHeader, Section, type PageProps } from './shared';

/** Why videos were hidden, without a category name (one line covers many videos). */
const REASON_LABEL: Readonly<Record<ReasonCode, string>> = {
  advertisement: msg('Advertisements'),
  'unsupported-item': msg('Items this extension cannot check'),
  'shorts-disabled': msg('Shorts turned off'),
  'channel-blocked': msg('Blocked channels'),
  'blocked-term': msg('Blocked words'),
  risk: msg('Unsafe content'),
  'restricted-category': msg('Topics that are never approved'),
  'category-disabled': msg('Topics that are turned off'),
  'category-match': msg('Approved category'),
  'allowed-keyword': msg('Allowed keywords'),
  'low-confidence': msg('Topic not certain enough'),
  'no-category': msg('No approved category'),
  'metadata-missing': msg('Title unavailable'),
  'classifier-error': msg('Could not be checked'),
  'ai-approved': msg('AI review'),
  'ai-risk': msg('AI review found unsafe content'),
  'ai-disagrees': msg('AI review: not an enabled category'),
  'shown-once': msg('Shown once by a parent'),
};

const PAGE = 500;
/** Enough for a busy week; the history keeps at most this many records anyway. */
const MAX_RECORDS = 5_000;

/** History records last seen on or after `since`, newest first, a page at a time. */
async function loadWeekRecords(since: number): Promise<{ records: VideoRecord[]; persisted: boolean }> {
  const records: VideoRecord[] = [];
  let before: number | undefined;
  for (;;) {
    const page = await sendRequest({ type: 'get-history', query: before === undefined ? { limit: PAGE } : { limit: PAGE, before } });
    records.push(...page.records.filter((r) => r.lastSeenAt >= since));
    const last = page.records.at(-1);
    if (page.records.length < PAGE || !last || last.lastSeenAt < since || records.length >= MAX_RECORDS) {
      return { records, persisted: page.persisted };
    }
    before = last.lastSeenAt;
  }
}

function startOfDay(day: string): number {
  const [y = 0, m = 1, d = 1] = day.split('-').map(Number);
  return new Date(y, m - 1, d).getTime();
}

/** A dash for no time, "under 1 min" for a few seconds. */
function timeText(seconds: number): string {
  if (seconds <= 0) return '–';
  return seconds < 60 ? t('under 1 min') : formatDuration(seconds);
}

function videosText(count: number): string {
  return count === 1 ? t('1 video') : t('{n} videos', { n: formatCount(count) });
}

function compareNote(current: number, previous: number): string {
  const change = percentChange(current, previous);
  if (change === null) return t('Nothing to compare with last week');
  if (change === 0) return t('Same as last week');
  return change > 0 ? t('{n}% more than last week', { n: change }) : t('{n}% less than last week', { n: -change });
}

function ChannelList({ channels, empty }: { channels: WeeklyReport['history']['topShownChannels']; empty: string }): JSX.Element {
  if (channels.length === 0) return <p className="muted small">{empty}</p>;
  return (
    <table className="data-table">
      <tbody>
        {channels.map((c) => (
          <tr key={c.name}>
            <td>{c.name}</td>
            <td className="num">{videosText(c.count)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function Report({ settings, navigate }: PageProps): JSX.Element {
  const stats = useStats();
  const usage = useUsage();
  const profiles = useProfiles();
  const now = useNow();
  const days = reportDays(now);
  const firstDay = days[0] ?? '';
  const lastDay = days.at(-1) ?? '';
  const since = startOfDay(firstDay);
  const [history, setHistory] = useState<{ records: VideoRecord[]; persisted: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    loadWeekRecords(since).then(
      (loaded) => {
        if (alive) setHistory(loaded);
      },
      (e: unknown) => {
        if (alive) {
          setHistory({ records: [], persisted: false });
          setError(e instanceof Error ? e.message : String(e));
        }
      },
    );
    return () => {
      alive = false;
    };
  }, [since]);

  if (!usage || !profiles || !history) return <p className="muted">{t('Loading…')}</p>;

  const profileUsage: ProfileUsage[] = profiles.profiles.map((p) => ({
    id: p.id,
    name: profileLabel(p),
    active: p.id === profiles.activeId,
    usage: p.id === profiles.activeId ? usage : p.usage,
  }));
  const report = buildWeeklyReport({ now, stats, profiles: profileUsage, records: history.records });
  const { totals, previous } = report;
  const retention = settings.privacy.historyRetentionDays;
  const period = t('{from} to {to}', { from: formatFullDay(firstDay), to: formatFullDay(lastDay) });

  return (
    <div className="report">
      <PageHeader
        title={t('Weekly report')}
        description={t('The last {n} days, {period}. Made on this computer from what the extension keeps; nothing is sent anywhere.', {
          n: REPORT_DAYS,
          period,
        })}
        actions={
          <button type="button" className="btn no-print" onClick={() => window.print()}>
            <Icon name="print" />
            {t('Print or save as PDF')}
          </button>
        }
      />

      {error ? <Notice tone="error">{error}</Notice> : null}

      <div className="kpi-row">
        <StatTile label={t('Time on videos')} value={Math.round(totals.seconds / 60)} note={`${t('minutes')} · ${compareNote(totals.seconds, previous.seconds)}`} />
        <StatTile
          label={t('Daily average')}
          value={Math.round(totals.seconds / 60 / REPORT_DAYS)}
          note={t('minutes · used on {n} of {total} days', { n: report.activeDays, total: REPORT_DAYS })}
        />
        <StatTile label={t('Shorts and reels')} value={totals.shorts} note={compareNote(totals.shorts, previous.shorts)} />
        <StatTile label={t('Videos shown')} value={totals.shown} note={compareNote(totals.shown, previous.shown)} />
        <StatTile label={t('Videos hidden')} value={totals.hidden} note={compareNote(totals.hidden, previous.hidden)} />
      </div>

      <Section title={t('Day by day')} description={t('Time and Shorts are counted per profile and added up here. Each video is counted once per day.')}>
        <table className="data-table">
          <thead>
            <tr>
              <th scope="col">{t('Day')}</th>
              <th scope="col" className="num">
                {t('Time')}
              </th>
              <th scope="col" className="num">
                {t('Shorts and reels')}
              </th>
              <th scope="col" className="num">
                {t('Shown')}
              </th>
              <th scope="col" className="num">
                {t('Hidden')}
              </th>
            </tr>
          </thead>
          <tbody>
            {report.days.map((d) => (
              <tr key={d.day}>
                <th scope="row">{formatFullDay(d.day)}</th>
                <td className="num">{timeText(d.seconds)}</td>
                <td className="num">{formatCount(d.shorts)}</td>
                <td className="num">{formatCount(d.shown)}</td>
                <td className="num">{formatCount(d.hidden)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">{t('Total')}</th>
              <td className="num strong">{timeText(totals.seconds)}</td>
              <td className="num strong">{formatCount(totals.shorts)}</td>
              <td className="num strong">{formatCount(totals.shown)}</td>
              <td className="num strong">{formatCount(totals.hidden)}</td>
            </tr>
          </tfoot>
        </table>
      </Section>

      <div className="two-col">
        <Section title={t('Shown and hidden')} description={t('Videos checked each day, all profiles together.')}>
          <DailyChart rows={report.days} />
        </Section>
        <Section title={t('What was shown')} description={t('Topics of the videos shown this week.')}>
          <CategoryBars byCategory={report.history.shownByCategory} of="shown" empty={t('No shown videos in the history for this week.')} />
        </Section>
      </div>

      {report.byProfile.length > 1 ? (
        <Section title={t('Time by profile')}>
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">{t('Profile')}</th>
                <th scope="col" className="num">
                  {t('Time')}
                </th>
                <th scope="col" className="num">
                  {t('Shorts and reels')}
                </th>
              </tr>
            </thead>
            <tbody>
              {report.byProfile.map((p) => (
                <tr key={p.id}>
                  <th scope="row">
                    {p.name} {p.active ? <span className="badge">{t('In use')}</span> : null}
                  </th>
                  <td className="num">{timeText(p.seconds)}</td>
                  <td className="num">{formatCount(p.shorts)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
      ) : null}

      <Section title={t('Why videos were hidden')} description={t('Distinct videos from the filtering history, by the main reason.')}>
        {report.history.hiddenByReason.length === 0 ? (
          <p className="muted small">{t('No hidden videos in the history for this week.')}</p>
        ) : (
          <table className="data-table">
            <tbody>
              {report.history.hiddenByReason.map((r) => (
                <tr key={r.code}>
                  <td>{t(REASON_LABEL[r.code])}</td>
                  <td className="num">{videosText(r.count)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>

      <div className="two-col">
        <Section title={t('Channels shown most')}>
          <ChannelList channels={report.history.topShownChannels} empty={t('No shown videos in the history for this week.')} />
        </Section>
        <Section title={t('Channels hidden most')}>
          <ChannelList channels={report.history.topHiddenChannels} empty={t('No hidden videos in the history for this week.')} />
        </Section>
      </div>

      <Section title={t('About these numbers')}>
        <ul className="plain-list small">
          <li>
            {t(
              'Time counts while YouTube is open in front or a video plays, and on Facebook, Instagram and TikTok while a video plays. Time used on another computer or browser is not included.',
            )}
          </li>
          <li>
            {t('Videos shown and hidden are what appeared in feeds and searches, not what was watched.')}
          </li>
          {!history.persisted || retention === 0 ? (
            <li>{t('The filtering history is not kept, so topics, reasons and channels only cover what was seen since the browser started.')}</li>
          ) : retention < REPORT_DAYS ? (
            <li>{t('The filtering history keeps only {n} day, so topics, reasons and channels cover that day only.', { n: retention })}</li>
          ) : (
            <li>{t('Topics, reasons and channels come from the {n} videos in the filtering history this week.', { n: formatCount(report.history.videos) })}</li>
          )}
        </ul>
        <div className="button-row no-print">
          <button type="button" className="btn small" onClick={() => navigate('history')}>
            {t('Open history')}
          </button>
          <button type="button" className="btn small" onClick={() => navigate('privacy')}>
            {t('History settings')}
          </button>
        </div>
      </Section>
    </div>
  );
}
