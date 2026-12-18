/**
 * Shown vs hidden per day, as stacked columns. Two categorical series (validated slots 1-2),
 * legend above, per-column tooltip on hover and keyboard focus, and a table view.
 */
import { useRef, useState, type JSX } from 'react';
import { t } from '../../i18n';
import { formatCount, formatDayLabel, formatFullDay } from '../../ui/format';
import { niceScale, useWidth } from './useWidth';

export interface DayRow {
  day: string;
  shown: number;
  hidden: number;
}

const HEIGHT = 180;
const M = { top: 10, right: 8, bottom: 28, left: 44 };
const GAP = 2;
const RADIUS = 4;
const MAX_BAR = 24;

/** Column segment path with rounded top corners (the data end) and a square base. */
function columnPath(x: number, y: number, w: number, h: number, roundTop: boolean): string {
  if (h <= 0) return '';
  const r = roundTop ? Math.min(RADIUS, h, w / 2) : 0;
  return [
    `M${x},${y + h}`,
    `V${y + r}`,
    r ? `Q${x},${y} ${x + r},${y}` : '',
    `H${x + w - r}`,
    r ? `Q${x + w},${y} ${x + w},${y + r}` : '',
    `V${y + h}`,
    'Z',
  ].join(' ');
}

export function DailyChart({ rows }: { rows: readonly DayRow[] }): JSX.Element {
  const ref = useRef<HTMLDivElement>(null);
  const width = useWidth(ref);
  const [active, setActive] = useState<number | null>(null);
  const [asTable, setAsTable] = useState(false);

  const plotW = Math.max(width - M.left - M.right, 100);
  const plotH = HEIGHT - M.top - M.bottom;
  const ticks = niceScale(Math.max(...rows.map((r) => r.shown + r.hidden), 0));
  const top = ticks[ticks.length - 1] ?? 1;
  const y = (v: number): number => M.top + plotH - (v / top) * plotH;
  const band = plotW / Math.max(rows.length, 1);
  const barW = Math.min(MAX_BAR, band * 0.55);
  const activeRow = active === null ? null : rows[active];

  return (
    <div className="chart">
      <div className="chart-toolbar">
        <ul className="legend" aria-label={t('Legend')}>
          <li>
            <span className="legend-swatch" style={{ background: 'var(--series-1)' }} aria-hidden="true" /> {t('Shown')}
          </li>
          <li>
            <span className="legend-swatch" style={{ background: 'var(--series-2)' }} aria-hidden="true" /> {t('Hidden')}
          </li>
        </ul>
        <button type="button" className="btn ghost small" onClick={() => setAsTable((v) => !v)} aria-pressed={asTable}>
          {asTable ? t('Show chart') : t('Show as table')}
        </button>
      </div>

      {asTable ? (
        <table className="data-table">
          <caption className="visually-hidden">{t('Videos shown and hidden per day')}</caption>
          <thead>
            <tr>
              <th scope="col">{t('Day')}</th>
              <th scope="col" className="num">
                {t('Shown')}
              </th>
              <th scope="col" className="num">
                {t('Hidden')}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.day}>
                <th scope="row">{formatFullDay(r.day)}</th>
                <td className="num">{formatCount(r.shown)}</td>
                <td className="num">{formatCount(r.hidden)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="chart-frame" ref={ref}>
          <svg width={width} height={HEIGHT} role="img" aria-label={t('Videos shown and hidden over the last 7 days')}>
            {ticks.map((tick) => (
              <g key={tick}>
                <line
                  x1={M.left}
                  x2={M.left + plotW}
                  y1={y(tick)}
                  y2={y(tick)}
                  stroke={tick === 0 ? 'var(--axis)' : 'var(--grid)'}
                  strokeWidth={1}
                  shapeRendering="crispEdges"
                />
                <text x={M.left - 8} y={y(tick)} dy="0.32em" textAnchor="end" className="tick">
                  {formatCount(tick)}
                </text>
              </g>
            ))}
            {rows.map((r, i) => {
              const x = M.left + band * i + (band - barW) / 2;
              const shownH = (r.shown / top) * plotH;
              const hiddenH = (r.hidden / top) * plotH;
              const base = M.top + plotH;
              const hiddenY = base - shownH - (shownH > 0 && hiddenH > 0 ? GAP : 0) - hiddenH;
              const dim = active !== null && active !== i;
              return (
                <g key={r.day} opacity={dim ? 0.55 : 1}>
                  <path d={columnPath(x, base - shownH, barW, shownH, hiddenH <= 0)} fill="var(--series-1)" />
                  <path d={columnPath(x, hiddenY, barW, hiddenH, true)} fill="var(--series-2)" />
                  <text x={M.left + band * i + band / 2} y={HEIGHT - 8} textAnchor="middle" className="tick">
                    {formatDayLabel(r.day)}
                  </text>
                  <rect
                    x={M.left + band * i}
                    y={M.top}
                    width={band}
                    height={plotH}
                    fill="transparent"
                    tabIndex={0}
                    role="img"
                    aria-label={t('{day}: {shown} shown, {hidden} hidden', {
                      day: formatFullDay(r.day),
                      shown: formatCount(r.shown),
                      hidden: formatCount(r.hidden),
                    })}
                    onPointerEnter={() => setActive(i)}
                    onPointerLeave={() => setActive(null)}
                    onFocus={() => setActive(i)}
                    onBlur={() => setActive(null)}
                  />
                </g>
              );
            })}
          </svg>
          {activeRow && active !== null ? (
            <div
              className="tooltip"
              style={{
                left: Math.min(Math.max(M.left + band * active + band / 2, 70), width - 70),
                top: M.top,
              }}
              aria-hidden="true"
            >
              <div className="tooltip-title">{formatFullDay(activeRow.day)}</div>
              <div className="tooltip-row">
                <span className="line-key" style={{ background: 'var(--series-2)' }} />
                <strong>{formatCount(activeRow.hidden)}</strong> <span className="muted">{t('Hidden')}</span>
              </div>
              <div className="tooltip-row">
                <span className="line-key" style={{ background: 'var(--series-1)' }} />
                <strong>{formatCount(activeRow.shown)}</strong> <span className="muted">{t('Shown')}</span>
              </div>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
