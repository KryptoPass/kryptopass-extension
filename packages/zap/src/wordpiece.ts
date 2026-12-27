const PUNCTUATION = /[!-/:-@[-`{-~\p{P}]/u;
const IDEOGRAPH = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\u{20000}-\u{2A6DF}\u{2A700}-\u{2CEAF}\u{2F800}-\u{2FA1F}]/u;
const LONGEST = 100;

/** A token, and which part of the text it comes from. */
export type Piece = Readonly<{ id: number; from: number; to: number }>;
type Letter = Readonly<{ letter: string; from: number; to: number }>;

/** WordPiece as in BERT, lowercase and with accents. It only reads text: the
 * marks of the format are added by id, so a page cannot write them. */
export class WordPiece {
  private readonly vocabulary: ReadonlyMap<string, number>;

  constructor(vocabulary: ReadonlyMap<string, number>) {
    this.vocabulary = vocabulary;
  }

  /** The number of a mark or special token, which must exist. */
  id(token: string): number {
    const id = this.vocabulary.get(token);
    if (id === undefined) throw new Error('unknown token');
    return id;
  }

  encode(text: string): number[] {
    return this.pieces(text).map(({ id }) => id);
  }

  pieces(text: string): Piece[] {
    return split(text).flatMap((word) => this.cut(word));
  }

  private cut(letters: readonly Letter[]): Piece[] {
    const piece = (id: number, start: number, end: number) =>
      ({ id, from: letters[start]!.from, to: letters[end - 1]!.to });
    const unknown = [piece(this.id('[UNK]'), 0, letters.length)];
    if (letters.length > LONGEST) return unknown;
    const found: Piece[] = [];
    for (let start = 0; start < letters.length;) {
      let end = letters.length;
      let id: number | undefined;
      for (; end > start; end -= 1) {
        id = this.vocabulary.get((start ? '##' : '') + letters.slice(start, end).map(({ letter }) => letter).join(''));
        if (id !== undefined) break;
      }
      if (id === undefined) return unknown;
      found.push(piece(id, start, end));
      start = end;
    }
    return found;
  }
}

function split(text: string): Letter[][] {
  const words: Letter[][] = [];
  let word: Letter[] = [];
  let to = 0;
  const close = () => {
    if (word.length) words.push(word);
    word = [];
  };
  // Letter by letter, like the one that Zap was trained with: the whole text
  // would turn the last sigma of a Greek word into another letter.
  for (const capital of text) {
    const from = to;
    to += capital.length;
    const letter = capital.toLowerCase();
    if (/\s/u.test(letter)) close();
    else if (/[\p{C}\uFFFD]/u.test(letter)) continue;
    else if (PUNCTUATION.test(letter) || IDEOGRAPH.test(letter)) {
      close();
      words.push([{ letter, from, to }]);
    } else for (const one of letter) word.push({ letter: one, from, to });
  }
  close();
  return words;
}
