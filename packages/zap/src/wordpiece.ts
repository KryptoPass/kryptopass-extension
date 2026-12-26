const PUNCTUATION = /[!-/:-@[-`{-~\p{P}]/u;
const IDEOGRAPH = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\u{20000}-\u{2A6DF}\u{2A700}-\u{2CEAF}\u{2F800}-\u{2FA1F}]/u;
const LONGEST = 100;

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
    return split(text).flatMap((word) => this.pieces(word));
  }

  private pieces(word: string): number[] {
    const letters = [...word];
    const unknown = [this.id('[UNK]')];
    if (letters.length > LONGEST) return unknown;
    const found: number[] = [];
    for (let start = 0; start < letters.length;) {
      let end = letters.length;
      let id: number | undefined;
      for (; end > start; end -= 1) {
        id = this.vocabulary.get((start ? '##' : '') + letters.slice(start, end).join(''));
        if (id !== undefined) break;
      }
      if (id === undefined) return unknown;
      found.push(id);
      start = end;
    }
    return found;
  }
}

function split(text: string): string[] {
  const words: string[] = [];
  let word = '';
  const close = () => {
    if (word) words.push(word);
    word = '';
  };
  // Letter by letter, like the one that Zap was trained with: the whole text
  // would turn the last sigma of a Greek word into another letter.
  for (const capital of text) {
    const letter = capital.toLowerCase();
    if (/\s/u.test(letter)) close();
    else if (/[\p{C}\uFFFD]/u.test(letter)) continue;
    else if (PUNCTUATION.test(letter) || IDEOGRAPH.test(letter)) {
      close();
      words.push(letter);
    } else word += letter;
  }
  close();
  return words;
}
