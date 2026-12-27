/** What a text around a password may state, in the order of the outputs of the
 * model (`KINDS` in `rules/learn.py`, kryptopass-form-model). */
export const kinds = [
  'min', 'above', 'max', 'below', 'upper', 'lower', 'letter', 'digit', 'symbol',
  'allowed', 'forbidden', 'some', 'only', 'latin', 'any',
] as const;
export type Kind = typeof kinds[number];

/** Words of a text that state a rule. `text` is the position of that text and
 * `quote` its words: of a length, only the number. */
export type Mark = Readonly<{ text: number; kind: Kind; quote: string; confidence: number }>;
