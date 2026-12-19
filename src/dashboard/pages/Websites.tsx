/**
 * Every site the extension filters: YouTube (always on while filtering is on), then Facebook,
 * Instagram, TikTok and the user's own websites. Nothing runs on those until the user turns it on here
 * and Chrome grants access to it; each permission is requested inside the user's click, the only
 * time Chrome shows its prompt, and given back when the site is turned off or removed.
 */
import { useCallback, useEffect, useState, type JSX, type SubmitEvent } from 'react';
import { msg, t } from '../../i18n';
import {
  MAX_CUSTOM_SITES,
  SOCIAL_ORIGINS,
  SOCIAL_SITES,
  YOUTUBE_NOCOOKIE_ORIGIN,
  originsToRelease,
  parseSiteInput,
  siteOrigins,
  type SocialSite,
} from '../../shared/sites';
import { errorMessage } from '../../shared/utils/async';
import { Notice, ToggleRow } from '../../ui/components';
import { Icon } from '../../ui/icons';
import { PageHeader, Section, type PageProps } from './shared';

type Message = { tone: 'info' | 'error'; text: string } | null;

const RELOAD_HINT = msg('Tabs that are already open start filtering after you reload them.');

function hasOrigins(origins: readonly string[]): Promise<boolean> {
  return chrome.permissions.contains({ origins: [...origins] }).catch(() => false);
}

const SITE_NAMES: Readonly<Record<SocialSite, string>> = { facebook: 'Facebook', instagram: 'Instagram', tiktok: 'TikTok' };

const isSocialSite = (key: string): key is SocialSite => (SOCIAL_SITES as readonly string[]).includes(key);

/** What each social site's section says. */
function siteText(site: SocialSite): { label: string; description: string; notes: string[] } {
  switch (site) {
    case 'facebook':
      return {
        label: t('Filter Facebook videos and reels'),
        description: t(
          'Watch, reels, videos in your feed and the reel viewer. Reels that are not approved are skipped. Chrome asks for access to facebook.com and its image server.',
        ),
        notes: [
          t('Facebook shows less about a video than YouTube does, usually just the caption and the page name, so more of its videos stay hidden.'),
        ],
      };
    case 'instagram':
      return {
        label: t('Filter Instagram Reels and posts'),
        description: t(
          'Reels, the Reels tab, posts in your feed and on profiles, and post pages. Reels that are not approved are skipped. Chrome asks for access to instagram.com and its image servers.',
        ),
        notes: [
          t('Photo posts are checked the same way as videos, because a link to a post does not say which it is.'),
          t('Instagram shows little about a post besides its caption and account name, so many posts stay hidden.'),
        ],
      };
    case 'tiktok':
      return {
        label: t('Filter TikTok videos'),
        description: t(
          'The For You feed, Explore, profiles and video pages. Videos that are not approved stay hidden and are skipped in the For You feed and on video pages. Chrome asks for access to tiktok.com and its image servers.',
        ),
        notes: [
          t('Every TikTok video counts as a Short: if Shorts are turned off, no TikTok videos are shown, and the daily Shorts limit counts them.'),
          t('TikTok shows little about a video besides its caption and hashtags, so many videos stay hidden.'),
        ],
      };
  }
}

/** Which sites Chrome currently lets the extension run on (a social site or a host). */
function useAccess(keys: readonly string[]): { access: Record<string, boolean>; refresh: () => void } {
  const [access, setAccess] = useState<Record<string, boolean>>({});
  const signature = keys.join('|');

  const refresh = useCallback(() => {
    const list = signature ? signature.split('|') : [];
    void Promise.all(list.map(async (key) => [key, await hasOrigins(isSocialSite(key) ? SOCIAL_ORIGINS[key].permission : siteOrigins(key))] as const)).then(
      (entries) => setAccess(Object.fromEntries(entries)),
    );
  }, [signature]);

  useEffect(() => {
    refresh();
    // Access can also be withdrawn on chrome://extensions.
    chrome.permissions.onAdded.addListener(refresh);
    chrome.permissions.onRemoved.addListener(refresh);
    return () => {
      chrome.permissions.onAdded.removeListener(refresh);
      chrome.permissions.onRemoved.removeListener(refresh);
    };
  }, [refresh]);

  return { access, refresh };
}

function Status({ on, granted }: { on: boolean; granted: boolean | undefined }): JSX.Element {
  const [color, label] = !on
    ? ['var(--axis)', t('Off')]
    : granted === false
      ? ['var(--warning)', t('Access needed')]
      : ['var(--good)', t('Filtering')];
  return (
    <span className="badge">
      <span className="badge-dot" style={{ background: color }} aria-hidden="true" />
      {label}
    </span>
  );
}

export function Websites({ settings, update }: PageProps): JSX.Element {
  const { custom } = settings.sites;
  const { access, refresh } = useAccess([...SOCIAL_SITES, ...custom]);
  const [message, setMessage] = useState<Message>(null);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);

  const setSocial = async (site: SocialSite, next: boolean): Promise<void> => {
    setMessage(null);
    const name = SITE_NAMES[site];
    try {
      if (next) {
        // Must be the first thing in the click: Chrome shows the prompt only for a user gesture.
        const granted = await chrome.permissions.request({ origins: [...SOCIAL_ORIGINS[site].permission] });
        if (!granted) {
          setMessage({ tone: 'error', text: t('Chrome did not allow access to {site}, so {site} stays unfiltered.', { site: name }) });
          return;
        }
        if (await update((s) => ({ ...s, sites: { ...s.sites, [site]: true } }))) {
          setMessage({ tone: 'info', text: `${t('{site} filtering is on.', { site: name })} ${t(RELOAD_HINT)}` });
        }
      } else if (await update((s) => ({ ...s, sites: { ...s.sites, [site]: false } }))) {
        // Image servers another site that is still on uses (Facebook's, for Instagram) are kept.
        await chrome.permissions.remove({ origins: originsToRelease(site, settings.sites) }).catch(() => false);
        setMessage({ tone: 'info', text: t('{site} filtering is off and the extension no longer has access to {site}.', { site: name }) });
      }
    } catch (e) {
      setMessage({ tone: 'error', text: errorMessage(e) });
    } finally {
      refresh();
    }
  };

  const grant = async (origins: string[]): Promise<void> => {
    try {
      const granted = await chrome.permissions.request({ origins });
      if (!granted) setMessage({ tone: 'error', text: t('Chrome did not allow access.') });
    } catch (e) {
      setMessage({ tone: 'error', text: errorMessage(e) });
    } finally {
      refresh();
    }
  };

  const addSite = async (event: SubmitEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setMessage(null);
    const parsed = parseSiteInput(input);
    if (!parsed.ok) {
      setMessage({ tone: 'error', text: t(parsed.error) });
      return;
    }
    const { host } = parsed;
    if (custom.includes(host)) {
      setMessage({ tone: 'error', text: t('{host} is already on the list.', { host }) });
      return;
    }
    if (custom.length >= MAX_CUSTOM_SITES) {
      setMessage({ tone: 'error', text: t('You can add up to {n} websites.', { n: MAX_CUSTOM_SITES }) });
      return;
    }
    setBusy(true);
    try {
      // The privacy-enhanced YouTube player some sites embed is included in the same prompt.
      const granted = await chrome.permissions.request({ origins: [...siteOrigins(host), YOUTUBE_NOCOOKIE_ORIGIN] });
      if (!granted) {
        setMessage({ tone: 'error', text: t('Chrome did not allow access to {host}, so it was not added.', { host }) });
        return;
      }
      if (await update((s) => ({ ...s, sites: { ...s.sites, custom: [...s.sites.custom.filter((h) => h !== host), host] } }))) {
        setInput('');
        setMessage({ tone: 'info', text: `${t('{host} added.', { host })} ${t(RELOAD_HINT)}` });
      }
    } catch (e) {
      setMessage({ tone: 'error', text: errorMessage(e) });
    } finally {
      setBusy(false);
      refresh();
    }
  };

  const removeSite = async (host: string): Promise<void> => {
    setMessage(null);
    if (!(await update((s) => ({ ...s, sites: { ...s.sites, custom: s.sites.custom.filter((h) => h !== host) } })))) return;
    await chrome.permissions.remove({ origins: siteOrigins(host) }).catch(() => false);
    if (custom.length === 1) await chrome.permissions.remove({ origins: [YOUTUBE_NOCOOKIE_ORIGIN] }).catch(() => false);
    setMessage({ tone: 'info', text: t('{host} removed. Reload its open tabs to stop filtering them.', { host }) });
    refresh();
  };

  return (
    <>
      <PageHeader
        title={t('Websites')}
        description={t(
          'Choose where videos are filtered. YouTube is always filtered; turn on Facebook, Instagram or TikTok, or add other websites. Every site uses the same rules: only videos in your approved categories are shown.',
        )}
      />
      <div className="stack">
        {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}

        <Section title="YouTube" actions={<Status on={settings.enabled} granted />}>
          <ToggleRow
            label={t('Filter YouTube videos and Shorts')}
            description={t(
              'Home, search, subscriptions, channel and watch pages, playlists and Shorts. YouTube is always filtered: the switch at the top of the menu turns filtering off on every site.',
            )}
            checked={settings.enabled}
            disabled
            onChange={() => undefined}
          />
          <ul className="plain-list small muted">
            <li>{t('YouTube’s own Restricted Mode is set under Filtering, as an extra layer under your approved categories.')}</li>
            <li>{t('Titles, channels and descriptions are checked on this device. If you turned Claude on, some are also sent to Claude for review.')}</li>
            <li>{t('{site} changes its pages often. If something slips through or everything is hidden, reload the tab.', { site: 'YouTube' })}</li>
          </ul>
        </Section>

        {SOCIAL_SITES.map((site) => {
          const name = SITE_NAMES[site];
          const on = settings.sites[site];
          const text = siteText(site);
          return (
            <Section key={site} title={name} actions={<Status on={settings.enabled && on} granted={access[site]} />}>
              <ToggleRow label={text.label} description={text.description} checked={on} onChange={(next) => void setSocial(site, next)} />
              {on && access[site] === false ? (
                <div className="button-row">
                  <Notice tone="error">
                    {t('Chrome no longer gives the extension access to {site}, so {site} is not being filtered.', { site: name })}
                  </Notice>
                  <button type="button" className="btn primary" onClick={() => void grant([...SOCIAL_ORIGINS[site].permission])}>
                    {t('Give access again')}
                  </button>
                </div>
              ) : null}
              <ul className="plain-list small muted">
                {text.notes.map((note) => (
                  <li key={note}>{note}</li>
                ))}
                <li>{t('Captions and thumbnails are checked on this device. They are never sent to Claude, even if you turned Claude on.')}</li>
                <li>{t('{site} changes its pages often. If something slips through or everything is hidden, reload the tab.', { site: name })}</li>
              </ul>
            </Section>
          );
        })}

        <Section
          title={t('Other websites')}
          description={t(
            'On these websites every video is hidden. Embedded YouTube videos are checked and shown if they are approved; videos from other players cannot be checked, so they stay hidden.',
          )}
        >
          <form className="add-channel" onSubmit={(e) => void addSite(e)}>
            <div className="field grow">
              <label className="field-label" htmlFor="add-site">
                {t('Website')}
              </label>
              <input
                id="add-site"
                className="input"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="example.com"
                autoComplete="off"
                spellCheck={false}
              />
            </div>
            <button type="submit" className="btn primary" disabled={busy || !input.trim()}>
              <Icon name="plus" /> {t('Add website')}
            </button>
          </form>

          {custom.length === 0 ? (
            <p className="muted">{t('No websites yet.')}</p>
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">{t('Website')}</th>
                  <th scope="col">{t('Status')}</th>
                  <th scope="col">
                    <span className="visually-hidden">{t('Actions')}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {custom.map((host) => (
                  <tr key={host}>
                    <td>
                      <div className="strong">{host}</div>
                      <div className="small muted">{t('and its subdomains')}</div>
                    </td>
                    <td>
                      <Status on={settings.enabled} granted={access[host]} />
                    </td>
                    <td className="row-actions">
                      {access[host] === false ? (
                        <button type="button" className="btn small" onClick={() => void grant(siteOrigins(host))}>
                          {t('Give access')}
                        </button>
                      ) : null}
                      <button type="button" className="btn small danger" onClick={() => void removeSite(host)}>
                        {t('Remove')}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Section>
      </div>
    </>
  );
}
