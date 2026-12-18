/**
 * Profiles: one set of rules and time limits per child, for children who share this Chrome
 * profile. Changes go through the service worker, which asks for the parent PIN like every
 * other change.
 */
import { useId, useState, type JSX } from 'react';
import { t } from '../../i18n';
import { sendRequest } from '../../shared/messages';
import { MAX_PROFILES, PROFILE_NAME_MAX, profileLabel, type ProfileStart, type StoredProfile } from '../../shared/profiles';
import { errorMessage } from '../../shared/utils/async';
import { Notice } from '../../ui/components';
import { useProfiles } from '../../ui/hooks';
import { PageHeader, Section, type PageProps } from './shared';

const START_OPTIONS: readonly { value: ProfileStart; title: () => string; description: () => string }[] = [
  {
    value: 'copy',
    title: () => t('Copy the current profile'),
    description: () => t('Same categories, channels, keyword rules and time limits, to adjust afterwards.'),
  },
  {
    value: 'fresh',
    title: () => t('Start fresh'),
    description: () => t('The strict defaults. Quick setup opens when you switch to it.'),
  },
];

function ProfileRow({
  profile,
  active,
  busy,
  run,
}: {
  profile: StoredProfile;
  active: boolean;
  busy: boolean;
  run: (work: () => Promise<unknown>, done?: string) => Promise<boolean>;
}): JSX.Element {
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(profile.name);
  const inputId = useId();
  const label = profileLabel(profile);

  if (renaming) {
    return (
      <tr>
        <td colSpan={2}>
          <form
            className="inline-row"
            onSubmit={(e) => {
              e.preventDefault();
              void run(() => sendRequest({ type: 'profile-rename', id: profile.id, name }), t('Profile renamed.')).then((ok) => {
                if (ok) setRenaming(false);
              });
            }}
          >
            <label className="visually-hidden" htmlFor={inputId}>
              {t('New name for {name}', { name: label })}
            </label>
            <input id={inputId} className="input" value={name} maxLength={PROFILE_NAME_MAX} autoFocus onChange={(e) => setName(e.target.value)} />
            <button type="submit" className="btn primary small" disabled={busy}>
              {t('Save')}
            </button>
            <button type="button" className="btn small" onClick={() => setRenaming(false)}>
              {t('Cancel')}
            </button>
          </form>
        </td>
      </tr>
    );
  }

  return (
    <tr>
      <td>
        <span className="strong">{label}</span> {active ? <span className="badge">{t('In use')}</span> : null}
      </td>
      <td className="row-actions">
        <div className="button-row end">
          {active ? null : (
            <button
              type="button"
              className="btn small primary"
              disabled={busy}
              onClick={() => void run(() => sendRequest({ type: 'profile-switch', id: profile.id }), t('Now using {name}.', { name: label }))}
            >
              {t('Switch to this profile')}
            </button>
          )}
          <button
            type="button"
            className="btn small"
            disabled={busy}
            onClick={() => {
              setName(profile.name);
              setRenaming(true);
            }}
          >
            {t('Rename')}
          </button>
          {active ? null : (
            <button
              type="button"
              className="btn small danger"
              disabled={busy}
              onClick={() => {
                if (window.confirm(t('Delete the profile “{name}”? Its rules and time limits are removed.', { name: label }))) {
                  void run(() => sendRequest({ type: 'profile-delete', id: profile.id }), t('Profile deleted.'));
                }
              }}
            >
              {t('Delete')}
            </button>
          )}
        </div>
      </td>
    </tr>
  );
}

export function Profiles({ navigate }: PageProps): JSX.Element {
  const state = useProfiles();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [start, setStart] = useState<ProfileStart>('copy');
  const nameId = useId();

  const run = async (work: () => Promise<unknown>, message?: string): Promise<boolean> => {
    setBusy(true);
    try {
      await work();
      setError(null);
      setDone(message ?? null);
      return true;
    } catch (e) {
      setError(errorMessage(e));
      setDone(null);
      return false;
    } finally {
      setBusy(false);
    }
  };

  if (!state) return <p className="muted">{t('Loading…')}</p>;
  const full = state.profiles.length >= MAX_PROFILES;
  const active = state.profiles.find((p) => p.id === state.activeId);

  return (
    <>
      <PageHeader
        title={t('Profiles')}
        description={t(
          'For children who share this browser: each profile has its own categories, channels, keyword rules and time limits. Switching needs the parent PIN.',
        )}
        actions={
          <button type="button" className="btn" onClick={() => navigate('report')}>
            {t('Weekly report')}
          </button>
        }
      />

      {error ? <Notice tone="error">{error}</Notice> : null}
      {done ? <Notice>{done}</Notice> : null}

      <Section
        title={t('Profiles')}
        description={active ? t('In use now: {name}. The filter follows this profile’s rules.', { name: profileLabel(active) }) : undefined}
      >
        <table className="data-table">
          <thead>
            <tr>
              <th scope="col">{t('Name')}</th>
              <th scope="col" className="row-actions">
                <span className="visually-hidden">{t('Actions')}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {state.profiles.map((p) => (
              <ProfileRow key={p.id} profile={p} active={p.id === state.activeId} busy={busy} run={run} />
            ))}
          </tbody>
        </table>
      </Section>

      <Section
        title={t('Add a profile')}
        description={full ? t('There can be at most {n} profiles. Delete one to add another.', { n: MAX_PROFILES }) : undefined}
      >
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            void run(() => sendRequest({ type: 'profile-create', name, start }), t('Profile added. Switch to it to change its rules.')).then((ok) => {
              if (ok) setName('');
            });
          }}
        >
          <div className="field">
            <label className="field-label" htmlFor={nameId}>
              {t('Name')}
            </label>
            <input
              id={nameId}
              className="input"
              value={name}
              maxLength={PROFILE_NAME_MAX}
              placeholder={t('For example, a child’s first name')}
              disabled={full}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <fieldset className="choices" disabled={full}>
            <legend className="field-label">{t('Start from')}</legend>
            {START_OPTIONS.map((o) => (
              <label key={o.value} className={o.value === start ? 'choice selected' : 'choice'}>
                <input type="radio" name="profile-start" value={o.value} checked={o.value === start} onChange={() => setStart(o.value)} />
                <span className="choice-text">
                  <span className="choice-title">{o.title()}</span>
                  <span className="small muted">{o.description()}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <div className="button-row">
            <button type="submit" className="btn primary" disabled={busy || full || name.trim() === ''}>
              {t('Add profile')}
            </button>
          </div>
        </form>
      </Section>

      <Section title={t('Shared by every profile')}>
        <ul className="plain-list small">
          <li>{t('The parent PIN and the lock settings.')}</li>
          <li>{t('The interface language, the filtering history and its retention, and the AI review settings.')}</li>
          <li>{t('The websites list. Statistics count every profile together; time used is counted per profile.')}</li>
        </ul>
      </Section>
    </>
  );
}
