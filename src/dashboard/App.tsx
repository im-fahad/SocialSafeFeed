/** Dashboard shell: hash router, sidebar navigation and the master on/off switch. */
import { useEffect, useId, useSyncExternalStore, type JSX } from 'react';
import { applyLanguage, msg, t } from '../i18n';
import { profileLabel } from '../shared/profiles';
import type { Settings, UiLanguage } from '../shared/types';
import { Notice, Switch } from '../ui/components';
import { useProfiles, useSettings } from '../ui/hooks';
import { Icon, type IconName } from '../ui/icons';
import { LockBadge, LockScreen, useLock } from '../ui/lock';
import { Categories } from './pages/Categories';
import { Channels } from './pages/Channels';
import { Filtering } from './pages/Filtering';
import { History } from './pages/History';
import { Keywords } from './pages/Keywords';
import { MoreTime } from './pages/MoreTime';
import { Overview } from './pages/Overview';
import { Privacy } from './pages/Privacy';
import { Profiles } from './pages/Profiles';
import { Protection } from './pages/Protection';
import { Report } from './pages/Report';
import { Setup } from './pages/Setup';
import { ShowOnce } from './pages/ShowOnce';
import { TimeLimits } from './pages/TimeLimits';
import { Websites } from './pages/Websites';
import type { PageProps } from './pages/shared';

const ROUTES = [
  { id: 'overview', label: msg('Overview'), icon: 'home' },
  { id: 'report', label: msg('Weekly report'), icon: 'report' },
  { id: 'categories', label: msg('Categories'), icon: 'grid' },
  { id: 'approved', label: msg('Approved channels'), icon: 'check' },
  { id: 'blocked', label: msg('Blocked channels'), icon: 'ban' },
  { id: 'keywords', label: msg('Keyword rules'), icon: 'tag' },
  { id: 'history', label: msg('Filtering history'), icon: 'clock' },
  { id: 'filtering', label: msg('Filtering'), icon: 'sliders' },
  { id: 'time', label: msg('Time limits'), icon: 'timer' },
  { id: 'profiles', label: msg('Profiles'), icon: 'users' },
  { id: 'websites', label: msg('Websites'), icon: 'globe' },
  { id: 'protection', label: msg('Lock & protection'), icon: 'key' },
  { id: 'privacy', label: msg('Privacy & AI'), icon: 'lock' },
] as const satisfies readonly { id: string; label: string; icon: IconName }[];

/** Language names are written in their own language, so each is readable whatever is chosen. */
const LANGUAGES: readonly { value: UiLanguage; label: () => string }[] = [
  { value: 'auto', label: () => t('Same as the browser') },
  { value: 'en', label: () => 'English' },
  { value: 'bn', label: () => 'বাংলা' },
];

function LanguagePicker({
  settings,
  update,
}: {
  settings: Settings;
  update: (mutate: (current: Settings) => Settings) => Promise<boolean>;
}): JSX.Element {
  const id = useId();
  return (
    <label className="language-picker small" htmlFor={id}>
      <span className="muted">{t('Language')}</span>
      <select
        id={id}
        className="select"
        value={settings.uiLanguage}
        onChange={(e) => {
          const next = LANGUAGES.find((l) => l.value === e.target.value)?.value ?? 'auto';
          void update((s) => ({ ...s, uiLanguage: next }));
        }}
      >
        {LANGUAGES.map((l) => (
          <option key={l.value} value={l.value}>
            {l.label()}
          </option>
        ))}
      </select>
    </label>
  );
}

/**
 * Pages reached only from a link, not the sidebar. "setup" is behind the PIN like the others;
 * "show-once" and "more-time" open without the PIN gate: they ask for the PIN themselves.
 */
const HIDDEN_ROUTES = ['setup', 'show-once', 'more-time'] as const;
const OPEN_ROUTES: ReadonlySet<RouteId> = new Set<RouteId>(['show-once', 'more-time']);

type RouteId = (typeof ROUTES)[number]['id'] | (typeof HIDDEN_ROUTES)[number];

export interface Route {
  id: RouteId;
  query: URLSearchParams;
}

/** Parses "#history?q=abc" (with or without a leading slash). Unknown routes fall back to the overview. */
export function parseHash(hash: string): Route {
  const raw = hash.replace(/^#\/?/, '');
  const [path = '', search = ''] = raw.split('?', 2);
  const match = [...ROUTES.map((r) => r.id), ...HIDDEN_ROUTES].find((id) => id === path);
  return { id: match ?? 'overview', query: new URLSearchParams(search) };
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener('hashchange', onChange);
  return () => window.removeEventListener('hashchange', onChange);
}

const getHash = (): string => window.location.hash;

function navigate(route: string): void {
  window.location.hash = route;
}

function Page({ route, props }: { route: Route; props: PageProps }): JSX.Element {
  switch (route.id) {
    case 'overview':
      return <Overview {...props} />;
    case 'categories':
      return <Categories {...props} />;
    case 'approved':
      return <Channels kind="approved" {...props} />;
    case 'blocked':
      return <Channels kind="blocked" {...props} />;
    case 'keywords':
      return <Keywords {...props} />;
    case 'history': {
      const q = route.query.get('q') ?? '';
      // Keyed so a new ?q= starts a fresh search.
      return <History key={q} initialQuery={q} {...props} />;
    }
    case 'filtering':
      return <Filtering {...props} />;
    case 'time':
      return <TimeLimits {...props} />;
    case 'profiles':
      return <Profiles {...props} />;
    case 'report':
      return <Report {...props} />;
    case 'websites':
      return <Websites {...props} />;
    case 'protection':
      return <Protection settings={props.settings} />;
    case 'privacy':
      return <Privacy {...props} />;
    case 'setup':
      return <Setup {...props} />;
    case 'show-once':
      return <ShowOnce query={route.query} />;
    case 'more-time':
      return <MoreTime query={route.query} settings={props.settings} />;
  }
}

export function App(): JSX.Element {
  const hash = useSyncExternalStore(subscribe, getHash);
  const route = parseHash(hash);
  const { settings, error, update } = useSettings();
  const lock = useLock();
  const profiles = useProfiles();
  const activeProfile = profiles && profiles.profiles.length > 1 ? profiles.profiles.find((p) => p.id === profiles.activeId) : undefined;
  const current = ROUTES.find((r) => r.id === route.id) ?? ROUTES[0];
  // Set before anything below renders, so every t() call on this pass uses the chosen language.
  const lang = settings ? applyLanguage(settings.uiLanguage, document) : null;

  useEffect(() => {
    if (OPEN_ROUTES.has(route.id)) return;
    document.title = `${route.id === 'setup' ? t('Quick setup') : t(current.label)} · YouTube Safe Feed`;
  }, [current.label, route.id, lang]);

  // Wait for the settings (for the language) unless they failed to load.
  const waiting = !settings && !error;
  if (OPEN_ROUTES.has(route.id)) {
    if (waiting) return <p className="muted lock-loading">{t('Loading…')}</p>;
    return route.id === 'more-time' ? <MoreTime query={route.query} settings={settings} /> : <ShowOnce query={route.query} />;
  }
  if (!lock.status || waiting) return <p className="muted lock-loading">{t('Loading…')}</p>;
  if (lock.locked) return <LockScreen store={lock.store} status={lock.status} />;

  return (
    <div className="layout">
      <aside className="sidebar">
        <div className="brand">
          <Icon name="shield" size={20} />
          <span>YouTube Safe Feed</span>
        </div>
        {settings ? (
          <div className="master-toggle">
            <div>
              <div className="strong">{settings.enabled ? t('Filtering on') : t('Filtering off')}</div>
              <div className="small muted">{settings.enabled ? t('Strict allowlist') : t('YouTube is unfiltered')}</div>
            </div>
            <Switch
              checked={settings.enabled}
              label={t('Filter YouTube')}
              onChange={(next) => void update((s) => ({ ...s, enabled: next }))}
            />
          </div>
        ) : null}
        {activeProfile ? (
          <a className="profile-chip small" href="#profiles">
            <Icon name="users" size={14} />
            <span>{t('Profile: {name}', { name: profileLabel(activeProfile) })}</span>
          </a>
        ) : null}
        <LockBadge store={lock.store} status={lock.status} />
        <nav aria-label={t('Dashboard')}>
          <ul className="nav">
            {ROUTES.map((r) => (
              <li key={r.id}>
                <a href={`#${r.id}`} aria-current={r.id === route.id ? 'page' : undefined}>
                  <Icon name={r.icon} />
                  {t(r.label)}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        {settings ? <LanguagePicker settings={settings} update={update} /> : null}
      </aside>
      <main className="main">
        {error ? <Notice tone="error">{error}</Notice> : null}
        {settings ? (
          <>
            {settings.enabled ? null : (
              <Notice tone="error">{t('Filtering is off. Every YouTube video is visible until you turn it back on.')}</Notice>
            )}
            <Page route={route} props={{ settings, update, navigate }} />
          </>
        ) : (
          <p className="muted">{t('Loading…')}</p>
        )}
      </main>
    </div>
  );
}
