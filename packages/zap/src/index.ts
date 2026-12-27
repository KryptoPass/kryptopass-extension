import type { FieldRole, Guess, Opinion, Purpose } from '@kryptopass/decision';
import type { Group } from '@kryptopass/page-messages';
import type { Mark } from '@kryptopass/password-rules';
import { Engine, type Networks } from './engine.ts';
import { windows } from './format.ts';
import { found, page } from './rules.ts';
import { WordPiece } from './wordpiece.ts';
export { explain } from './format.ts';

/** In the order of the outputs of Zap: first the purposes of a form and then
 * the roles of a field. */
const purposes = [
  'login', 'signup', 'passwordChange', 'recovery', 'oneTimeCode', 'payment',
  'address', 'newsletter', 'contact', 'search', 'other',
] as const satisfies readonly Purpose[];
const roles = [
  'username', 'email', 'currentPassword', 'newPassword', 'oneTimeCode', 'tel', 'name',
  'givenName', 'familyName', 'organization', 'street', 'address2', 'city', 'region',
  'postalCode', 'country', 'cardName', 'cardNumber', 'cardExpiry', 'cardMonth',
  'cardYear', 'cardCode', 'birthday', 'search', 'captcha', 'other',
] as const satisfies readonly FieldRole[];

/** What `tools/fetch-zap.sh` leaves in place. `wasm` is an address. */
export type Files = Networks & Readonly<{
  tokenizer: { model: { vocab: Readonly<Record<string, number>> } };
  wasm: string;
}>;

/** Turns outputs into probabilities, the highest first. */
function rank<T>(names: readonly T[], outputs: readonly number[]): Guess<T>[] {
  const highest = Math.max(...outputs);
  const weights = outputs.map((value) => Math.exp(value - highest));
  const total = weights.reduce((a, b) => a + b, 0);
  if (!Number.isFinite(total)) throw new Error('invalid model output');
  return names.map((is, index) => ({ is, confidence: weights[index]! / total }))
    .sort((a, b) => b.confidence - a.confidence);
}

/** Says what a form and its fields are for, and which words around a password
 * state its rules. It does not decide what to do with it. */
export class Zap {
  private readonly tokenizer: WordPiece;
  private readonly engine: Engine;

  constructor(vocabulary: Readonly<Record<string, number>>, engine: Engine) {
    this.tokenizer = new WordPiece(new Map(Object.entries(vocabulary)));
    this.engine = engine;
  }

  static async load({ tokenizer, wasm, ...networks }: Files): Promise<Zap> {
    return new Zap(tokenizer.model.vocab, await Engine.start(networks, wasm));
  }

  /** `path` is that of the page, like `/account/signup`, without its query. */
  async read(group: Group, path: string): Promise<Opinion> {
    const sums = purposes.map(() => 0);
    const fields: Opinion['fields'][number][] = [];
    const parts = windows(this.tokenizer, group, path);
    for (const part of parts) {
      const outputs = await this.engine.forms(part.ids);
      const form = outputs(0);
      sums.forEach((sum, index) => { sums[index] = sum + form[index]! / parts.length; });
      for (const { ref, at } of part.fields) {
        const row = outputs(at);
        const ranking = rank(roles, roles.map((_, index) => row[purposes.length + index]!));
        const newPassword = ranking.find(({ is }) => is === 'newPassword')!.confidence;
        fields.push({ ref, ...ranking[0]!, newPassword });
      }
    }
    return { purposes: rank(purposes, sums), fields };
  }

  /** `texts` are those around the password, in the order of the page. */
  async marks(title: string, texts: readonly string[]): Promise<Mark[]> {
    const asked = page(this.tokenizer, title, texts);
    return found(asked, await this.engine.rules(asked.ids));
  }
}
