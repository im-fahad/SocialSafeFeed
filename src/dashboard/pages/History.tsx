/**
 * Filtering history: what was checked, the decision and why. Rows can approve or block the
 * video's channel. Only the fields shown here are stored (no descriptions, no thumbnails).
 */
import { useCallback, useEffect, useState, type JSX } from 'react';
import { APPROVABLE_CATEGORIES, isApprovableCategory, type ApprovableCategoryId } from '../../rules/categories';
import { channelMatches } from '../../rules/channel-identity';
import { sendRequest } from '../../shared/messages';
import { RISK_DIMENSIONS, type FinalDecision, type VideoRecord } from '../../shared/types';
import { errorMessage } from '../../shared/utils/async';
import { DecisionBadge, Notice } from '../../ui/components';
import { DECISION_LABEL, formatRelative } from '../../ui/format';
import { categoryName } from '../charts/CategoryBars';
import { approveChannel, blockChannel } from './Channels';
import { PageHeader, Section, type PageProps } from './shared';

const PAGE_SIZE = 50;
const DECISIONS: readonly FinalDecision[] = ['ALLOWED', 'BLOCKED', 'UNKNOWN', 'ERROR'];

function RecordDetails({ record, settings, update }: { record: VideoRecord } & Pick<PageProps, 'settings' | 'update'>): JSX.Element {
  const r = record.result;
  const suggested: ApprovableCategoryId = r.category && isApprovableCategory(r.category) ? r.category : 'education';
  const [category, setCategory] = useState<ApprovableCategoryId>(suggested);
  const channel = record.channel;
  const hasChannel = Boolean(channel.name || channel.handle || channel.id);
  const approved = settings.channels.approved.some((c) => channelMatches(c, channel));
  const blocked = settings.channels.blocked.some((c) => channelMatches(c, channel));

  return (
    <div className="record-details">
      <dl className="facts">
        <div>
          <dt>Category</dt>
          <dd>
            {r.category ? categoryName(r.category) : 'None'} · confidence {r.confidence.toFixed(2)}
            {r.secondaryCategories.length > 0 ? ` · also ${r.secondaryCategories.map(categoryName).join(', ')}` : ''}
          </dd>
        </div>
        <div>
          <dt>Risk</dt>
          <dd>{RISK_DIMENSIONS.map((d) => `${d} ${r.risk[d].toFixed(2)}`).join(' · ')}</dd>
        </div>
        <div>
          <dt>Signals used</dt>
          <dd>{r.signals.join(', ')}</dd>
        </div>
        {r.matchedTerms.length > 0 ? (
          <div>
            <dt>Matched words</dt>
            <dd>{r.matchedTerms.join(', ')}</dd>
          </div>
        ) : null}
      </dl>
      {hasChannel ? (
        <div className="record-actions">
          <span className="small muted">Channel “{channel.name || channel.handle || channel.id}”:</span>
          {approved ? <span className="small">approved</span> : null}
          {blocked ? <span className="small">blocked</span> : null}
          {!approved ? (
            <>
              <select
                className="select"
                aria-label="Category to approve the channel for"
                value={category}
                onChange={(e) => {
                  if (isApprovableCategory(e.target.value)) setCategory(e.target.value);
                }}
              >
                {APPROVABLE_CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
              <button type="button" className="btn small" onClick={() => void update((s) => approveChannel(s, channel, category))}>
                Approve channel
              </button>
            </>
          ) : null}
          {!blocked ? (
            <button type="button" className="btn small danger" onClick={() => void update((s) => blockChannel(s, channel))}>
              Block channel
            </button>
          ) : null}
        </div>
      ) : null}
      <p className="small muted">Approving a channel never bypasses the safety checks for its videos.</p>
    </div>
  );
}

export function History({ settings, update, initialQuery }: PageProps & { initialQuery: string }): JSX.Element {
  const [decision, setDecision] = useState<FinalDecision | 'any'>('any');
  const [search, setSearch] = useState(initialQuery);
  const [records, setRecords] = useState<VideoRecord[]>([]);
  const [persisted, setPersisted] = useState(true);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(
    async (before?: number): Promise<void> => {
      setLoading(true);
      try {
        const query = { decision, search, limit: PAGE_SIZE, ...(before === undefined ? {} : { before }) };
        const page = await sendRequest({ type: 'get-history', query });
        setPersisted(page.persisted);
        setRecords((prev) => (before === undefined ? page.records : [...prev, ...page.records]));
        setHasMore(page.records.length === PAGE_SIZE);
        setError(null);
      } catch (e) {
        setError(errorMessage(e));
      } finally {
        setLoading(false);
      }
    },
    [decision, search],
  );

  useEffect(() => {
    const timer = setTimeout(() => void load(), 200);
    return () => clearTimeout(timer);
  }, [load]);

  const clear = async (): Promise<void> => {
    if (!window.confirm('Delete the filtering history? Statistics are kept.')) return;
    try {
      await sendRequest({ type: 'clear-history' });
      setRecords([]);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const last = records[records.length - 1];

  return (
    <>
      <PageHeader
        title="Filtering history"
        description={`Videos checked in the last ${settings.privacy.historyRetentionDays || 0} days, newest first. Change how long this is kept on the Privacy page.`}
        actions={
          <button type="button" className="btn danger" onClick={() => void clear()}>
            Clear history
          </button>
        }
      />
      {!persisted ? <Notice>History is turned off, so only videos checked since the browser started are listed.</Notice> : null}
      {error ? <Notice tone="error">{error}</Notice> : null}

      <div className="filter-row" role="search">
        <label className="visually-hidden" htmlFor="history-search">
          Search titles and channels
        </label>
        <input
          id="history-search"
          className="input"
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search titles and channels"
        />
        <label className="visually-hidden" htmlFor="history-decision">
          Decision
        </label>
        <select
          id="history-decision"
          className="select"
          value={decision}
          onChange={(e) => setDecision(e.target.value as FinalDecision | 'any')}
        >
          <option value="any">All decisions</option>
          {DECISIONS.map((d) => (
            <option key={d} value={d}>
              {DECISION_LABEL[d]}
            </option>
          ))}
        </select>
      </div>

      <Section title={loading && records.length === 0 ? 'Loading…' : `${records.length}${hasMore ? '+' : ''} videos`}>
        {records.length === 0 && !loading ? (
          <p className="muted">Nothing matches.</p>
        ) : (
          <ul className={`history${loading ? ' refreshing' : ''}`}>
            {records.map((rec) => {
              const expanded = open === rec.videoId;
              return (
                <li key={rec.videoId}>
                  <button
                    type="button"
                    className="history-row"
                    aria-expanded={expanded}
                    onClick={() => setOpen(expanded ? null : rec.videoId)}
                  >
                    <DecisionBadge decision={rec.result.decision} />
                    <span className="history-text">
                      <span className="activity-title">
                        {rec.isShort ? <span className="short-tag">Short</span> : null}
                        {rec.title || 'Untitled video'}
                      </span>
                      <span className="small muted">
                        {rec.channel.name || 'Unknown channel'} · {rec.result.reason}
                      </span>
                    </span>
                    <span className="small muted nowrap">{formatRelative(rec.lastSeenAt)}</span>
                  </button>
                  {expanded ? <RecordDetails record={rec} settings={settings} update={update} /> : null}
                </li>
              );
            })}
          </ul>
        )}
        {hasMore && last ? (
          <div className="load-more">
            <button type="button" className="btn" disabled={loading} onClick={() => void load(last.lastSeenAt)}>
              Load more
            </button>
          </div>
        ) : null}
      </Section>
    </>
  );
}
