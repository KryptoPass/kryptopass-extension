import { limits, type Field, type Group, type HeuristicsInput } from '@kryptopass/page-messages';
import type { Intent, Reason, Role, Target, Verdict } from './verdict';
import {
  aside, change, code, codeWord, confirmation, email, forgot, login, loginButton, loginOnly, newsletter,
  newPassword, notAccount, notCode, otpLabel, phone, profile, recover, replaces, secretWord, signup, user, words,
} from './words';
export type { Intent, Reason, Role, Target, Verdict } from './verdict';

function signIn(text: string): boolean {
  const label = words(text);
  // "Accede" alone is a sign-in action, but "Accede a promociones" is not.
  return loginOnly.test(label) || login.test(label);
}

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

type Signals = ReturnType<typeof signals>;

/** "Show password" turns the field into plain text. Both its own name and its
 * label must still ask for the secret. */
function unmasked({ field, label, role, fresh, conflict }: Signals): boolean {
  return field.type === 'text' && !role && !fresh && !conflict && !user.test(label)
    && secretWord.test(words(field.name, field.id)) && secretWord.test(words(field.label, field.placeholder));
}

/** Some banks also mask the user, and each field has its own button to show it.
 * Only a user followed by its password, with nothing else, is read this way. */
function read(fields: readonly Field[]) {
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

const payment = (field: Field) => field.autocomplete.some((t) => t.startsWith('cc-') || t.startsWith('transaction-'));

function abstain(group: number | null, reason: Reason, intent: Intent = 'uncertain'): Verdict {
  return { kind: 'abstain', intent, group, reasons: [reason] };
}

function splitCode(group: Group, cells: ReturnType<typeof signals>[]): Verdict {
  const { id } = group;
  const heading = words(group.heading);
  const explicit = cells.some((s) => s.explicit && s.strongCode);
  const [first, ...rest] = cells;
  if (!first || cells.length < 4 || cells.length > limits.codeCells || cells.length !== group.fields.length
    || notCode.test(heading)
    || !(explicit || code.test(heading) || otpLabel.test(heading) || cells.some((s) => s.role === 'oneTimeCode'))
    || !cells.every(({ field, role, label, explicit: declared }) =>
      field.maxLength === 1 && (field.type === 'text' || field.type === 'tel')
      && (role === null || role === 'oneTimeCode') && !notCode.test(label)
      && (declared || field.autocomplete.every((token) => token === 'off'))
      && (explicit || field.inputMode === 'numeric' || field.type === 'tel'))) {
    return abstain(id, 'ambiguousField');
  }
  if (cells.some(({ field }) => !field.editable)) return abstain(id, 'ineligibleField');
  if (cells.some(({ field }) => !field.empty)) return abstain(id, 'filledFields');
  return {
    kind: 'match', intent: 'verification', group: id, reasons: [explicit ? 'autocomplete' : 'fieldLayout'],
    targets: [{ role: 'oneTimeCode', refs: [first.field.ref, ...rest.map((s) => s.field.ref)] }],
  };
}

function interpret(group: Group, manual: boolean): Verdict {
  const { id } = group;
  if (group.truncated) return abstain(id, 'truncatedGroup');
  const fields = read(group.fields);
  const visible = fields.filter(({ field }) => field.visible);
  const password = visible.find((s) => s.role === 'password');
  if (visible.some((s) => payment(s.field))) return abstain(id, 'conflictingSignals', 'other');
  const loginHeading = signIn(group.heading);
  const loginContext = loginHeading || signIn(group.submit);
  const proven = loginContext || visible.some((s) => s.explicit && s.role === 'password' && !s.fresh);
  // A help link can be nested inside the label of a credential.
  const labels = fields.map(({ label, role }) => proven && password && (role === 'username' || role === 'password')
    ? label.replace(forgot, '') : label);
  // Registration and recovery also use autocomplete=username. Only ignore
  // secondary actions when there is independent evidence of a sign-in.
  // "Sign in or create account": with just a username to give, the site itself
  // tells which one it is.
  const either = loginHeading && visible.length === 1 && visible[0]!.role === 'username';
  const heading = either ? words(group.heading).replace(signup, ' ') : group.heading;
  const own = words(heading, group.submit, group.containerId, ...labels);
  const intent = proven ? own : words(own, ...group.actions);
  // "Sign in", "Forgot?" and "Register", all plain buttons: the last two do not
  // say what the form is for, but nothing else proves that it is a sign-in.
  const offersLogin = group.actions.some((action) => loginButton.test(words(action)));
  const conflict = (cue: RegExp): Reason => offersLogin && !cue.test(own) ? 'secondaryAction' : 'conflictingSignals';
  if (newsletter.test(intent)) return abstain(id, 'newsletter', 'other');
  // Asking for the password itself, "Forgot?" is usually just a link beside it.
  if (recover.test(intent)) {
    return abstain(id, password && !password.fresh ? 'secondaryAction' : conflict(recover), 'recovery');
  }
  if (change.test(intent)) return abstain(id, 'newPassword', 'passwordChange');
  if (signup.test(intent)) return abstain(id, conflict(signup), 'signup');
  if (visible.some(({ field, label, explicit }) => (!explicit && profile.test(label))
    || field.autocomplete.some((token) => ['given-name', 'family-name', 'bday'].includes(token)))) {
    return abstain(id, 'conflictingSignals', 'signup');
  }
  // Some sites put new-password on both the user and the OTP. Only disregard
  // it there if a separate password is visible and we recognize the field.
  const possibleNew = fields.some((s) => s.fresh || (s.field.autocomplete.includes('new-password')
    && (!password || (s.role !== 'username' && !s.strongCode))));
  if (possibleNew) {
    const current = fields.some((s) => s.role === 'password' && !s.fresh);
    // Some sites declare new-password on their sign-in to avoid being filled.
    const only = visible.filter((s) => s.role === 'password').length === 1 && !current;
    if (only && loginContext && !visible.some(({ label }) => newPassword.test(label))) {
      return abstain(id, 'doubtfulDeclaration', 'signup');
    }
    return abstain(id, 'newPassword', current ? 'passwordChange' : 'signup');
  }
  const passwords = fields.filter((s) => s.role === 'password');
  if (passwords.length > 1) {
    if (passwords.filter(({ field }) => field.visible).length !== 1) return abstain(id, 'multiplePasswords');
    // Chess.com keeps a hidden copy of the one it shows. Neither is new here.
    if (!loginContext || !password?.explicit) return abstain(id, 'hiddenPassword');
  }
  if (fields.some((s) => s.conflict)) return abstain(id, 'conflictingSignals');
  if (visible.some((s) => s.field.maxLength === 1)) return splitCode(group, visible);

  // A secondary email or a label mentioning a code cannot compete with
  // an explicit destination. Two declarations still require abstention.
  for (const role of ['username', 'oneTimeCode'] as const) {
    if (visible.some((s) => s.explicit && s.role === role)) {
      for (const s of visible) if (!s.explicit && s.role === role) s.role = null;
    }
  }
  const [identifier, secret] = visible;
  const inferred = visible.length === 2 && identifier?.field.type === 'text'
    && !identifier.role && secret?.role === 'password'
    && identifier.field.autocomplete.every((token) => token === 'off')
    && (proven || group.actions.some((action) => loginButton.test(words(action))));
  if (inferred) identifier.role = 'username';
  // Beside a password, "verification code" often means an image CAPTCHA.
  if (password) {
    for (const item of visible) {
      if (item.role === 'oneTimeCode' && !item.strongCode) item.role = null;
    }
  }
  const users = visible.filter((s) => s.role === 'username');
  const codes = visible.filter((s) => s.role === 'oneTimeCode');
  if (users.length > 1 || codes.length > 1) {
    return abstain(id, 'ambiguousField');
  }
  const targets = visible.filter((s) => s.role);
  const recognized = proven || (password && group.source !== 'single') || codes[0]?.explicit || users[0]?.explicit;
  // Only the user's gesture may replace what a field already holds.
  if (!manual && recognized && targets.some(({ field }) => !field.written)
    && targets.every(({ field }) => field.editable && !field.empty && field.maxLength !== 0)) {
    return abstain(id, 'filledFields');
  }
  const eligible = targets.filter(({ field }) =>
    field.editable && (field.empty || manual) && field.maxLength !== 0);
  if (!eligible.length) return abstain(id, 'ineligibleField');
  const first = eligible[0]!;
  const reason = first.explicit ? 'autocomplete'
    : first.role === 'password' || inferred ? 'fieldLayout' : 'fieldLabel';
  const account = users[0];
  const isolated = group.source === 'single';
  if (isolated && !account && !first.explicit) return abstain(id, 'insufficientEvidence');
  if (!password && !codes.length && account && (isolated || (account.mail && !account.username))) {
    if (visible.length !== 1) return abstain(id, 'ambiguousField');
    if (!loginContext) {
      if (!account.field.focused) return abstain(id, 'insufficientEvidence');
      return {
        kind: 'offerUsername', intent: 'uncertain', group: id,
        reasons: [account.mail ? 'emailOnly' : 'insufficientEvidence'],
        candidate: { refs: [account.field.ref], role: 'username' },
      };
    }
  }
  if (first.role === 'oneTimeCode' && eligible.length === 1) {
    return {
      kind: 'match', intent: 'verification', group: id, reasons: [reason],
      targets: [{ refs: [first.field.ref], role: 'oneTimeCode' }],
    };
  }
  if (codes.length && !password) return abstain(id, 'conflictingSignals');
  const target = (s: typeof first): Target => ({ refs: [s.field.ref], role: s.role! });
  return {
    kind: 'match', intent: 'login', group: id,
    reasons: [account?.mail && !account.username && !password
      ? loginHeading ? 'heading' : 'action' : reason],
    targets: [target(first), ...eligible.slice(1).map(target)],
  };
}

/** `manual` is for the user's gesture: it may also target fields with text. */
export function classify(input: HeuristicsInput, manual: boolean): Verdict {
  if (input.incomplete) return abstain(null, 'incompleteScan');
  const results = input.groups.map((group) => interpret(group, manual));
  const candidates = results.filter((result) => result.kind !== 'abstain');
  if (!candidates.length) {
    return results.length === 1 ? results[0]! : abstain(null, 'insufficientEvidence');
  }
  if (candidates.length === 1) return candidates[0]!;
  const focused = input.groups.find((group) => group.fields.some((field) => field.focused));
  const winner = candidates.find((result) => result.group === focused?.id);
  return winner ? { ...winner, reasons: [...winner.reasons, 'focusTieBreak'] }
    : abstain(null, 'ambiguousGroup');
}

/** Choose a submitted pair for a local save prompt. All of `usernames` must hold the
 * same value, and so must all of `passwords`: a repeated one is a confirmation,
 * and a different one means that a password is being changed. Without `usernames`,
 * the user was given in an earlier step. */
export function accountFields(group: Group, action: string) {
  const purpose = words(group.heading, action);
  if (recover.test(purpose) || change.test(purpose) || replaces.test(purpose) || aside.test(words(action))) return;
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
  if (newsletter.test(purpose) || recover.test(purpose) || change.test(purpose) || replaces.test(purpose)
    || aside.test(words(pressed))) return;
  if (conflict || payment(field) || field.empty || !['text', 'email', 'tel'].includes(field.type)
    || role === 'password' || role === 'oneTimeCode' || notAccount.test(label)) return;
  // A lone address may also be for a newsletter that we do not recognize.
  const context = signIn(group.heading) || signIn(pressed) || signup.test(words(group.heading, pressed));
  if (explicit || username || (context && !profile.test(label))) return field.ref;
}
