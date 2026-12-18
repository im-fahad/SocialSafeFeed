/**
 * Ranked horizontal bars: how many scanned videos fell in each category. One series, one
 * hue; the count sits at the bar's tip, the share appears on hover and is part of each
 * row's accessible text.
 */
import { useState, type JSX } from 'react';
import { t } from '../../i18n';
import { categoryLabel, isCategoryId } from '../../rules/categories';
import { formatCount, formatPercent } from '../../ui/format';

const MAX_ROWS = 8;

export function categoryName(id: string): string {
  if (id === 'none') return t('No category');
  if (id === 'other') return t('Other');
  return isCategoryId(id) ? t(categoryLabel(id)) : id;
}

/**
 * `of` says what the shares are of: every scanned video (the overview) or the videos shown
 * (the weekly report).
 */
export function CategoryBars({
  byCategory,
  of = 'scanned',
  empty,
}: {
  byCategory: Readonly<Record<string, number>>;
  of?: 'scanned' | 'shown';
  empty?: string;
}): JSX.Element {
  const [active, setActive] = useState<string | null>(null);
  const sorted = Object.entries(byCategory)
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1]);
  if (sorted.length === 0) return <p className="muted">{empty ?? t('Nothing scanned yet. Browse YouTube and categories appear here.')}</p>;

  const head = sorted.slice(0, MAX_ROWS);
  const tail = sorted.slice(MAX_ROWS).reduce((sum, [, n]) => sum + n, 0);
  const rows = tail > 0 ? [...head, ['other', tail] as [string, number]] : head;
  const total = sorted.reduce((sum, [, n]) => sum + n, 0);
  const max = Math.max(...rows.map(([, n]) => n), 1);

  return (
    <ul className="bar-list" aria-label={of === 'shown' ? t('Videos shown by category') : t('Videos scanned by category')}>
      {rows.map(([id, n]) => (
        <li
          key={id}
          className={`bar-row${active === id ? ' active' : ''}`}
          onPointerEnter={() => setActive(id)}
          onPointerLeave={() => setActive(null)}
        >
          <span className="bar-label">
            {categoryName(id)}
            <span className="visually-hidden">
              {of === 'shown'
                ? t(': {n} videos, {share} of all shown', { n: formatCount(n), share: formatPercent(n, total) })
                : t(': {n} videos, {share} of all scanned', { n: formatCount(n), share: formatPercent(n, total) })}
            </span>
          </span>
          <span className="bar-track" aria-hidden="true">
            {/* Leave room at the tip for the count label. */}
            <span className="bar-fill" style={{ width: `max(2px, calc((100% - 72px) * ${(n / max).toFixed(4)}))` }} />
            <span className="bar-value">{formatCount(n)}</span>
            {active === id ? (
              <span className="bar-tip">
                {of === 'shown' ? t('{share} of shown', { share: formatPercent(n, total) }) : t('{share} of scanned', { share: formatPercent(n, total) })}
              </span>
            ) : null}
          </span>
        </li>
      ))}
    </ul>
  );
}
