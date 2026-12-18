/** Shared, accessible UI primitives. Plain React; all text is rendered as text nodes. */
import { useId, useState, type SubmitEvent, type JSX, type ReactNode } from 'react';
import { t } from '../i18n';
import { CATEGORY_GROUPS, categoriesInGroup } from '../rules/categories';
import type { FinalDecision } from '../shared/types';
import { DECISION_COLOR, DECISION_LABEL, formatCount } from './format';
import { Icon } from './icons';

export function Switch({
  checked,
  onChange,
  label,
  disabled = false,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  disabled?: boolean;
}): JSX.Element {
  return (
    <button
      type="button"
      role="switch"
      className="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
    />
  );
}

export function ToggleRow({
  label,
  description,
  checked,
  onChange,
  disabled = false,
}: {
  label: string;
  description?: ReactNode;
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
}): JSX.Element {
  return (
    <div className="toggle-row">
      <div className="toggle-text">
        <div className="toggle-label">{label}</div>
        {description ? <div className="toggle-desc">{description}</div> : null}
      </div>
      <Switch checked={checked} onChange={onChange} label={label} disabled={disabled} />
    </div>
  );
}

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
  disabled = false,
}: {
  value: T;
  options: readonly SegmentOption<T>[];
  onChange: (next: T) => void;
  label: string;
  disabled?: boolean;
}): JSX.Element {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={option.value === value}
          disabled={disabled}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function StatTile({ label, value, note }: { label: string; value: number; note?: string }): JSX.Element {
  return (
    <div className="card stat-tile">
      <div className="stat-label">{label}</div>
      <div className="stat-value">{formatCount(value)}</div>
      {note ? <div className="stat-note">{note}</div> : null}
    </div>
  );
}

export function DecisionBadge({ decision }: { decision: FinalDecision }): JSX.Element {
  return (
    <span className="badge">
      <span className="badge-dot" style={{ background: DECISION_COLOR[decision] }} aria-hidden="true" />
      {t(DECISION_LABEL[decision])}
    </span>
  );
}

export function Notice({ tone = 'info', children }: { tone?: 'info' | 'error'; children: ReactNode }): JSX.Element {
  return (
    <div className={`notice ${tone === 'error' ? 'error' : ''}`} role={tone === 'error' ? 'alert' : 'note'}>
      <Icon name={tone === 'error' ? 'alert' : 'info'} />
      <div>{children}</div>
    </div>
  );
}

/**
 * Editable list of short strings (keywords). Validation is delegated to `normalize`, which
 * returns the cleaned value or null to reject.
 */
export function TagInput({
  label,
  values,
  onChange,
  normalize,
  placeholder,
  max,
}: {
  label: string;
  values: readonly string[];
  onChange: (next: string[]) => void;
  normalize: (raw: string) => string | null;
  placeholder?: string;
  max: number;
}): JSX.Element {
  const id = useId();
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);

  const add = (event: SubmitEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const items = draft.split(',').map((s) => s.trim()).filter(Boolean);
    if (items.length === 0) return;
    const next = [...values];
    for (const item of items) {
      const clean = normalize(item);
      if (!clean) {
        setError(t('"{item}" is not a usable keyword.', { item }));
        return;
      }
      if (!next.includes(clean)) next.push(clean);
    }
    if (next.length > max) {
      setError(t('At most {max} entries.', { max }));
      return;
    }
    setError(null);
    setDraft('');
    onChange(next);
  };

  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      <form className="tag-input-row" onSubmit={add}>
        <input
          id={id}
          className="input"
          value={draft}
          placeholder={placeholder}
          onChange={(e) => setDraft(e.target.value)}
          maxLength={400}
          autoComplete="off"
          spellCheck={false}
        />
        <button type="submit" className="btn" disabled={!draft.trim()}>
          <Icon name="plus" /> {t('Add')}
        </button>
      </form>
      {error ? (
        <div className="small" role="alert" style={{ color: 'var(--critical-ink)' }}>
          {error}
        </div>
      ) : null}
      {values.length > 0 ? (
        <ul className="tags" aria-label={label} style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          {values.map((value) => (
            <li key={value} className="tag">
              <span>{value}</span>
              <button type="button" aria-label={t('Remove {value}', { value })} onClick={() => onChange(values.filter((v) => v !== value))}>
                <Icon name="x" size={12} />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <div className="small muted">{t('None yet.')}</div>
      )}
    </div>
  );
}

/** Approvable categories as <option>s, grouped by section. */
export function CategoryOptions(): JSX.Element {
  return (
    <>
      {CATEGORY_GROUPS.map((group) => (
        <optgroup key={group.id} label={t(group.label)}>
          {categoriesInGroup(group.id).map((c) => (
            <option key={c.id} value={c.id}>
              {t(c.label)}
            </option>
          ))}
        </optgroup>
      ))}
    </>
  );
}
