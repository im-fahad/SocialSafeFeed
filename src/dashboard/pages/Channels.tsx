/**
 * Approved and blocked channel lists. Approval adds a category signal only: every video from
 * an approved channel still goes through the full safety checks.
 */
import { useState, type SubmitEvent, type JSX } from 'react';
import { categoryName, locale, t } from '../../i18n';
import { isApprovableCategory, type ApprovableCategoryId } from '../../rules/categories';
import {
  CHANNEL_PACKS,
  PACKS_VERIFIED_ON,
  addPack,
  packCategories,
  packProgress,
  removePack,
  type AddPackResult,
  type ChannelPack,
} from '../../rules/channel-packs';
import { channelKey, channelMatches, parseChannelInput } from '../../rules/channel-identity';
import { LIMITS } from '../../shared/constants';
import type { ApprovedChannel, BlockedChannel, ChannelRef, Settings } from '../../shared/types';
import { CategoryOptions, Notice } from '../../ui/components';
import { Icon } from '../../ui/icons';
import { PageHeader, Section, type PageProps } from './shared';

type ListKind = 'approved' | 'blocked';

function describeIdentity(c: Pick<ChannelRef, 'handle' | 'id'>): string {
  if (c.handle) return c.handle;
  if (c.id) return c.id;
  return t('Matched by name only');
}

export function approveChannel(settings: Settings, ref: ChannelRef, category: ApprovableCategoryId, now = Date.now()): Settings {
  const key = channelKey(ref);
  const entry: ApprovedChannel = { key, name: ref.name, handle: ref.handle, id: ref.id, category, addedAt: now };
  return {
    ...settings,
    channels: {
      approved: [...settings.channels.approved.filter((c) => c.key !== key), entry],
      blocked: settings.channels.blocked.filter((c) => c.key !== key),
    },
  };
}

export function blockChannel(settings: Settings, ref: ChannelRef, now = Date.now()): Settings {
  const key = channelKey(ref);
  const entry: BlockedChannel = { key, name: ref.name, handle: ref.handle, id: ref.id, addedAt: now };
  return {
    ...settings,
    channels: {
      approved: settings.channels.approved.filter((c) => c.key !== key),
      blocked: [...settings.channels.blocked.filter((c) => c.key !== key), entry],
    },
  };
}

function ChannelLookup({ settings }: { settings: Settings }): JSX.Element {
  const [query, setQuery] = useState('');
  const ref = query.trim() ? parseChannelInput(query) : null;
  let status: string | null = null;
  if (ref) {
    const blocked = settings.channels.blocked.find((c) => channelMatches(c, ref));
    const approved = settings.channels.approved.find((c) => channelMatches(c, ref));
    if (blocked) status = t('Blocked — every video from {name} is hidden.', { name: blocked.name });
    else if (approved) {
      status = t('Approved for {category} — its videos are still checked for unsafe content.', {
        category: categoryName(approved.category),
      });
    } else status = t('Not on either list — its videos are judged on their own content.');
  } else if (query.trim()) {
    status = t('Enter a channel link, @handle, channel id or name.');
  }
  return (
    <div className="field">
      <label className="field-label" htmlFor="lookup">
        {t('Check a channel')}
      </label>
      <input
        id="lookup"
        className="input"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={t('youtube.com/@channel, @handle or name')}
        autoComplete="off"
      />
      {status ? <div className="small muted" aria-live="polite">{status}</div> : null}
    </div>
  );
}

/** " · Science & curiosity pack" for an approved entry a channel pack added. */
function packNote(c: ApprovedChannel | BlockedChannel): string {
  if (!('pack' in c)) return '';
  const pack = CHANNEL_PACKS.find((p) => p.id === c.pack);
  return pack ? ` · ${t('{pack} pack', { pack: t(pack.label) })}` : '';
}

function describeAdd(r: AddPackResult): string {
  return [
    r.added === 1 ? t('1 channel approved.') : t('{n} channels approved.', { n: r.added }),
    r.turnedOn.length > 0 ? t('Turned on: {list}.', { list: r.turnedOn.map(categoryName).join(', ') }) : '',
    r.alreadyApproved > 0 ? t('{n} were already approved.', { n: r.alreadyApproved }) : '',
    r.skippedBlocked > 0 ? t('{n} skipped because you blocked them.', { n: r.skippedBlocked }) : '',
    r.skippedFull > 0 ? t('{n} not added because the list is full.', { n: r.skippedFull }) : '',
  ]
    .filter(Boolean)
    .join(' ');
}

/** Approve a ready-made, verified set of channels in one step (src/rules/channel-packs.ts). */
function ChannelPacks({ settings, update }: Pick<PageProps, 'settings' | 'update'>): JSX.Element {
  const [message, setMessage] = useState<{ pack: string; tone: 'info' | 'error'; text: string } | null>(null);

  const add = async (pack: ChannelPack): Promise<void> => {
    const box: { result?: AddPackResult } = {};
    const ok = await update((s) => {
      const r = addPack(s, pack);
      box.result = r;
      return r.settings;
    });
    if (!ok || !box.result) return;
    setMessage({ pack: pack.id, tone: box.result.added === 0 ? 'error' : 'info', text: describeAdd(box.result) });
  };

  const remove = async (pack: ChannelPack): Promise<void> => {
    const ok = await update((s) => removePack(s, pack));
    if (ok) setMessage({ pack: pack.id, tone: 'info', text: t('Removed the channels this pack added. Categories were left on.') });
  };

  const checked = new Date(`${PACKS_VERIFIED_ON}T12:00:00`).toLocaleDateString(locale(), { dateStyle: 'long' });

  return (
    <>
      <ul className="packs">
        {CHANNEL_PACKS.map((pack) => {
          const { approved, total } = packProgress(settings, pack);
          const tagged = settings.channels.approved.filter((a) => a.pack === pack.id).length;
          return (
            <li key={pack.id} className="pack">
              <div className="pack-head">
                <h3 className="pack-title">{t(pack.label)}</h3>
                <span className="small muted">{t('{on} of {all} approved.', { on: approved, all: total })}</span>
              </div>
              <p className="small">{t(pack.description)}</p>
              <div className="small muted">
                {t('Categories: {list}', { list: packCategories(pack).map(categoryName).join(', ') })}
              </div>
              <details className="details small">
                <summary>{t('Channels in this pack')}</summary>
                <ul className="pack-channels">
                  {pack.channels.map((c) => {
                    const blocked = settings.channels.blocked.some((b) => channelMatches(b, c));
                    const on = !blocked && settings.channels.approved.some((a) => channelMatches(a, c));
                    return (
                      <li key={c.id}>
                        <span className="pack-channel-mark">{on ? <Icon name="check" label={t('Approved')} /> : null}</span>
                        <span>
                          <span className="pack-channel-name">{c.name}</span> <span className="muted">{c.handle}</span>
                          {blocked ? <span className="badge">{t('Blocked')}</span> : null}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </details>
              <div className="pack-actions">
                {approved < total ? (
                  <button type="button" className="btn small primary" onClick={() => void add(pack)}>
                    <Icon name="plus" /> {approved === 0 ? t('Add pack') : t('Add the rest')}
                  </button>
                ) : (
                  <span className="small muted">
                    <Icon name="check" /> {t('All approved')}
                  </span>
                )}
                {tagged > 0 ? (
                  <button type="button" className="btn small" onClick={() => void remove(pack)}>
                    {t('Remove pack')}
                  </button>
                ) : null}
              </div>
              {message?.pack === pack.id ? <Notice tone={message.tone}>{message.text}</Notice> : null}
            </li>
          );
        })}
      </ul>
      <p className="small muted">
        {t(
          'Each channel was checked on YouTube on {date}: it has YouTube’s verified badge, and it is matched by its @handle and channel id, so a look-alike channel with the same name does not count. Videos from these channels still go through every safety check, and a channel you blocked stays blocked.',
          { date: checked },
        )}
      </p>
    </>
  );
}

function AddChannelForm({ kind, settings, update }: { kind: ListKind } & Pick<PageProps, 'settings' | 'update'>): JSX.Element {
  const [input, setInput] = useState('');
  const [category, setCategory] = useState<ApprovableCategoryId>('education');
  const [message, setMessage] = useState<{ tone: 'info' | 'error'; text: string } | null>(null);
  const list = kind === 'approved' ? settings.channels.approved : settings.channels.blocked;

  const submit = async (event: SubmitEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    const ref = parseChannelInput(input);
    if (!ref) {
      setMessage({ tone: 'error', text: t('Enter a youtube.com channel link, an @handle, a channel id (UC…) or a channel name.') });
      return;
    }
    if (list.length >= LIMITS.channelsPerList) {
      setMessage({ tone: 'error', text: t('The list is full ({n} channels).', { n: LIMITS.channelsPerList }) });
      return;
    }
    const other = kind === 'approved' ? settings.channels.blocked : settings.channels.approved;
    const moved = other.some((c) => c.key === channelKey(ref));
    const ok = await update((s) => (kind === 'approved' ? approveChannel(s, ref, category) : blockChannel(s, ref)));
    if (!ok) return;
    setInput('');
    const nameOnly = !ref.handle && !ref.id;
    setMessage({
      tone: 'info',
      text: [
        kind === 'approved' ? t('{name} approved.', { name: ref.name }) : t('{name} blocked.', { name: ref.name }),
        moved ? (kind === 'approved' ? t('It was removed from the blocked list.') : t('It was removed from the approved list.')) : '',
        nameOnly ? t('Matching by display name only; a link or @handle is more precise.') : '',
      ]
        .filter(Boolean)
        .join(' '),
    });
  };

  return (
    <form className="add-channel" onSubmit={(e) => void submit(e)}>
      <div className="field grow">
        <label className="field-label" htmlFor={`add-${kind}`}>
          {t('Channel')}
        </label>
        <input
          id={`add-${kind}`}
          className="input"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={t('youtube.com/@channel, @handle, UC… id or name')}
          autoComplete="off"
        />
      </div>
      {kind === 'approved' ? (
        <div className="field">
          <label className="field-label" htmlFor="add-category">
            {t('Category')}
          </label>
          <select
            id="add-category"
            className="select"
            value={category}
            onChange={(e) => {
              if (isApprovableCategory(e.target.value)) setCategory(e.target.value);
            }}
          >
            <CategoryOptions />
          </select>
        </div>
      ) : null}
      <button type="submit" className="btn primary" disabled={!input.trim()}>
        <Icon name="plus" /> {kind === 'approved' ? t('Approve') : t('Block')}
      </button>
      {message ? (
        <div className="full-row">
          <Notice tone={message.tone}>{message.text}</Notice>
        </div>
      ) : null}
    </form>
  );
}

export function Channels({ kind, settings, update, navigate }: PageProps & { kind: ListKind }): JSX.Element {
  const approved = kind === 'approved';
  const list: (ApprovedChannel | BlockedChannel)[] = [...(approved ? settings.channels.approved : settings.channels.blocked)].sort(
    (a, b) => b.addedAt - a.addedAt,
  );

  const remove = (key: string): void =>
    void update((s) => ({
      ...s,
      channels: approved
        ? { ...s.channels, approved: s.channels.approved.filter((c) => c.key !== key) }
        : { ...s.channels, blocked: s.channels.blocked.filter((c) => c.key !== key) },
    }));

  const setCategory = (key: string, category: ApprovableCategoryId): void =>
    void update((s) => ({
      ...s,
      channels: { ...s.channels, approved: s.channels.approved.map((c) => (c.key === key ? { ...c, category } : c)) },
    }));

  return (
    <>
      <PageHeader
        title={approved ? t('Approved channels') : t('Blocked channels')}
        description={
          approved
            ? t(
                'Approving a channel tells the filter what its videos are usually about. It never skips the safety checks: an unsuitable video from an approved channel is still hidden.',
              )
            : t('Every video from a blocked channel is hidden, whatever its category.')
        }
      />
      <div className="stack">
        <Section title={approved ? t('Approve a channel') : t('Block a channel')}>
          <AddChannelForm kind={kind} settings={settings} update={update} />
        </Section>

        {approved ? (
          <Section
            title={t('Channel packs')}
            description={t('Approve a set of well-known channels in one step. You can remove a pack, or any channel in it, later.')}
          >
            <ChannelPacks settings={settings} update={update} />
          </Section>
        ) : null}

        <Section title={list.length === 1 ? t('1 channel') : t('{n} channels', { n: list.length })}>
          {list.length === 0 ? (
            <p className="muted">
              {approved
                ? t('No approved channels yet. You can also approve a channel from the filtering history.')
                : t('No blocked channels.')}
            </p>
          ) : (
            <table className="data-table channels">
              <thead>
                <tr>
                  <th scope="col">{t('Channel')}</th>
                  {approved ? <th scope="col">{t('Category')}</th> : null}
                  <th scope="col">
                    <span className="visually-hidden">{t('Actions')}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {list.map((c) => (
                  <tr key={c.key}>
                    <td>
                      <div className="strong">{c.name}</div>
                      <div className="small muted">
                        {describeIdentity(c)}
                        {packNote(c)}
                      </div>
                    </td>
                    {approved && 'category' in c ? (
                      <td>
                        <select
                          className="select"
                          aria-label={t('Category for {name}', { name: c.name })}
                          value={c.category}
                          onChange={(e) => {
                            if (isApprovableCategory(e.target.value)) setCategory(c.key, e.target.value);
                          }}
                        >
                          <CategoryOptions />
                        </select>
                      </td>
                    ) : null}
                    <td className="row-actions">
                      <button
                        type="button"
                        className="btn small"
                        onClick={() => navigate(`history?q=${encodeURIComponent(c.name)}`)}
                      >
                        {t('Videos')}
                      </button>
                      <button type="button" className="btn small danger" onClick={() => remove(c.key)}>
                        {t('Remove')}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Section>

        <Section title={t('Channel status')}>
          <ChannelLookup settings={settings} />
        </Section>
      </div>
    </>
  );
}
