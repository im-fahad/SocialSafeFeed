import { useEffect, useId, useState, type JSX } from 'react';
import { applyLanguage, msg, t } from '../i18n';
import { APPROVABLE_CATEGORIES, CATEGORY_GROUPS, categoriesInGroup } from '../rules/categories';
import { sendRequest, type TabRequest } from '../shared/messages';
import { profileLabel, type ProfilesState } from '../shared/profiles';
import { errorMessage } from '../shared/utils/async';
import type { PageStats, ShortsMode, Strictness } from '../shared/types';
import { localDay } from '../shared/utils/async';
import { Notice, Segmented, Switch } from '../ui/components';
import { formatCount } from '../ui/format';
import { hiddenCount, useNow, useProfiles, useSettings, useStats } from '../ui/hooks';
import { Icon } from '../ui/icons';
import { LockBadge, UnlockForm, useLock } from '../ui/lock';

const STRICTNESS_LABEL: Readonly<Record<Strictness, string>> = {
  standard: msg('Standard'),
  strict: msg('Strict'),
  maximum: msg('Maximum'),
};

const SHORTS_OPTIONS = [
  { value: 'approved-only', label: msg('Approved only') },
  { value: 'block-all', label: msg('Block all') },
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

/** Which profile is in use; a parent who unlocked the popup can switch here. */
function ProfileLine({ profiles, locked }: { profiles: ProfilesState; locked: boolean }): JSX.Element {
  const id = useId();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const active = profiles.profiles.find((p) => p.id === profiles.activeId);
  const name = active ? profileLabel(active) : '';

  const switchTo = async (next: string): Promise<void> => {
    setBusy(true);
    try {
      await sendRequest({ type: 'profile-switch', id: next });
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="profile-line">
      <Icon name="users" size={14} />
      {locked ? (
        <span className="small">{t('Profile: {name}', { name })}</span>
      ) : (
        <>
          <label className="small muted" htmlFor={id}>
            {t('Profile')}
          </label>
          <select id={id} className="select small" value={profiles.activeId} disabled={busy} onChange={(e) => void switchTo(e.target.value)}>
            {profiles.profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {profileLabel(p)}
              </option>
            ))}
          </select>
        </>
      )}
      {error ? <Notice tone="error">{error}</Notice> : null}
    </div>
  );
}

export function App(): JSX.Element {
  const { settings, error, update } = useSettings();
  const profiles = useProfiles();
  const stats = useStats();
  const now = useNow();
  const page = usePageStats();
  const lock = useLock();

  if (!settings) return <div className="popup loading muted">{t('Loading…')}</div>;
  applyLanguage(settings.uiLanguage, document);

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
            <div className="small muted">{enabled ? t('Filtering is on') : t('Filtering is off')}</div>
          </div>
        </div>
        <Switch
          checked={enabled}
          label={t('Filtering')}
          disabled={locked}
          onChange={(next) => void update((s) => ({ ...s, enabled: next }))}
        />
      </header>

      {error ? <Notice tone="error">{error}</Notice> : null}

      {lock.status?.hasPin ? (
        lock.locked ? (
          <section className="card popup-section" aria-labelledby="lock-heading">
            <h2 id="lock-heading" className="section-title">
              <Icon name="lock" size={14} /> {t('Locked by a parent')}
            </h2>
            <UnlockForm store={lock.store} status={lock.status} idPrefix="popup-unlock" />
          </section>
        ) : (
          <LockBadge store={lock.store} status={lock.status} />
        )
      ) : null}

      {profiles && profiles.profiles.length > 1 ? <ProfileLine profiles={profiles} locked={locked} /> : null}

      {enabled ? (
        <div className="mode-line">
          <span className="badge">
            <Icon name="lock" size={12} />
            {t('Strict allowlist')}
          </span>
          <span className="small muted">
            {t('{level} level · only approved categories are shown', { level: t(STRICTNESS_LABEL[settings.strictness]) })}
          </span>
        </div>
      ) : (
        <Notice>{t('Everything on YouTube is visible while filtering is off.')}</Notice>
      )}

      <section className="card popup-section" aria-labelledby="page-heading">
        <h2 id="page-heading" className="section-title">
          {t('This page')}
        </h2>
        {page ? (
          <div className="page-stats">
            <div>
              <span className="page-value">{formatCount(page.allowed)}</span> {t('shown')}
            </div>
            <div>
              <span className="page-value">{formatCount(page.hidden)}</span> {t('hidden')}
            </div>
            {page.pending > 0 ? (
              <div>
                <span className="page-value">{formatCount(page.pending)}</span> {t('checking')}
              </div>
            ) : null}
          </div>
        ) : (
          <p className="small muted">{t('Open a YouTube tab to see what was filtered there.')}</p>
        )}
        <div className="today small muted">
          {t('Today: {shown} shown · {hidden} hidden · {total} scanned in total', {
            shown: formatCount(today?.allowed ?? 0),
            hidden: formatCount(today ? hiddenCount(today) : 0),
            total: formatCount(stats.total),
          })}
        </div>
      </section>

      <section className="card popup-section" aria-labelledby="cat-heading">
        <h2 id="cat-heading" className="section-title">
          {t('Allowed categories')}{' '}
          <span className="muted">
            {t('{on} of {all}', {
              on: APPROVABLE_CATEGORIES.filter((c) => settings.categories[c.id]).length,
              all: APPROVABLE_CATEGORIES.length,
            })}
          </span>
        </h2>
        {CATEGORY_GROUPS.map((group) => (
          <div key={group.id} className="chip-group" role="group" aria-label={t(group.label)}>
            <div className="chip-group-label">{t(group.label)}</div>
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
                    {t(cat.label)}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </section>

      <section className="card popup-section shorts-row" aria-labelledby="shorts-heading">
        <h2 id="shorts-heading" className="section-title">
          {t('Shorts')}
        </h2>
        <Segmented
          label={t('Shorts')}
          value={settings.shortsMode}
          options={SHORTS_OPTIONS.map((o) => ({ value: o.value, label: t(o.label) }))}
          disabled={locked}
          onChange={(next) => void update((s) => ({ ...s, shortsMode: next }))}
        />
      </section>

      <footer className="popup-footer">
        <button type="button" className="btn primary" onClick={() => void chrome.runtime.openOptionsPage()}>
          {t('Open dashboard')}
          <Icon name="external" size={14} />
        </button>
      </footer>
    </div>
  );
}
