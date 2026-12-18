import { bengaliStems, normalizeAndTokenize } from './text';

export interface PhraseMatch<T> {
  phrase: string;
  data: T;
  start: number;
  /** Exclusive end index into the token array. */
  end: number;
}

interface Entry<T> {
  phrase: string;
  tokens: string[];
  data: T;
}

/**
 * Token-sequence phrase matcher. Matches whole words/phrases only, so "sex" never matches
 * "Sussex" and "ai" never matches "said". A trailing plural "s" on a single-word term is
 * tolerated ("documentaries" still needs its own entry; "gadgets" matches "gadget"), and so is
 * a Bengali case or plural ending on the last word of a term ("হট ভাবি" matches "হট ভাবির").
 */
export class PhraseMatcher<T> {
  private readonly index = new Map<string, Entry<T>[]>();
  readonly size: number;

  constructor(entries: Iterable<{ phrase: string; data: T }>) {
    let size = 0;
    for (const { phrase, data } of entries) {
      const tokens = normalizeAndTokenize(phrase);
      const first = tokens[0];
      if (first === undefined) continue;
      const bucket = this.index.get(first);
      const entry: Entry<T> = { phrase, tokens, data };
      if (bucket) bucket.push(entry);
      else this.index.set(first, [entry]);
      size++;
    }
    this.size = size;
  }

  match(tokens: readonly string[]): PhraseMatch<T>[] {
    const out: PhraseMatch<T>[] = [];
    if (this.size === 0) return out;
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      if (token === undefined) continue;
      this.collect(token, tokens, i, out, false);
      if (token.length > 3 && token.endsWith('s')) this.collect(token.slice(0, -1), tokens, i, out, true);
      for (const stem of bengaliStems(token)) this.collect(stem, tokens, i, out, true);
    }
    return out;
  }

  private collect(key: string, tokens: readonly string[], i: number, out: PhraseMatch<T>[], singleOnly: boolean): void {
    const bucket = this.index.get(key);
    if (!bucket) return;
    for (const entry of bucket) {
      const len = entry.tokens.length;
      if (singleOnly && len !== 1) continue;
      if (i + len > tokens.length) continue;
      let ok = true;
      for (let k = 1; k < len; k++) {
        const token = tokens[i + k] ?? '';
        const expected = entry.tokens[k] ?? '';
        if (token === expected) continue;
        if (k === len - 1 && bengaliStems(token).includes(expected)) continue;
        ok = false;
        break;
      }
      if (ok) out.push({ phrase: entry.phrase, data: entry.data, start: i, end: i + len });
    }
  }
}

/** Probabilistic OR: combines independent evidence without exceeding 1. */
export function noisyOr(values: Iterable<number>): number {
  let miss = 1;
  for (const v of values) miss *= 1 - clamp01(v);
  return 1 - miss;
}

export function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function round2(v: number): number {
  return Math.round(v * 100) / 100;
}
