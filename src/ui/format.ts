import { language, locale, msg, t } from '../i18n';
import type { FinalDecision } from '../shared/types';

/** Intl formatters for the interface language, made once per language. */
function cached<T>(make: (loc: string | undefined) => T): () => T {
  const byLang = new Map<string, T>();
  return () => {
    const lang = language();
    let value = byLang.get(lang);
    if (value === undefined) {
      value = make(locale());
      byLang.set(lang, value);
    }
    return value;
  };
}

const compact = cached((loc) => new Intl.NumberFormat(loc, { notation: 'compact', maximumFractionDigits: 1 }));
const full = cached((loc) => new Intl.NumberFormat(loc));
const percent = cached((loc) => new Intl.NumberFormat(loc, { style: 'percent', maximumFractionDigits: 0 }));
const relative = cached((loc) => new Intl.RelativeTimeFormat(loc, { numeric: 'auto' }));

/** 1,284 in full below 10,000; 12.9K above. */
export function formatCount(value: number): string {
  return value < 10_000 ? full().format(value) : compact().format(value);
}

export function formatPercent(part: number, whole: number): string {
  return percent().format(whole <= 0 ? 0 : Math.round((part / whole) * 100) / 100);
}

/** "45 min", "2 h", "1 h 30 min" (rounded down to the minute). */
export function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds / 60));
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return t('{n} min', { n: m });
  return m === 0 ? t('{n} h', { n: h }) : t('{h} h {m} min', { h, m });
}

export function formatTime(timestamp: number): string {
  return new Date(timestamp).toLocaleTimeString(locale() ?? [], { hour: '2-digit', minute: '2-digit' });
}

export function formatDateTime(timestamp: number): string {
  return new Date(timestamp).toLocaleString(locale() ?? [], { dateStyle: 'medium', timeStyle: 'short' });
}

export function formatRelative(timestamp: number, now: number = Date.now()): string {
  const rtf = relative();
  const seconds = Math.round((timestamp - now) / 1000);
  const abs = Math.abs(seconds);
  if (abs < 60) return rtf.format(seconds, 'second');
  if (abs < 3600) return rtf.format(Math.round(seconds / 60), 'minute');
  if (abs < 86_400) return rtf.format(Math.round(seconds / 3600), 'hour');
  return rtf.format(Math.round(seconds / 86_400), 'day');
}

export function formatDayLabel(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  if (!y || !m || !d) return day;
  return new Date(y, m - 1, d).toLocaleDateString(locale(), { weekday: 'short' });
}

export function formatFullDay(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  if (!y || !m || !d) return day;
  return new Date(y, m - 1, d).toLocaleDateString(locale(), { weekday: 'long', month: 'short', day: 'numeric' });
}

/** English labels; show them with t(). */
export const DECISION_LABEL: Readonly<Record<FinalDecision, string>> = {
  ALLOWED: msg('Shown'),
  BLOCKED: msg('Blocked'),
  UNKNOWN: msg('Not verified'),
  ERROR: msg('Check failed'),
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
