import { useEffect, useState, type JSX } from 'react';
import { msg, t } from '../../i18n';
import { sendRequest, type ImageModelStatus } from '../../shared/messages';
import { defaultSettings } from '../../shared/settings';
import type { RestrictedMode, ShortsMode, Strictness } from '../../shared/types';
import { errorMessage } from '../../shared/utils/async';
import { Notice, Segmented, ToggleRow } from '../../ui/components';
import { PageHeader, Section, type PageProps } from './shared';

export const STRICTNESS_OPTIONS = [
  { value: 'standard', label: msg('Standard') },
  { value: 'strict', label: msg('Strict') },
  { value: 'maximum', label: msg('Maximum') },
] as const satisfies readonly { value: Strictness; label: string }[];

const STRICTNESS_HELP: Readonly<Record<Strictness, string>> = {
  standard: msg('Shows videos that fairly clearly match an approved category. Fewer false alarms.'),
  strict: msg('Recommended. Needs a clear category match and hides anything with even moderate risk signals.'),
  maximum: msg('Shows only videos that match very clearly; the smallest hint of unsuitable content hides a video.'),
};

export const SHORTS_OPTIONS = [
  { value: 'approved-only', label: msg('Approved only') },
  { value: 'block-all', label: msg('Block all') },
] as const satisfies readonly { value: ShortsMode; label: string }[];

export const RESTRICTED_OPTIONS = [
  { value: 'strict', label: msg('Strict') },
  { value: 'moderate', label: msg('Moderate') },
  { value: 'off', label: msg('Off') },
] as const satisfies readonly { value: RestrictedMode; label: string }[];

const RESTRICTED_HELP: Readonly<Record<RestrictedMode, string>> = {
  strict: msg(
    'Recommended. YouTube leaves out videos it has marked as mature, and hides comments. Your approved categories still decide what is shown.',
  ),
  moderate: msg('YouTube leaves out fewer videos than in Strict. Your approved categories still decide what is shown.'),
  off: msg('YouTube shows everything it normally would; only this extension filters.'),
};

/** Options with their labels in the interface language. */
function translated<T extends string>(options: readonly { value: T; label: string }[]): { value: T; label: string }[] {
  return options.map((o) => ({ value: o.value, label: t(o.label) }));
}

function describeModel(status: ImageModelStatus | null): string {
  if (!status) return t('Checking…');
  switch (status.state) {
    case 'not-loaded':
      return t('Starts when the first video needs it.');
    case 'loading':
      return t('Starting…');
    case 'failed':
      return t('Could not start ({error}). Videos that need this check stay hidden; turn the image model off if this keeps happening.', {
        error: status.error ?? t('unknown error'),
      });
    case 'ready': {
      const gpu = status.backend === 'webgl';
      if (status.averageMs === null) return gpu ? t('Ready, on the graphics processor.') : t('Ready, on the main processor (slower).');
      return gpu
        ? t('Ready, on the graphics processor: about {ms} ms per thumbnail.', { ms: status.averageMs })
        : t('Ready, on the main processor (slower): about {ms} ms per thumbnail.', { ms: status.averageMs });
    }
  }
}

/** The image-model switch, with the model's state and a test button while it is on. */
function ImageModelControls({ settings, update }: Pick<PageProps, 'settings' | 'update'>): JSX.Element {
  const [status, setStatus] = useState<ImageModelStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const active = settings.thumbnailAnalysis && settings.imageModel;

  useEffect(() => {
    if (!active) return;
    let alive = true;
    sendRequest({ type: 'image-model-status' }).then(
      (next) => {
        if (alive) setStatus(next);
      },
      (e: unknown) => {
        if (alive) setError(errorMessage(e));
      },
    );
    return () => {
      alive = false;
    };
  }, [active]);

  const test = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    setStatus((s) => (s ? { ...s, state: 'loading' } : s));
    try {
      setStatus(await sendRequest({ type: 'image-model-test' }));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <ToggleRow
        label={t('Use the image model')}
        description={
          settings.thumbnailAnalysis
            ? t(
                'A picture-recognition model that comes with the extension looks at each thumbnail and hides explicit or racy ones. It runs on this device; no picture is uploaded.',
              )
            : t('Needs “Check thumbnails” to be on.')
        }
        checked={active}
        disabled={!settings.thumbnailAnalysis}
        onChange={(next) => void update((s) => ({ ...s, imageModel: next }))}
      />
      {active ? (
        <div className="model-status">
          <p className="status-line" aria-live="polite">
            <span className="strong">{t('Status:')} </span>
            {describeModel(status)}
          </p>
          <button type="button" className="btn" disabled={busy} onClick={() => void test()}>
            {busy ? t('Testing…') : t('Test the image model')}
          </button>
        </div>
      ) : null}
      {error ? <Notice tone="error">{error}</Notice> : null}
    </>
  );
}

export const RESTRICTION_CHECK_URL = 'https://www.youtube.com/check_content_restrictions';

export function Filtering({ settings, update }: PageProps): JSX.Element {
  const [message, setMessage] = useState<{ tone: 'info' | 'error'; text: string } | null>(null);

  const recheck = async (): Promise<void> => {
    if (await update((s) => ({ ...s, cacheEpoch: s.cacheEpoch + 1 }))) {
      setMessage({ tone: 'info', text: t('Every video will be checked again the next time it appears.') });
    }
  };

  const resetStats = async (): Promise<void> => {
    if (!window.confirm(t('Reset all statistics to zero?'))) return;
    try {
      await sendRequest({ type: 'reset-stats' });
      setMessage({ tone: 'info', text: t('Statistics reset.') });
    } catch (e) {
      setMessage({ tone: 'error', text: errorMessage(e) });
    }
  };

  const resetSettings = async (): Promise<void> => {
    if (!window.confirm(t('Reset all settings, channel lists and keyword rules to their defaults?'))) return;
    // The interface language is a preference, not a filter setting: keep it.
    if (await update((s) => ({ ...defaultSettings(), uiLanguage: s.uiLanguage }))) {
      setMessage({ tone: 'info', text: t('Settings reset to defaults.') });
    }
  };

  return (
    <>
      <PageHeader title={t('Filtering')} description={t('How strict the filter is and what it treats as unsuitable.')} />
      <div className="stack">
        {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}

        <Section title={t('Strictness')} description={t(STRICTNESS_HELP[settings.strictness])}>
          <Segmented
            label={t('Strictness')}
            value={settings.strictness}
            options={translated(STRICTNESS_OPTIONS)}
            onChange={(next) => void update((s) => ({ ...s, strictness: next }))}
          />
        </Section>

        <Section title={t('Content checks')}>
          <ToggleRow
            label={t('Hide music videos')}
            description={
              settings.categories.music
                ? t(
                    'Off because the Music category is approved. Turn Music off on the Categories page to hide music again; dance and suggestive videos stay hidden either way.',
                  )
                : t('Music videos and songs are hidden. Nursery rhymes, nasheeds and educational songs are judged more leniently.')
            }
            checked={settings.blockMusic && !settings.categories.music}
            disabled={settings.categories.music}
            onChange={(next) => void update((s) => ({ ...s, blockMusic: next }))}
          />
          <ToggleRow
            label={t('Hide dance videos')}
            description={t('Dance challenges, choreography and twerking are hidden.')}
            checked={settings.blockDance}
            onChange={(next) => void update((s) => ({ ...s, blockDance: next }))}
          />
          <ToggleRow
            label={t('Check thumbnails')}
            description={t('Looks for revealing thumbnails before showing a video. Thumbnails are analysed on this device and never stored.')}
            checked={settings.thumbnailAnalysis}
            onChange={(next) => void update((s) => ({ ...s, thumbnailAnalysis: next }))}
          />
          <ImageModelControls settings={settings} update={update} />
        </Section>

        <Section
          title={t('Shorts')}
          description={
            settings.shortsMode === 'block-all'
              ? t('All Shorts are hidden, including the Shorts tab and player.')
              : t('Shorts are shown only when they pass the same checks as regular videos.')
          }
        >
          <Segmented
            label={t('Shorts')}
            value={settings.shortsMode}
            options={translated(SHORTS_OPTIONS)}
            onChange={(next) => void update((s) => ({ ...s, shortsMode: next }))}
          />
        </Section>

        <Section title={t('YouTube Restricted Mode')} description={t(RESTRICTED_HELP[settings.restrictedMode])}>
          <Segmented
            label={t('YouTube Restricted Mode')}
            value={settings.restrictedMode}
            options={translated(RESTRICTED_OPTIONS)}
            onChange={(next) => void update((s) => ({ ...s, restrictedMode: next }))}
          />
          <p className="small muted">
            {t(
              "The extension asks YouTube for Restricted Mode on every request, so it cannot be turned off in YouTube's own menu. It applies while filtering is on, signed in or not.",
            )}{' '}
            <a href={RESTRICTION_CHECK_URL} target="_blank" rel="noreferrer">
              {t('Check what YouTube applies')}
            </a>
          </p>
        </Section>

        <Section title={t('Maintenance')}>
          <div className="button-row">
            <button type="button" className="btn" onClick={() => void recheck()}>
              {t('Re-check all videos')}
            </button>
            <button type="button" className="btn" onClick={() => void resetStats()}>
              {t('Reset statistics')}
            </button>
            <button type="button" className="btn danger" onClick={() => void resetSettings()}>
              {t('Reset all settings')}
            </button>
          </div>
        </Section>
      </div>
    </>
  );
}
