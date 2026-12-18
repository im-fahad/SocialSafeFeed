import { useEffect, useState, type JSX } from 'react';
import { APPROVABLE_CATEGORIES, CATEGORY_GROUPS, categoriesInGroup } from '../rules/categories';
import type { TabRequest } from '../shared/messages';
import type { PageStats, ShortsMode, Strictness } from '../shared/types';
import { localDay } from '../shared/utils/async';
import { Notice, Segmented, Switch } from '../ui/components';
import { formatCount } from '../ui/format';
import { hiddenCount, useNow, useSettings, useStats } from '../ui/hooks';
import { Icon } from '../ui/icons';
import { LockBadge, UnlockForm, useLock } from '../ui/lock';

const STRICTNESS_LABEL: Readonly<Record<Strictness, string>> = {
  standard: 'Standard',
  strict: 'Strict',
  maximum: 'Maximum',
};

const SHORTS_OPTIONS = [
  { value: 'approved-only', label: 'Approved only' },
  { value: 'block-all', label: 'Block all' },
] as const satisfies readonly { value: ShortsMode; label: string }[];

/** Asks the content script in the active tab how many items it showed and hid. */
function usePageStats(): PageStats | null {
  const [stats, setStats] = useState<PageStats | null>(null);
  useEffect(() => {
    let alive = true;
    const load = async (): Promise<void> => {
      try {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (tab?.id === undefined) return;
        const message: TabRequest = { type: 'get-page-stats' };
        const response = await chrome.tabs.sendMessage<TabRequest, PageStats | undefined>(tab.id, message);
        if (alive) setStats(response ?? null);
      } catch {
        if (alive) setStats(null); // not a YouTube tab
      }
    };
    void load();
    const timer = setInterval(() => void load(), 2_000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);
  return stats;
}

export function App(): JSX.Element {
  const { settings, error, update } = useSettings();
  const stats = useStats();
  const now = useNow();
  const page = usePageStats();
  const lock = useLock();

  if (!settings) return <div className="popup loading muted">Loading…</div>;

  const today = stats.daily[localDay(now)];
  const enabled = settings.enabled;
  const locked = lock.locked;

  return (
    <div className="popup">
      <header className="popup-header">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            <Icon name="shield" size={18} />
          </span>
          <div>
            <h1>YouTube Safe Feed</h1>
            <div className="small muted">{enabled ? 'Filtering is on' : 'Filtering is off'}</div>
          </div>
        </div>
        <Switch
          checked={enabled}
          label="Filtering"
          disabled={locked}
          onChange={(next) => void update((s) => ({ ...s, enabled: next }))}
        />
      </header>

      {error ? <Notice tone="error">{error}</Notice> : null}

      {lock.status?.hasPin ? (
        lock.locked ? (
          <section className="card popup-section" aria-labelledby="lock-heading">
            <h2 id="lock-heading" className="section-title">
              <Icon name="lock" size={14} /> Locked by a parent
            </h2>
            <UnlockForm store={lock.store} status={lock.status} idPrefix="popup-unlock" />
          </section>
        ) : (
          <LockBadge store={lock.store} status={lock.status} />
        )
      ) : null}

      {enabled ? (
        <div className="mode-line">
          <span className="badge">
            <Icon name="lock" size={12} />
            Strict allowlist
          </span>
          <span className="small muted">
            {STRICTNESS_LABEL[settings.strictness]} level · only approved categories are shown
          </span>
        </div>
      ) : (
        <Notice>Everything on YouTube is visible while filtering is off.</Notice>
      )}

      <section className="card popup-section" aria-labelledby="page-heading">
        <h2 id="page-heading" className="section-title">
          This page
        </h2>
        {page ? (
          <div className="page-stats">
            <div>
              <span className="page-value">{formatCount(page.allowed)}</span> shown
            </div>
            <div>
              <span className="page-value">{formatCount(page.hidden)}</span> hidden
            </div>
            {page.pending > 0 ? (
              <div>
                <span className="page-value">{formatCount(page.pending)}</span> checking
              </div>
            ) : null}
          </div>
        ) : (
          <p className="small muted">Open a YouTube tab to see what was filtered there.</p>
        )}
        <div className="today small muted">
          Today: {formatCount(today?.allowed ?? 0)} shown · {formatCount(today ? hiddenCount(today) : 0)} hidden ·{' '}
          {formatCount(stats.total)} scanned in total
        </div>
      </section>

      <section className="card popup-section" aria-labelledby="cat-heading">
        <h2 id="cat-heading" className="section-title">
          Allowed categories{' '}
          <span className="muted">
            {APPROVABLE_CATEGORIES.filter((c) => settings.categories[c.id]).length} of {APPROVABLE_CATEGORIES.length}
          </span>
        </h2>
        {CATEGORY_GROUPS.map((group) => (
          <div key={group.id} className="chip-group" role="group" aria-label={group.label}>
            <div className="chip-group-label">{group.label}</div>
            <div className="chips">
              {categoriesInGroup(group.id).map((cat) => {
                const on = settings.categories[cat.id];
                return (
                  <button
                    key={cat.id}
                    type="button"
                    className="chip"
                    aria-pressed={on}
                    disabled={!enabled || locked}
                    onClick={() =>
                      void update((s) => ({ ...s, categories: { ...s.categories, [cat.id]: !s.categories[cat.id] } }))
                    }
                  >
                    {on ? <Icon name="check" size={12} /> : null}
                    {cat.label}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </section>

      <section className="card popup-section shorts-row" aria-labelledby="shorts-heading">
        <h2 id="shorts-heading" className="section-title">
          Shorts
        </h2>
        <Segmented
          label="Shorts"
          value={settings.shortsMode}
          options={SHORTS_OPTIONS}
          disabled={locked}
          onChange={(next) => void update((s) => ({ ...s, shortsMode: next }))}
        />
      </section>

      <footer className="popup-footer">
        <button type="button" className="btn primary" onClick={() => void chrome.runtime.openOptionsPage()}>
          Open dashboard
          <Icon name="external" size={14} />
        </button>
      </footer>
    </div>
  );
}
