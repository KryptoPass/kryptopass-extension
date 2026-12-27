import type { Field } from '@kryptopass/page-messages';
import { code, email, notSecret, otpLabel, recover, secretPart, user, words } from './words.ts';

const declares = ['current-password', 'new-password'];
const otherwise = ['username', 'email', 'one-time-code'];

/** The parts of a text before and after the first time it names a password. */
function around(text: string): readonly [string, string] | undefined {
  const at = text.search(secretPart);
  return at < 0 ? undefined : [text.slice(0, at), text.slice(at)];
}

/** Whether a field asks for a password, however it is drawn: "Show password"
 * leaves plain text, and some sites begin that way. One in plain text has to say
 * it twice, in two of its declaration, its name and its label. */
export function asksPassword(field: Field): boolean {
  if (field.type === 'password') return true;
  const { autocomplete } = field;
  if (field.type !== 'text' || field.maxLength === 1 || autocomplete.some((token) => otherwise.includes(token))) return false;
  const id = words(field.name, field.id);
  const label = words(field.label, field.placeholder);
  const all = `${id} ${label}`;
  if ([email, code, otpLabel, recover, notSecret].some((cue) => cue.test(all))) return false;
  const [named, labelled] = [around(id), around(label)];
  // In `password_user`, or in "User or password", the password is not what goes in.
  if ((named && user.test(named[1])) || (labelled && user.test(labelled[0]))) return false;
  return [autocomplete.some((token) => declares.includes(token)), named, labelled].filter(Boolean).length > 1;
}
