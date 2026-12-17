/**
 * Text normalisation shared by every classifier. Lexicon terms and page text go through the
 * same functions, so matching is consistent across scripts (Latin, Arabic, Bengali, …).
 */

// Latin combining diacritics and Arabic short-vowel marks (tashkeel). Other scripts' marks
// (e.g. Bengali vowel signs) are part of the word and must be kept.
const STRIP_MARKS = /[̀-ًͯ-ٰٟ]/g;
const APOSTROPHES = /['’‘`´]/g;
const REPEATED_LETTERS = /(\p{L})\1{2,}/gu;
const TOKEN = /[\p{L}\p{M}\p{N}]+|\p{Extended_Pictographic}/gu;
const HASHTAG = /#([\p{L}\p{M}\p{N}_]+)/gu;
const EIGHTEEN_PLUS = /(^|[^\p{N}])18\s*\+/gu;

const LEET: Readonly<Record<string, string>> = {
  '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '8': 'b', '9': 'g',
};

/** Splits CamelCase hashtags (#KidsSongs → "Kids Songs") before lower-casing. */
function expandHashtags(input: string): string {
  return input.replace(HASHTAG, (_m, tag: string) => ` ${tag.replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2').replaceAll('_', ' ')} `);
}

export function normalizeText(input: string): string {
  return expandHashtags(input)
    .normalize('NFKD')
    .replace(STRIP_MARKS, '')
    .toLowerCase()
    .replace(EIGHTEEN_PLUS, '$1 18plus ')
    .replace(APOSTROPHES, '');
}

export function tokenize(normalized: string): string[] {
  return normalized.match(TOKEN) ?? [];
}

export function normalizeAndTokenize(input: string): string[] {
  return tokenize(normalizeText(input));
}

function decodeLeetToken(token: string): string {
  if (!/\p{L}/u.test(token) || !/\p{N}/u.test(token)) return token;
  return token.replace(/\p{N}/gu, (d) => LEET[d] ?? d);
}

/** Joins runs of 3+ single-letter tokens: ["s","e","x","y"] → "sexy". */
function joinSpacedLetters(tokens: readonly string[]): string[] | null {
  const out: string[] = [];
  let run: string[] = [];
  const flush = (): void => {
    if (run.length >= 3) {
      out.push(run.join(''));
    } else {
      out.push(...run);
    }
    run = [];
  };
  for (const t of tokens) {
    if (t.length === 1 && /\p{L}/u.test(t)) run.push(t);
    else {
      flush();
      out.push(t);
    }
  }
  flush();
  // Joining a run always shortens the list, so a shorter list means something was joined.
  return out.length < tokens.length ? out : null;
}

/**
 * Token sequences used for safety matching: the plain tokens plus de-obfuscated variants.
 * Only safety/risk matching uses these; category matching uses plain tokens so that
 * "4k", "f1" or "ps5" are not mangled.
 */
export function riskVariants(rawInput: string): string[][] {
  const plain = normalizeAndTokenize(rawInput);
  const variants: string[][] = [plain];

  const symbolDecoded = normalizeText(
    rawInput.replace(/(?<=\p{L})[@$]|[@$](?=\p{L})/gu, (m) => (m === '@' ? 'a' : 's')),
  );
  // "s3xy", "$exy", "sexyyyy" (stretched letters collapse to one: only in this variant, so the
  // plain variant still matches terms like "xxx").
  const leet = tokenize(symbolDecoded).map((t) => decodeLeetToken(t).replace(REPEATED_LETTERS, '$1'));
  if (leet.join(' ') !== plain.join(' ')) variants.push(leet);

  // "s.e.x.y" / "s e x y" / "s-e-x-y"
  const spaced = joinSpacedLetters(leet);
  if (spaced) variants.push(spaced);

  return variants;
}

/** Collapses whitespace and trims; also bounds length for untrusted input. */
export function cleanText(input: unknown, maxLength: number): string {
  if (typeof input !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  const withoutControls = input.replace(/[\u0000-\u001f\u007f]/g, ' ');
  return withoutControls.replace(/\s+/g, ' ').trim().slice(0, maxLength);
}

/** Normalised whole-string key for comparing channel names. */
export function normalizeName(input: string): string {
  return normalizeAndTokenize(input).join(' ');
}
