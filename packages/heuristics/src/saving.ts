import type { Group } from '@kryptopass/page-messages';
import { signIn } from './evidence.ts';
import { payment, read } from './fields.ts';
import {
  aside, change, newsletter, notAccount, phone, profile, recover, replaces, signup, words,
} from './words.ts';

/** It changes or recovers an account, instead of using or creating one. */
const altersAccount = (purpose: string) =>
  recover.test(purpose) || change.test(purpose) || replaces.test(purpose);

/** Choose a submitted pair for a local save prompt. All of `usernames` must hold the
 * same value, and so must all of `passwords`: a repeated one is a confirmation,
 * and a different one means that a password is being changed. Without `usernames`,
 * the user was given in an earlier step. */
export function accountFields(group: Group, action: string) {
  const purpose = words(group.heading, action);
  if (altersAccount(purpose) || aside.test(words(action))) return;
  // "Create account" beside a sign-in, not its own button: it sends nothing.
  if (action && !group.actions.includes(action) && signup.test(words(action))) return;
  const visible = read(group.fields.filter((field) => field.visible));
  const fields = read(group.fields.filter((field) => field.visible && !field.empty));
  if (fields.some((s) => payment(s.field) || s.conflict)) return;
  const passwords = fields.filter((s) => s.role === 'password');
  if (!passwords.length || passwords.length > 2 || passwords.some(({ label }) => notAccount.test(label))) return;
  const names = fields.filter(({ field, label, role, explicit }) => (role === 'username' || ['text', 'email', 'tel', 'number'].includes(field.type))
    && role !== 'oneTimeCode' && (explicit || !profile.test(label)) && !notAccount.test(label)
    && !field.autocomplete.some((token) => /-name$|^(bday|name|organization)|^address|postal|country/.test(token)));
  // The first kind there is, from the most to the least certain.
  const kinds = [
    names.filter((s) => s.explicit && s.username),
    names.filter((s) => s.username && !s.mail),
    names.filter((s) => s.mail),
    names.filter((s) => s.field.type === 'tel' || phone.test(s.label)),
    names.length === 1 ? names : [],
  ];
  const users = kinds.find((kind) => kind.length);
  if (!users) {
    // Several unclear names, or one still to be given, are not an earlier step.
    if (names.length || visible.some((s) => s.role === 'username' && s.field.empty)) return;
    return { usernames: [], passwords: passwords.map((s) => s.field.ref) };
  }
  return { usernames: users.map((s) => s.field.ref), passwords: passwords.map((s) => s.field.ref) };
}

/** The field of a submitted step that only asks for the user. `pressed` is
 * empty if it is not known which button was used. */
export function usernameStep(group: Group, pressed: string): number | undefined {
  if (group.truncated) return;
  const [only, ...others] = read(group.fields.filter((field) => field.visible));
  if (!only || others.length) return;
  const { field, label, role, conflict, explicit, username } = only;
  const purpose = words(group.heading, pressed, group.containerId, label);
  if (newsletter.test(purpose) || altersAccount(purpose) || aside.test(words(pressed))) return;
  if (conflict || payment(field) || field.empty || !['text', 'email', 'tel'].includes(field.type)
    || role === 'password' || role === 'oneTimeCode' || notAccount.test(label)) return;
  // A lone address may also be for a newsletter that we do not recognize.
  const context = signIn(group.heading) || signIn(pressed) || signup.test(words(group.heading, pressed));
  if (explicit || username || (context && !profile.test(label))) return field.ref;
}
