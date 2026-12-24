import type { Group } from '@kryptopass/page-messages';
import { windows } from './format';
import { Tokenizer } from './tokenizer';
export { explain } from './format';

/** In the order of the outputs of the model: first the purposes of a form and
 * then the roles of a field. */
const purposes = [
  'login', 'signup', 'passwordChange', 'recovery', 'oneTimeCode', 'payment',
  'address', 'newsletter', 'contact', 'search', 'other',
] as const;
const roles = [
  'username', 'email', 'currentPassword', 'newPassword', 'oneTimeCode', 'tel', 'name',
  'givenName', 'familyName', 'organization', 'street', 'address2', 'city', 'region',
  'postalCode', 'country', 'cardName', 'cardNumber', 'cardExpiry', 'cardMonth',
  'cardYear', 'cardCode', 'birthday', 'search', 'captcha', 'other',
] as const;

export type Purpose = typeof purposes[number];
export type Role = typeof roles[number];
export type Guess<T> = Readonly<{ is: T; confidence: number }>;
export type Opinion = Readonly<{
  /** Most likely first. */
  purposes: readonly Guess<Purpose>[];
  /** `newPassword`: how likely it is to ask for one, whatever comes first. */
  fields: readonly (Guess<Role> & { ref: number; newPassword: number })[];
}>;
/** Runs the network and gives the outputs at a position. */
export type Run = (ids: readonly number[]) => Promise<(position: number) => ArrayLike<number>>;

/** Turns outputs into probabilities, the highest first. */
function rank<T>(names: readonly T[], outputs: readonly number[]): Guess<T>[] {
  const highest = Math.max(...outputs);
  const weights = outputs.map((value) => Math.exp(value - highest));
  const total = weights.reduce((a, b) => a + b, 0);
  if (!Number.isFinite(total)) throw new Error('invalid model output');
  return names.map((is, index) => ({ is, confidence: weights[index]! / total }))
    .sort((a, b) => b.confidence - a.confidence);
}

/** Says what a form and its fields are for. It does not decide what to fill. */
export class FormModel {
  private readonly tokenizer: Tokenizer;

  constructor(vocabulary: Readonly<Record<string, number>>, private readonly run: Run) {
    this.tokenizer = new Tokenizer(new Map(Object.entries(vocabulary)));
  }

  /** `path` is that of the page, like `/account/signup`, without its query. */
  async read(group: Group, path: string): Promise<Opinion> {
    const sums = purposes.map(() => 0);
    const fields: Opinion['fields'][number][] = [];
    const parts = windows(this.tokenizer, group, path);
    for (const part of parts) {
      const outputs = await this.run(part.ids);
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
}
