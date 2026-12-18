/**
 * Setup wizard: who uses this browser, which channel packs, then a review before anything is
 * saved. Opens after install and from the Overview page; like every settings page it sits
 * behind the parent PIN.
 */
import { useState, type JSX } from 'react';
import { categoryName, formatNumber, language, t } from '../../i18n';
import { CHANNEL_PACKS, findPack, type ChannelPackId } from '../../rules/channel-packs';
import { PRESETS, applyPreset, findPreset, suggestedPacks, type PresetId } from '../../rules/presets';
import { enabledCategoryIds } from '../../shared/settings';
import { Notice, ToggleRow } from '../../ui/components';
import { Icon } from '../../ui/icons';
import { useLock } from '../../ui/lock';
import { RESTRICTED_OPTIONS, SHORTS_OPTIONS, STRICTNESS_OPTIONS } from './Filtering';
import { PageHeader, Section, type PageProps } from './shared';

type Step = 'who' | 'packs' | 'review' | 'done';
const STEPS = ['who', 'packs', 'review'] as const;

function optionLabel<T extends string>(options: readonly { value: T; label: string }[], value: T): string {
  const label = options.find((o) => o.value === value)?.label;
  return label ? t(label) : value;
}

export function Setup({ settings, update, navigate }: PageProps): JSX.Element {
  const lock = useLock();
  const [step, setStep] = useState<Step>('who');
  const [presetId, setPresetId] = useState<PresetId>('young-child');
  const [islamic, setIslamic] = useState(settings.categories.islamic);
  const [packs, setPacks] = useState<ReadonlySet<ChannelPackId>>(
    () => new Set(suggestedPacks(findPreset('young-child'), settings.categories.islamic, language())),
  );
  const [saving, setSaving] = useState(false);

  const preset = findPreset(presetId);
  // Picking a profile or the Islamic option resets the ticked packs to its suggestions.
  const choose = (id: PresetId, withIslamic: boolean): void => {
    setPresetId(id);
    setIslamic(withIslamic);
    setPacks(new Set(suggestedPacks(findPreset(id), withIslamic, language())));
  };
  const togglePack = (id: ChannelPackId, on: boolean): void => {
    const next = new Set(packs);
    if (on) next.add(id);
    else next.delete(id);
    setPacks(next);
  };

  const preview = applyPreset(settings, preset, { islamic, packs: [...packs] });
  const newChannels = preview.packs.reduce((sum, p) => sum + p.result.added, 0);
  const index = STEPS.findIndex((s) => s === step);

  const apply = async (): Promise<void> => {
    setSaving(true);
    const ok = await update((s) => applyPreset(s, preset, { islamic, packs: [...packs] }).settings);
    setSaving(false);
    if (ok) setStep('done');
  };

  const skip = (): void => {
    void update((s) => ({ ...s, setupDone: true })).then((ok) => {
      if (ok) navigate('overview');
    });
  };

  const hasPin = lock.status?.hasPin === true;

  return (
    <>
      <PageHeader
        title={t('Quick setup')}
        description={t('Three short steps to set up filtering for the person who uses this browser. Nothing is saved until the last step.')}
        actions={
          step === 'done' ? null : (
            <button type="button" className="btn" onClick={skip}>
              {t('Skip setup')}
            </button>
          )
        }
      />
      <div className="stack">
        {index >= 0 ? (
          <ol className="wizard-steps" aria-label={t('Steps')}>
            {[t('Who uses this browser?'), t('Channel packs'), t('Review')].map((label, i) => (
              <li key={label} aria-current={i === index ? 'step' : undefined} className={i < index ? 'done' : undefined}>
                <span className="wizard-step-number">{i < index ? <Icon name="check" /> : formatNumber(i + 1)}</span>
                {label}
              </li>
            ))}
          </ol>
        ) : null}

        {step === 'who' ? (
          <Section title={t('Who uses this browser?')} description={t('Pick the closest match. You can change every setting afterwards.')}>
            <fieldset className="choices">
              <legend className="visually-hidden">{t('Who uses this browser?')}</legend>
              {PRESETS.map((p) => (
                <label key={p.id} className={p.id === presetId ? 'choice selected' : 'choice'}>
                  <input type="radio" name="preset" value={p.id} checked={p.id === presetId} onChange={() => choose(p.id, islamic)} />
                  <span className="choice-text">
                    <span className="choice-title">{t(p.label)}</span>
                    <span className="small muted">{t(p.description)}</span>
                  </span>
                </label>
              ))}
            </fieldset>
            {preset.islamicAlways ? null : (
              <ToggleRow
                label={t('Include Islamic learning')}
                description={t('Lectures, Quran study and Islamic cartoons, with the Islamic learning pack.')}
                checked={islamic}
                onChange={(next) => choose(presetId, next)}
              />
            )}
          </Section>
        ) : null}

        {step === 'packs' ? (
          <Section
            title={t('Channel packs')}
            description={t('The ticked packs are suggested for {profile}. A pack approves well-known channels; their videos are still checked.', {
              profile: t(preset.label),
            })}
          >
            <fieldset className="choices">
              <legend className="visually-hidden">{t('Channel packs')}</legend>
              {CHANNEL_PACKS.map((p) => (
                <label key={p.id} className={packs.has(p.id) ? 'choice selected' : 'choice'}>
                  <input type="checkbox" checked={packs.has(p.id)} onChange={(e) => togglePack(p.id, e.target.checked)} />
                  <span className="choice-text">
                    <span className="choice-title">
                      {t(p.label)} <span className="small muted">· {t('{n} channels', { n: p.channels.length })}</span>
                    </span>
                    <span className="small muted">{t(p.description)}</span>
                  </span>
                </label>
              ))}
            </fieldset>
          </Section>
        ) : null}

        {step === 'review' ? (
          <Section title={t('Review')} description={t('Nothing changes until you press Apply.')}>
            <dl className="summary">
              <dt>{t('Profile')}</dt>
              <dd>{t(preset.label)}</dd>
              <dt>{t('Categories shown')}</dt>
              <dd>{enabledCategoryIds(preview.settings).map(categoryName).join(', ')}</dd>
              <dt>{t('Strictness')}</dt>
              <dd>{optionLabel(STRICTNESS_OPTIONS, preset.strictness)}</dd>
              <dt>{t('Shorts')}</dt>
              <dd>{optionLabel(SHORTS_OPTIONS, preset.shortsMode)}</dd>
              <dt>{t('YouTube Restricted Mode')}</dt>
              <dd>{optionLabel(RESTRICTED_OPTIONS, preset.restrictedMode)}</dd>
              <dt>{t('Music and dance videos')}</dt>
              <dd>{t('Hidden')}</dd>
              <dt>{t('Channel packs')}</dt>
              <dd>{packs.size === 0 ? t('None') : [...packs].map((id) => t(findPack(id).label)).join(', ')}</dd>
              <dt>{t('Newly approved channels')}</dt>
              <dd>{formatNumber(newChannels)}</dd>
            </dl>
            <p className="small muted">
              {t('Your blocked channels, keyword rules, websites, PIN and history stay as they are. Channels you approved before stay approved.')}
            </p>
          </Section>
        ) : null}

        {step === 'done' ? (
          <Section title={t('Setup is complete')}>
            <div className="stack">
              <p>{t('YouTube tabs that are already open use the new settings straight away.')}</p>
              {hasPin ? null : (
                <Notice>{t('Set a parent PIN next, so a child cannot change these settings or turn filtering off.')}</Notice>
              )}
              <div className="button-row">
                {hasPin ? null : (
                  <button type="button" className="btn primary" onClick={() => navigate('protection')}>
                    <Icon name="key" /> {t('Set a parent PIN')}
                  </button>
                )}
                <a className="btn" href="https://www.youtube.com/" target="_blank" rel="noreferrer">
                  <Icon name="external" /> {t('Open YouTube')}
                </a>
                <button type="button" className="btn" onClick={() => navigate('overview')}>
                  {t('Go to the overview')}
                </button>
              </div>
            </div>
          </Section>
        ) : null}

        {index >= 0 ? (
          <div className="button-row wizard-nav">
            {index > 0 ? (
              <button type="button" className="btn" onClick={() => setStep(STEPS[index - 1] ?? 'who')}>
                {t('Back')}
              </button>
            ) : null}
            {step === 'review' ? (
              <button type="button" className="btn primary" disabled={saving} onClick={() => void apply()}>
                <Icon name="check" /> {t('Apply')}
              </button>
            ) : (
              <button type="button" className="btn primary" onClick={() => setStep(STEPS[index + 1] ?? 'review')}>
                {t('Next')}
              </button>
            )}
          </div>
        ) : null}
      </div>
    </>
  );
}
