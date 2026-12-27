import type { Intent, Verdict } from '@kryptopass/heuristics';
import type { Operation } from '@kryptopass/operation';
import type { Field, Group } from '@kryptopass/page-messages';
import type { FieldRole, Opinion, Purpose } from './opinion.ts';

/** How sure the model must be when the rules do not say the same. */
const SURE = 0.9;
/** Even a small chance of a new password is enough not to give the saved one. */
export const NEW_PASSWORD = 0.2;
/** To take any other field for what the model says. */
const FIELD = 0.8;

/** What a field holds. */
export type Content = 'identity' | 'currentPassword' | 'newPassword' | 'code' | 'profile';
/** What has to be done with a form. Each one is a flow of its own. */
export type Flow =
  | 'signIn'
  /** Only a code, by itself or as a step of something else. */
  | 'code'
  | 'create'
  /** The current password and the one that replaces it. */
  | 'changePassword'
  /** Only the new one: the site already knows who it is. */
  | 'setPassword'
  /** Says whose password was forgotten. */
  | 'recover'
  /** Personal data, without an account. */
  | 'profile';
/** What the page asks for. It says nothing about what may be filled. */
export type Reading = Readonly<{
  operation: Operation | null;
  flow: Flow | null;
  /** The rules and the model agree, or the model is sure and nothing denies it. */
  sure: boolean;
  fields: readonly Readonly<{ ref: number; holds: Content }>[];
}>;

const operations: Readonly<Record<Purpose, Operation | null>> = {
  login: 'signIn', signup: 'create', passwordChange: 'update', recovery: 'update',
  oneTimeCode: null, payment: null, address: null, newsletter: null, contact: null, search: null, other: null,
};
const purposes: Readonly<Record<Intent, Purpose | undefined>> = {
  login: 'login', signup: 'signup', passwordChange: 'passwordChange', recovery: 'recovery',
  verification: 'oneTimeCode', other: 'other', uncertain: undefined,
};
/** The purposes with a flow for an account: two different ones are a conflict. */
const own: ReadonlySet<Purpose> = new Set(['login', 'signup', 'passwordChange', 'recovery']);

const contents: Readonly<Record<FieldRole, Content | null>> = {
  username: 'identity', email: 'identity', currentPassword: 'currentPassword', newPassword: 'newPassword',
  oneTimeCode: 'code', tel: 'profile', name: 'profile', givenName: 'profile', familyName: 'profile',
  organization: 'profile', street: 'profile', address2: 'profile', city: 'profile', region: 'profile',
  postalCode: 'profile', country: 'profile', cardName: 'profile', cardNumber: 'profile', cardExpiry: 'profile',
  cardMonth: 'profile', cardYear: 'profile', cardCode: 'profile', birthday: 'profile', search: null,
  captcha: null, other: null,
};

function purposeOf(verdict: Verdict, opinion: Opinion | null): { purpose: Purpose | undefined; sure: boolean } {
  const rules = purposes[verdict.intent];
  const best = opinion?.purposes[0];
  if (best && best.is === rules) return { purpose: rules, sure: true };
  if (best && best.confidence >= SURE) {
    return { purpose: best.is, sure: !(rules && own.has(rules) && own.has(best.is)) };
  }
  return { purpose: rules ?? best?.is, sure: false };
}

/** A password is new if the operation creates one, not by its name: many sites
 * declare it wrong. */
function password(field: Field, purpose: Purpose | undefined, chance: number): Content {
  if (purpose === 'login') return 'currentPassword';
  if (purpose === 'signup' || purpose === 'recovery') return 'newPassword';
  return field.autocomplete.includes('new-password') || chance >= NEW_PASSWORD ? 'newPassword' : 'currentPassword';
}

function flowOf(purpose: Purpose | undefined, has: (content: Content) => boolean): Flow | null {
  switch (purpose) {
    case 'login': return 'signIn';
    case 'signup': return 'create';
    case 'oneTimeCode': return 'code';
    case 'passwordChange':
    case 'recovery':
      if (has('newPassword')) return has('currentPassword') ? 'changePassword' : 'setPassword';
      return has('identity') ? 'recover' : has('code') ? 'code' : null;
    case 'address':
    case 'payment': return has('profile') ? 'profile' : null;
    default: return null;
  }
}

/** Reads what a form is for and what each field holds. */
export function understand(group: Group, verdict: Verdict, opinion: Opinion | null): Reading {
  const { purpose, sure } = purposeOf(verdict, opinion);
  const known = verdict.kind === 'match' ? verdict.targets : verdict.kind === 'offerUsername' ? [verdict.candidate] : [];
  const fields = group.fields.filter(({ visible }) => visible).flatMap((field) => {
    const { ref, type } = field;
    const role = known.find(({ refs }) => refs.includes(ref))?.role;
    const guess = opinion?.fields.find((one) => one.ref === ref);
    const holds = type === 'password' && role !== 'oneTimeCode' && guess?.is !== 'oneTimeCode'
      ? password(field, purpose, guess?.newPassword ?? 0)
      : role === 'username' ? 'identity' : role === 'oneTimeCode' ? 'code'
        : guess ? guess.confidence >= FIELD ? contents[guess.is] : null
          // Without the model, only what the field itself says.
          : purpose === 'recovery' && (type === 'email' || field.autocomplete.includes('username')) ? 'identity' : null;
    return holds ? [{ ref, holds }] : [];
  });
  return {
    operation: purpose ? operations[purpose] : null,
    flow: flowOf(purpose, (content) => fields.some(({ holds }) => holds === content)),
    sure, fields,
  };
}
