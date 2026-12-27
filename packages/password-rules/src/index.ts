import type { Kind, Mark } from './marks.ts';
import { forbids, numberOf } from './words.ts';
export { kinds, type Kind, type Mark } from './marks.ts';

/** What the field itself says. */
export type Declared = Readonly<{ minLength: number | null; maxLength: number | null; passwordRules: string }>;

/** What a page asks of a new password. */
export type Rules = Readonly<{
  /** As in the `passwordrules` attribute, for the generator. Empty if nothing is known. */
  text: string;
  /** More characters to leave out, which that format cannot say. */
  excluded: string;
  /** Whether letters like `ñ` go in. Unknown is not a no. */
  accents: 'yes' | 'no' | 'unknown';
  /** Of what was read, the least sure; 1 if everything was declared. */
  confidence: number;
}>;

/** Below it, what the model says does not count. */
export const LEAST = 0.5;
/** Shorter than any password: it counts something else, like "2 digits". */
const SHORTEST = 4;
const SPECIAL = [...'!"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~'];
/** Signs that the generator has for other languages. */
const FOREIGN = [...'¡¿§№₩«»、。《》「」'];
const MAX_DECLARED = 512;

const classes = { upper: 'upper', lower: 'lower', digit: 'digit' } as const;
const letters: readonly Kind[] = ['upper', 'lower', 'letter'];

/** The symbols that a quote names by writing them, not the ones it is written
 * with: `asterisks (*)` is only `*`, and `!, @, #` has no comma. */
function symbolsIn(quote: string): string[] {
  const bare = /\p{L}/u.test(quote)
    ? quote.replace(/\((.+?)\)/g, ' $1 ').replace(/\p{L}[\p{L}'’.-]*/gu, ' ') : quote;
  const found = SPECIAL.filter((symbol) => bare.includes(symbol));
  // Once it is a symbol; twice, what separates them.
  return bare.split(',').length > 2 ? found.filter((symbol) => symbol !== ',') : found;
}

/** In Apple's format, `]` only counts at the end and `-` at the start. */
function custom(symbols: ReadonlySet<string>): string {
  const plain = SPECIAL.filter((symbol) => symbols.has(symbol) && symbol !== '-' && symbol !== ']');
  return `[${symbols.has('-') ? '-' : ''}${plain.join('')}${symbols.has(']') ? ']' : ''}]`;
}

/** What another reading of one number, in one text, leaves without sense. "No
 * more than 16" is not "more than 16", and a maximum is not also "less than":
 * of the pages where the model doubts, nearly all mean the maximum. */
const beats: Partial<Record<Kind, readonly Kind[]>> = { above: ['max'], below: ['min', 'max'] };
function denied(mark: Mark, marks: readonly Mark[]): boolean {
  return marks.some(({ kind, text, quote }) =>
    beats[mark.kind]?.includes(kind) && text === mark.text && numberOf(quote) === numberOf(mark.quote));
}

/** The strictest limit, and never a maximum below the minimum: then one of the
 * two was misread, and the surest one stays. */
function lengths(marks: readonly Mark[], declared: Declared) {
  type Limit = { value: number; confidence: number };
  const said = (kind: Kind, off: number): Limit[] => marks.flatMap((mark) => {
    const value = mark.kind === kind ? numberOf(mark.quote) : undefined;
    return value === undefined || value + off < SHORTEST ? [] : [{ value: value + off, confidence: mark.confidence }];
  });
  const own = (value: number | null): Limit[] => value ? [{ value, confidence: 1 }] : [];
  const tightest = (list: Limit[], closer: (a: number, b: number) => boolean) =>
    list.reduce<Limit | undefined>((best, one) => !best || closer(one.value, best.value) ? one : best, undefined);
  const min = tightest([...said('min', 0), ...said('above', 1), ...own(declared.minLength)], (a, b) => a > b);
  const max = tightest([...said('max', 0), ...said('below', -1), ...own(declared.maxLength)], (a, b) => a < b);
  if (!min || !max || min.value <= max.value) return { min, max };
  return min.confidence > max.confidence ? { min, max: undefined } : { min: undefined, max };
}

/** Joins what the model read around a password with what its field declares.
 * When a sentence can be read in two ways, it takes the one that goes in
 * either way: "letters and numbers" asks for both. */
export function rulesOf(all: readonly Mark[], declared: Declared): Rules {
  const read = all.filter(({ confidence }) => confidence >= LEAST);
  const marks = read.filter((mark) => !denied(mark, read));
  const has = (kind: Kind, list = marks) => list.some((mark) => mark.kind === kind);
  const { min, max } = lengths(marks, declared);
  const limits = [...min ? [`minlength: ${min.value}`] : [], ...max ? [`maxlength: ${max.value}`] : []];
  const used = marks.filter(({ kind }) => !['some', 'min', 'above', 'max', 'below'].includes(kind));
  const confidence = Math.min(1, ...[...used, min, max].flatMap((one) => one ? [one.confidence] : []));
  const write = (parts: readonly string[]) => parts.length ? `${parts.join('; ')};` : '';

  // The site wrote these for a generator: nothing read from its texts beats them.
  const own = declared.passwordRules.replace(/\s+/g, ' ').trim().replace(/;$/, '');
  if (own && own.length <= MAX_DECLARED) {
    return { text: write([own, ...limits]), excluded: '', accents: /\bunicode\b/i.test(own) ? 'yes' : 'no', confidence };
  }

  const quotes = (kind: Kind) => marks.filter((mark) => mark.kind === kind).map(({ quote }) => quote);
  const banned = new Set(quotes('forbidden').flatMap(symbolsIn));
  const listed = new Set(quotes('allowed').flatMap(symbolsIn).filter((symbol) => !banned.has(symbol)));
  // A list in words, like "underscores", cannot be read: better none of them.
  const noSymbols = !listed.size && !has('symbol') && (has('allowed') || quotes('forbidden').some((quote) => forbids.symbols.test(quote)));

  // "Only letters and numbers", or "Latin letters and numbers": nothing else.
  const texts = [...new Set(marks.map(({ text }) => text))].map((text) => marks.filter((mark) => mark.text === text));
  const closed = texts.some((text) => (has('only', text) || has('latin', text))
    && [...letters, 'digit' as const].some((kind) => has(kind, text)));

  // A list of symbols says nothing about letters.
  const accents = closed || has('latin') || quotes('forbidden').some((quote) => forbids.accents.test(quote))
    ? 'no' : has('any') ? 'yes' : 'unknown';
  const required = [
    ...(['upper', 'lower', 'digit'] as const).filter((kind) => has(kind)).map((kind) => classes[kind]),
    ...has('letter') && !has('upper') && !has('lower') ? ['lower, upper'] : [],
    // One of its list goes in, whether the site asks for it or only allows it.
    ...listed.size ? [custom(listed)] : has('symbol') ? ['special'] : [],
  ].map((what) => `required: ${what}`);
  const allowed = [
    // Capitals too where a site only says "letters", or asks for one case.
    ...closed ? has('letter') ? ['lower', 'upper'] : []
      : accents !== 'no' ? ['unicode']
        : listed.size || noSymbols ? ['lower', 'upper', 'digit'] : ['ascii-printable'],
  ];
  // That format cannot say "any letter, but only these symbols".
  const unlisted = accents !== 'no' && (listed.size || noSymbols)
    ? [...SPECIAL.filter((symbol) => !listed.has(symbol)), ...FOREIGN] : [];
  if (!limits.length && !used.length) return { text: '', excluded: '', accents: 'unknown', confidence: 1 };
  return {
    text: write([...limits, ...required, ...allowed.length ? [`allowed: ${allowed.join(', ')}`] : []]),
    // No generator should write a space: sites trim it, and nobody sees it.
    excluded: [...new Set([' ', ...banned, ...unlisted])].join(''), accents, confidence,
  };
}
