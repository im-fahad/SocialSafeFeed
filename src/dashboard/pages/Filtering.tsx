import { useState, type JSX } from 'react';
import { sendRequest } from '../../shared/messages';
import { defaultSettings } from '../../shared/settings';
import type { RestrictedMode, ShortsMode, Strictness } from '../../shared/types';
import { errorMessage } from '../../shared/utils/async';
import { Notice, Segmented, ToggleRow } from '../../ui/components';
import { PageHeader, Section, type PageProps } from './shared';

const STRICTNESS_OPTIONS = [
  { value: 'standard', label: 'Standard' },
  { value: 'strict', label: 'Strict' },
  { value: 'maximum', label: 'Maximum' },
] as const satisfies readonly { value: Strictness; label: string }[];

const STRICTNESS_HELP: Readonly<Record<Strictness, string>> = {
  standard: 'Shows videos that fairly clearly match an approved category. Fewer false alarms.',
  strict: 'Recommended. Needs a clear category match and hides anything with even moderate risk signals.',
  maximum: 'Shows only videos that match very clearly; the smallest hint of unsuitable content hides a video.',
};

const SHORTS_OPTIONS = [
  { value: 'approved-only', label: 'Approved only' },
  { value: 'block-all', label: 'Block all' },
] as const satisfies readonly { value: ShortsMode; label: string }[];

const RESTRICTED_OPTIONS = [
  { value: 'strict', label: 'Strict' },
  { value: 'moderate', label: 'Moderate' },
  { value: 'off', label: 'Off' },
] as const satisfies readonly { value: RestrictedMode; label: string }[];

const RESTRICTED_HELP: Readonly<Record<RestrictedMode, string>> = {
  strict: 'Recommended. YouTube leaves out videos it has marked as mature, and hides comments. Your approved categories still decide what is shown.',
  moderate: 'YouTube leaves out fewer videos than in Strict. Your approved categories still decide what is shown.',
  off: 'YouTube shows everything it normally would; only this extension filters.',
};

export const RESTRICTION_CHECK_URL = 'https://www.youtube.com/check_content_restrictions';

export function Filtering({ settings, update }: PageProps): JSX.Element {
  const [message, setMessage] = useState<{ tone: 'info' | 'error'; text: string } | null>(null);

  const recheck = async (): Promise<void> => {
    if (await update((s) => ({ ...s, cacheEpoch: s.cacheEpoch + 1 }))) {
      setMessage({ tone: 'info', text: 'Every video will be checked again the next time it appears.' });
    }
  };

  const resetStats = async (): Promise<void> => {
    if (!window.confirm('Reset all statistics to zero?')) return;
    try {
      await sendRequest({ type: 'reset-stats' });
      setMessage({ tone: 'info', text: 'Statistics reset.' });
    } catch (e) {
      setMessage({ tone: 'error', text: errorMessage(e) });
    }
  };

  const resetSettings = async (): Promise<void> => {
    if (!window.confirm('Reset all settings, channel lists and keyword rules to their defaults?')) return;
    if (await update(() => defaultSettings())) setMessage({ tone: 'info', text: 'Settings reset to defaults.' });
  };

  return (
    <>
      <PageHeader title="Filtering" description="How strict the filter is and what it treats as unsuitable." />
      <div className="stack">
        {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}

        <Section title="Strictness" description={STRICTNESS_HELP[settings.strictness]}>
          <Segmented
            label="Strictness"
            value={settings.strictness}
            options={STRICTNESS_OPTIONS}
            onChange={(next) => void update((s) => ({ ...s, strictness: next }))}
          />
        </Section>

        <Section title="Content checks">
          <ToggleRow
            label="Hide music videos"
            description={
              settings.categories.music
                ? 'Off because the Music category is approved. Turn Music off on the Categories page to hide music again; dance and suggestive videos stay hidden either way.'
                : 'Music videos and songs are hidden. Nursery rhymes, nasheeds and educational songs are judged more leniently.'
            }
            checked={settings.blockMusic && !settings.categories.music}
            disabled={settings.categories.music}
            onChange={(next) => void update((s) => ({ ...s, blockMusic: next }))}
          />
          <ToggleRow
            label="Hide dance videos"
            description="Dance challenges, choreography and twerking are hidden."
            checked={settings.blockDance}
            onChange={(next) => void update((s) => ({ ...s, blockDance: next }))}
          />
          <ToggleRow
            label="Check thumbnails"
            description="Looks for revealing thumbnails before showing a video. Thumbnails are analysed on this device and never stored."
            checked={settings.thumbnailAnalysis}
            onChange={(next) => void update((s) => ({ ...s, thumbnailAnalysis: next }))}
          />
        </Section>

        <Section
          title="Shorts"
          description={
            settings.shortsMode === 'block-all'
              ? 'All Shorts are hidden, including the Shorts tab and player.'
              : 'Shorts are shown only when they pass the same checks as regular videos.'
          }
        >
          <Segmented
            label="Shorts"
            value={settings.shortsMode}
            options={SHORTS_OPTIONS}
            onChange={(next) => void update((s) => ({ ...s, shortsMode: next }))}
          />
        </Section>

        <Section title="YouTube Restricted Mode" description={RESTRICTED_HELP[settings.restrictedMode]}>
          <Segmented
            label="YouTube Restricted Mode"
            value={settings.restrictedMode}
            options={RESTRICTED_OPTIONS}
            onChange={(next) => void update((s) => ({ ...s, restrictedMode: next }))}
          />
          <p className="small muted">
            The extension asks YouTube for Restricted Mode on every request, so it cannot be turned off in YouTube's own menu. It applies while
            filtering is on, signed in or not.{' '}
            <a href={RESTRICTION_CHECK_URL} target="_blank" rel="noreferrer">
              Check what YouTube applies
            </a>
            .
          </p>
        </Section>

        <Section title="Maintenance">
          <div className="button-row">
            <button type="button" className="btn" onClick={() => void recheck()}>
              Re-check all videos
            </button>
            <button type="button" className="btn" onClick={() => void resetStats()}>
              Reset statistics
            </button>
            <button type="button" className="btn danger" onClick={() => void resetSettings()}>
              Reset all settings
            </button>
          </div>
        </Section>
      </div>
    </>
  );
}
