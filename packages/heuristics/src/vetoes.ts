import { abstain, type Evidence } from './evidence.ts';
import { payment } from './fields.ts';
import type { Reason, Verdict } from './verdict.ts';
import { change, newPassword, newsletter, profile, recover, signup } from './words.ts';

/** Something that rules out filling a form, or nothing to say. */
type Veto = (evidence: Evidence) => Verdict | undefined;

/** "Sign in", "Forgot?" and "Register", all plain buttons: the last two do not
 * say what the form is for, but nothing else proves that it is a sign-in. */
const against = ({ offersLogin, own }: Evidence, cue: RegExp): Reason =>
  offersLogin && !cue.test(own) ? 'secondaryAction' : 'conflictingSignals';

const cutShort: Veto = ({ group }) => {
  if (group.truncated) return abstain(group.id, 'truncatedGroup');
};

const asksPayment: Veto = ({ group, visible }) => {
  if (visible.some((s) => payment(s.field))) return abstain(group.id, 'conflictingSignals', 'other');
};

const isNewsletter: Veto = ({ group, intent }) => {
  if (newsletter.test(intent)) return abstain(group.id, 'newsletter', 'other');
};

const isRecovery: Veto = (evidence) => {
  const { group, intent, password } = evidence;
  // Asking for the password itself, "Forgot?" is usually just a link beside it.
  if (recover.test(intent)) {
    return abstain(group.id, password && !password.fresh ? 'secondaryAction' : against(evidence, recover), 'recovery');
  }
};

const isPasswordChange: Veto = ({ group, intent }) => {
  if (change.test(intent)) return abstain(group.id, 'newPassword', 'passwordChange');
};

const isSignup: Veto = (evidence) => {
  if (signup.test(evidence.intent)) return abstain(evidence.group.id, against(evidence, signup), 'signup');
};

const asksProfile: Veto = ({ group, visible }) => {
  if (visible.some(({ field, label, explicit }) => (!explicit && profile.test(label))
    || field.autocomplete.some((token) => ['given-name', 'family-name', 'bday'].includes(token)))) {
    return abstain(group.id, 'conflictingSignals', 'signup');
  }
};

const asksNewPassword: Veto = ({ group, fields, visible, password, loginContext }) => {
  // Some sites put new-password on both the user and the OTP. Only disregard
  // it there if a separate password is visible and we recognize the field.
  const possibleNew = fields.some((s) => s.fresh || (s.field.autocomplete.includes('new-password')
    && (!password || (s.role !== 'username' && !s.strongCode))));
  if (!possibleNew) return;
  const current = fields.some((s) => s.role === 'password' && !s.fresh);
  // Some sites declare new-password on their sign-in to avoid being filled.
  const only = visible.filter((s) => s.role === 'password').length === 1 && !current;
  if (only && loginContext && !visible.some(({ label }) => newPassword.test(label))) {
    return abstain(group.id, 'doubtfulDeclaration', 'signup');
  }
  return abstain(group.id, 'newPassword', current ? 'passwordChange' : 'signup');
};

const severalPasswords: Veto = ({ group, fields, password, loginContext }) => {
  const passwords = fields.filter((s) => s.role === 'password');
  if (passwords.length < 2) return;
  if (passwords.filter(({ field }) => field.visible).length !== 1) return abstain(group.id, 'multiplePasswords');
  // Chess.com keeps a hidden copy of the one it shows. Neither is new here.
  if (!loginContext || !password?.explicit) return abstain(group.id, 'hiddenPassword');
};

const contradicts: Veto = ({ group, fields }) => {
  if (fields.some((s) => s.conflict)) return abstain(group.id, 'conflictingSignals');
};

/** The first one to object decides the reason, so the order matters: from what
 * the form is for to what its fields ask. */
const vetoes: readonly Veto[] = [
  cutShort, asksPayment, isNewsletter, isRecovery, isPasswordChange, isSignup,
  asksProfile, asksNewPassword, severalPasswords, contradicts,
];

export function veto(evidence: Evidence): Verdict | undefined {
  for (const rule of vetoes) {
    const verdict = rule(evidence);
    if (verdict) return verdict;
  }
}
