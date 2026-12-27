import { kinds, LEAST, type Kind, type Mark } from '@kryptopass/password-rules';
import type { Outputs } from './engine.ts';
import type { WordPiece } from './wordpiece.ts';

// How the second head reads a page. It has to do exactly what
// `rules/learn.py` did when it was trained: `test/rules-reference.json`.
const LENGTH = 512;
const TITLE_LENGTH = 24;
const numeric: readonly Kind[] = ['min', 'above', 'max', 'below', 'some'];

/** Digits of any alphabet come in tens, from zero to nine. */
function digit(letter: string): string {
  const own = letter.codePointAt(0)!;
  let zero = own;
  while (/\p{Nd}/u.test(String.fromCodePoint(zero - 1))) zero -= 1;
  return String((own - zero) % 10);
}

/** One way to write what looks the same, with every number on its own: the
 * tokenizer reads "8～20" as one word. */
export function plain(text: string): string {
  return text.replace(/\p{Nd}/gu, digit).normalize('NFKC').replace(/[~〜∼‐‑‒–—―−]/gu, '-')
    .replace(/(?<=\d)(?=[^\d\s])|(?<=[^\d\s])(?=\d)/gu, ' ');
}

/** `at` says which text and which part of it each token is. */
export type Asked = Readonly<{
  ids: readonly number[];
  at: readonly (Readonly<{ text: number; from: number; to: number }> | null)[];
  texts: readonly string[];
}>;

/** The texts that do not fit are left out. */
export function page(tokenizer: WordPiece, title: string, raw: readonly string[]): Asked {
  const texts = raw.map(plain);
  const ids = [tokenizer.id('[CLS]'), tokenizer.id('[TITLE]'), ...tokenizer.encode(plain(title)).slice(0, TITLE_LENGTH)];
  const at: Asked['at'][number][] = ids.map(() => null);
  for (const [text, words] of texts.entries()) {
    const pieces = tokenizer.pieces(words);
    if (ids.length + pieces.length + 2 > LENGTH) break;
    ids.push(tokenizer.id('[NEAR]'), ...pieces.map(({ id }) => id));
    at.push(null, ...pieces.map(({ from, to }) => ({ text, from, to })));
  }
  ids.push(tokenizer.id('[SEP]'));
  at.push(null);
  return { ids, at, texts };
}

/** The whole number, or the whole word, "eight", that a token is part of. */
function whole(text: string, from: number, to: number): string | undefined {
  const same = /\d/.test(text.slice(from, to)) ? /\d/ : /\p{L}/u;
  while (from < to && !same.test(text[from]!)) from += 1;
  if (from === to) return;
  while (from && same.test(text[from - 1]!)) from -= 1;
  while (to < text.length && same.test(text[to]!)) to += 1;
  return text.slice(from, to);
}

/** What the outputs mark. The words that go together make one mark. */
export function found({ at, texts }: Asked, outputs: Outputs): Mark[] {
  const marks: Mark[] = [];
  for (const [column, kind] of kinds.entries()) {
    let open: { text: number; from: number; to: number; confidence: number } | undefined;
    const add = (text: number, quote: string, confidence: number) => {
      const known = marks.findIndex((mark) => mark.text === text && mark.kind === kind && mark.quote === quote);
      if (known < 0) marks.push({ text, kind, quote, confidence });
      else if (marks[known]!.confidence < confidence) marks[known] = { text, kind, quote, confidence };
    };
    const close = () => {
      if (open) {
        let { from, to } = open;
        const text = texts[open.text]!;
        // The end of a word is that word.
        while (from && /\p{L}{2}/u.test(text.slice(from - 1, from + 1))) from -= 1;
        while (to < text.length && /\p{L}{2}/u.test(text.slice(to - 1, to + 1))) to += 1;
        add(open.text, text.slice(from, to), open.confidence);
      }
      open = undefined;
    };
    for (const [position, place] of at.entries()) {
      const confidence = outputs(position)[column]!;
      if (!place || !(confidence >= LEAST)) {
        close();
        continue;
      }
      const { text, from, to } = place;
      if (numeric.includes(kind)) {
        const quote = whole(texts[text]!, from, to);
        // A length in words only makes sense where there are no digits.
        if (quote && (/^\d+$/.test(quote) || !/\d/.test(texts[text]!))) add(text, quote, confidence);
      } else if (open) {
        open.to = to;
        open.confidence = Math.max(open.confidence, confidence);
      } else open = { text, from, to, confidence };
    }
    close();
  }
  return marks;
}
