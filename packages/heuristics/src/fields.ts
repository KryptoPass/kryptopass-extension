import type { Field } from '@kryptopass/page-messages';
import type { Role } from './verdict.ts';
import {
  code, codeWord, confirmation, email, newPassword, otpLabel, secretWord, user, words,
} from './words.ts';

/** One compatible HTML field name, with optional section, address context
 * and trailing WebAuthn. A token buried in an invalid list is not a role. */
function credential(field: Field) {
  const { type, autocomplete: tokens } = field;
  let i = 0;
  if (tokens[i]?.startsWith('section-') && tokens[i] !== 'section-') i++;
  if (tokens[i] === 'shipping' || tokens[i] === 'billing') i++;
  const name = tokens[i++];
  if (tokens[i] === 'webauthn') i++;
  if (i !== tokens.length || type === 'search') return;
  if (name === 'username' && type !== 'password') return name;
  if (name === 'one-time-code' && type !== 'email') return name;
  if ((name === 'current-password' || name === 'new-password') && type === 'password') return name;
}

/** What each field says about itself. */
function signals(field: Field) {
  const label = words(field.name, field.id, field.placeholder, field.label);
  const tokens = field.autocomplete;
  const declared = credential(field);
  if (declared) {
    const username = declared === 'username';
    const strongCode = declared === 'one-time-code';
    const role: Role = username ? 'username' : strongCode ? 'oneTimeCode' : 'password';
    return {
      field, label, role, conflict: false,
      // Some sign-ups declare current-password on "Choose a password". The
      // declaration cannot outweigh a label that asks for a new one.
      fresh: declared === 'new-password' || (role === 'password' && newPassword.test(label)),
      username, mail: field.type === 'email', explicit: true, strongCode,
    };
  }
  const secret = field.type === 'password';
  const fresh = (secret && tokens.includes('new-password')) || newPassword.test(label)
    || (secret && confirmation.test(label));
  const strongCode = otpLabel.test(label);
  const otp = strongCode || code.test(label)
    || (codeWord.test(label) && field.inputMode === 'numeric'
      && field.maxLength !== null && field.maxLength >= 4 && field.maxLength <= 8);
  const username = user.test(label);
  const mail = field.type === 'email' || tokens.includes('email') || email.test(label);
  const conflict = (secret && (otp || tokens.includes('username') || tokens.includes('email')))
    || (!secret && tokens.includes('current-password')) || tokens.includes('one-time-code')
    || (otp && (field.type === 'email' || tokens.includes('email') || tokens.includes('username')))
    || (field.type === 'search' && (otp || username));
  const role: Role | null = field.type === 'search' ? null
    : secret ? 'password' : otp ? 'oneTimeCode' : username || mail ? 'username' : null;
  return { field, label, role, fresh, conflict, username, mail, explicit: false, strongCode };
}

export type Signals = ReturnType<typeof signals>;

/** "Show password" turns the field into plain text. Both its own name and its
 * label must still ask for the secret. */
function unmasked({ field, label, role, fresh, conflict }: Signals): boolean {
  return field.type === 'text' && !role && !fresh && !conflict && !user.test(label)
    && secretWord.test(words(field.name, field.id)) && secretWord.test(words(field.label, field.placeholder));
}

/** Some banks also mask the user, and each field has its own button to show it.
 * Only a user followed by its password, with nothing else, is read this way. */
export function read(fields: readonly Field[]) {
  const all = fields.map(signals);
  const visible = all.filter(({ field }) => field.visible);
  const secrets = visible.filter((s) => s.field.type === 'password' || unmasked(s));
  const [first, second, ...rest] = secrets;
  const asksUser = (s: Signals) => s.username && !secretWord.test(s.label);
  if (first && second && !rest.length && !first.explicit && !first.fresh && !first.conflict
    && asksUser(first) && !asksUser(second)) first.role = 'username';
  const [account, secret, ...others] = visible;
  if (account?.role === 'username' && secret && !others.length && unmasked(secret)) secret.role = 'password';
  return all;
}

export const payment = (field: Field) => field.autocomplete.some((t) => t.startsWith('cc-') || t.startsWith('transaction-'));
