import type { FinalDecision } from '../shared/types';

const compact = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 });
const full = new Intl.NumberFormat();

/** 1,284 in full below 10,000; 12.9K above. */
export function formatCount(value: number): string {
  return value < 10_000 ? full.format(value) : compact.format(value);
}

export function formatPercent(part: number, whole: number): string {
  if (whole <= 0) return '0%';
  return `${Math.round((part / whole) * 100)}%`;
}

const relative = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });

export function formatRelative(timestamp: number, now: number = Date.now()): string {
  const seconds = Math.round((timestamp - now) / 1000);
  const abs = Math.abs(seconds);
  if (abs < 60) return relative.format(seconds, 'second');
  if (abs < 3600) return relative.format(Math.round(seconds / 60), 'minute');
  if (abs < 86_400) return relative.format(Math.round(seconds / 3600), 'hour');
  return relative.format(Math.round(seconds / 86_400), 'day');
}

export function formatDayLabel(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  if (!y || !m || !d) return day;
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: 'short' });
}

export function formatFullDay(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  if (!y || !m || !d) return day;
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
}

export const DECISION_LABEL: Readonly<Record<FinalDecision, string>> = {
  ALLOWED: 'Shown',
  BLOCKED: 'Blocked',
  UNKNOWN: 'Not verified',
  ERROR: 'Check failed',
};

/** Status colour per decision; always rendered with a text label, never colour alone. */
export const DECISION_COLOR: Readonly<Record<FinalDecision, string>> = {
  ALLOWED: 'var(--good)',
  BLOCKED: 'var(--critical)',
  UNKNOWN: 'var(--warning)',
  ERROR: 'var(--serious)',
};

/** Last `count` local days, oldest first, as YYYY-MM-DD. */
export function lastDays(count: number, now: number = Date.now()): string[] {
  const out: string[] = [];
  const base = new Date(now);
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() - i);
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    out.push(`${d.getFullYear()}-${mm}-${dd}`);
  }
  return out;
}
