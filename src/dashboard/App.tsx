/** Dashboard shell: hash router, sidebar navigation and the master on/off switch. */
import { useEffect, useSyncExternalStore, type JSX } from 'react';
import { Notice, Switch } from '../ui/components';
import { useSettings } from '../ui/hooks';
import { Icon, type IconName } from '../ui/icons';
import { Categories } from './pages/Categories';
import { Channels } from './pages/Channels';
import { Filtering } from './pages/Filtering';
import { History } from './pages/History';
import { Keywords } from './pages/Keywords';
import { Overview } from './pages/Overview';
import { Privacy } from './pages/Privacy';
import { Websites } from './pages/Websites';
import type { PageProps } from './pages/shared';

const ROUTES = [
  { id: 'overview', label: 'Overview', icon: 'home' },
  { id: 'categories', label: 'Categories', icon: 'grid' },
  { id: 'approved', label: 'Approved channels', icon: 'check' },
  { id: 'blocked', label: 'Blocked channels', icon: 'ban' },
  { id: 'keywords', label: 'Keyword rules', icon: 'tag' },
  { id: 'history', label: 'Filtering history', icon: 'clock' },
  { id: 'filtering', label: 'Filtering', icon: 'sliders' },
  { id: 'websites', label: 'Websites', icon: 'globe' },
  { id: 'privacy', label: 'Privacy & AI', icon: 'lock' },
] as const satisfies readonly { id: string; label: string; icon: IconName }[];

type RouteId = (typeof ROUTES)[number]['id'];

export interface Route {
  id: RouteId;
  query: URLSearchParams;
}

/** Parses "#history?q=abc" (with or without a leading slash). Unknown routes fall back to the overview. */
export function parseHash(hash: string): Route {
  const raw = hash.replace(/^#\/?/, '');
  const [path = '', search = ''] = raw.split('?', 2);
  const match = ROUTES.find((r) => r.id === path);
  return { id: match ? match.id : 'overview', query: new URLSearchParams(search) };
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
    case 'websites':
      return <Websites {...props} />;
    case 'privacy':
      return <Privacy {...props} />;
  }
}

export function App(): JSX.Element {
  const hash = useSyncExternalStore(subscribe, getHash);
  const route = parseHash(hash);
  const { settings, error, update } = useSettings();
  const current = ROUTES.find((r) => r.id === route.id) ?? ROUTES[0];

  useEffect(() => {
    document.title = `${current.label} · YouTube Safe Feed`;
  }, [current.label]);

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
              <div className="strong">{settings.enabled ? 'Filtering on' : 'Filtering off'}</div>
              <div className="small muted">{settings.enabled ? 'Strict allowlist' : 'YouTube is unfiltered'}</div>
            </div>
            <Switch
              checked={settings.enabled}
              label="Filter YouTube"
              onChange={(next) => void update((s) => ({ ...s, enabled: next }))}
            />
          </div>
        ) : null}
        <nav aria-label="Dashboard">
          <ul className="nav">
            {ROUTES.map((r) => (
              <li key={r.id}>
                <a href={`#${r.id}`} aria-current={r.id === route.id ? 'page' : undefined}>
                  <Icon name={r.icon} />
                  {r.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </aside>
      <main className="main">
        {error ? <Notice tone="error">{error}</Notice> : null}
        {settings ? (
          <>
            {settings.enabled ? null : (
              <Notice tone="error">Filtering is off. Every YouTube video is visible until you turn it back on.</Notice>
            )}
            <Page route={route} props={{ settings, update, navigate }} />
          </>
        ) : (
          <p className="muted">Loading…</p>
        )}
      </main>
    </div>
  );
}
