import { useState, type JSX } from 'react';
import { sendRequest } from '../../shared/messages';
import { defaultSettings } from '../../shared/settings';
import type { ShortsMode, Strictness } from '../../shared/types';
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
