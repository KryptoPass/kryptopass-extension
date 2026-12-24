import { limits, type Field, type Group, type HeuristicsInput } from '@kryptopass/page-messages';
import type { Intent, Reason, Role, Target, Verdict } from './verdict';
export type { Intent, Reason, Role, Target, Verdict } from './verdict';

const signup = /\b(sign ?up|register|registration|create (a |an |my |your |new |free )*account|crear? (una |tu |mi |nueva |gratis )*cuenta|registr\w*|alta|join|get started|unete|comenzar)\b/;
const change = /\b(change password|cambiar (la )?contrasena|actualizar contrasena)\b/;
const recover = /\b(forgot|reset|recover\w*|recuper\w*|olvid\w*|restablec\w*)\b/;
const newsletter = /\b(newsletter|subscribe\w*|boletin|suscri\w*)\b/;
const login = /\b(sign ?in|log ?in|sign on|log on|iniciar? sesion|acceder|accede a tu cuenta|entrar)\b/;
const profile = /\b(first ?name|last ?name|full ?name|date of birth|birth ?date|nombre completo|apellido\w*|fecha de nacimiento|nome completo|data de nascimento)\b/;
const newPassword = /\b(new|confirm|repeat|retype|nueva|confirmar|repetir|repit\w*) ?(password|pass|contrasena|clave)\b/;
const code = /\b(verification code|codigo de (acceso|verificacion|seguridad))\b/;
const otpLabel = /\b(otp|totp|2fa|mfa|one time code)\b/;
const user = /\b((user|login)( ?(name|id))?|usuario|cuenta)\b/;
const email = /\b(e ?mail|correo)\b/;

function words(...parts: string[]): string {
  return parts.join(' ').replace(/([a-z])([A-Z])/g, '$1 $2').normalize('NFD')
    .replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ');
}

function signIn(text: string): boolean {
  const label = words(text).trim();
  // "Accede" alone is a sign-in action, but "Accede a promociones" is not.
  return label === 'accede' || login.test(label);
}

function signals(field: Field) {
  const label = words(field.name, field.id, field.placeholder, field.label);
  const tokens = field.autocomplete;
  const secret = field.type === 'password';
  const fresh = tokens.includes('new-password') || newPassword.test(label)
    || (secret && /\b(new|repeat|confirm|nueva|repetir|repit\w*)\b/.test(label));
  const strongCode = tokens.includes('one-time-code') || otpLabel.test(label);
  const otp = strongCode || code.test(label)
    || (/\b(code|codigo)\b/.test(label) && field.inputMode === 'numeric'
      && field.maxLength !== null && field.maxLength >= 4 && field.maxLength <= 8);
  const username = tokens.includes('username') || user.test(label);
  const mail = field.type === 'email' || tokens.includes('email') || email.test(label);
  const password = secret || tokens.includes('current-password');
  const conflict = (password && (!secret || otp || tokens.includes('username') || tokens.includes('email')))
    || (otp && (field.type === 'email' || tokens.includes('email') || tokens.includes('username')))
    || (field.type === 'search' && (otp || password || username));
  const role: Role | null = field.type === 'search' ? null
    : password ? 'password' : otp ? 'oneTimeCode' : username || mail ? 'username' : null;
  const explicit = tokens.some((t) => ['username', 'current-password', 'one-time-code'].includes(t));
  return { field, label, role, fresh, conflict, username, mail, explicit, strongCode };
}

function abstain(group: number | null, reason: Reason, intent: Intent = 'uncertain'): Verdict {
  return { kind: 'abstain', intent, group, reasons: [reason] };
}

function splitCode(group: Group, cells: ReturnType<typeof signals>[]): Verdict {
  const { id } = group;
  const heading = words(group.heading);
  const explicit = cells.some((s) => s.field.autocomplete.includes('one-time-code'));
  const [first, ...rest] = cells;
  if (!first || cells.length < 4 || cells.length > limits.codeCells || cells.length !== group.fields.length
    || /\b(captcha|pin|cvv|cvc)\b/.test(heading)
    || !(explicit || code.test(heading) || otpLabel.test(heading) || cells.some((s) => s.role === 'oneTimeCode'))
    || !cells.every(({ field, role, label }) =>
      field.maxLength === 1 && (field.type === 'text' || field.type === 'tel')
      && (role === null || role === 'oneTimeCode') && !/\b(captcha|pin|cvv|cvc)\b/.test(label)
      && field.autocomplete.every((token) => token === 'one-time-code' || token === 'off')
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
  const fields = group.fields.map(signals);
  const visible = fields.filter(({ field }) => field.visible);
  const password = visible.find((s) => s.role === 'password');
  const loginHeading = signIn(group.heading);
  const loginContext = loginHeading || signIn(group.submit);
  const proven = loginContext || fields.some((s) => s.field.autocomplete.includes('current-password'));
  // A help link can be nested inside the label of a credential.
  const labels = fields.map(({ label, role }) => proven && password && (role === 'username' || role === 'password')
    ? label.replace(/\b(forgot|olvid\w*)\b/g, '') : label);
  // Registration and recovery also use autocomplete=username. Only ignore
  // secondary actions when there is independent evidence of a sign-in.
  // "Sign in or create account": with just a username to give, the site itself
  // tells which one it is.
  const either = loginHeading && visible.length === 1 && visible[0]!.role === 'username';
  const heading = either ? words(group.heading).replace(signup, ' ') : group.heading;
  const intent = words(heading, group.submit, group.containerId, ...labels, ...(proven ? [] : group.actions));
  if (newsletter.test(intent)) return abstain(id, 'newsletter', 'other');
  if (recover.test(intent)) return abstain(id, 'conflictingSignals', 'recovery');
  if (change.test(intent)) return abstain(id, 'newPassword', 'passwordChange');
  if (signup.test(intent)) return abstain(id, 'conflictingSignals', 'signup');
  if (visible.some(({ field, label }) => profile.test(label)
    || field.autocomplete.some((token) => ['given-name', 'family-name', 'bday'].includes(token)))) {
    return abstain(id, 'conflictingSignals', 'signup');
  }
  if (fields.some((s) => s.fresh)) {
    const current = fields.some((s) => s.role === 'password' && !s.fresh);
    return abstain(id, 'newPassword', current ? 'passwordChange' : 'signup');
  }
  if (fields.filter((s) => s.role === 'password').length > 1) return abstain(id, 'multiplePasswords');
  if (fields.some((s) => s.conflict)) return abstain(id, 'conflictingSignals');
  if (visible.some((s) => s.field.maxLength === 1)) return splitCode(group, visible);

  const [identifier, secret] = visible;
  const inferred = visible.length === 2 && identifier?.field.type === 'text'
    && !identifier.role && secret?.role === 'password'
    && identifier.field.autocomplete.every((token) => token === 'off')
    && (proven || group.actions.some((action) => /^(sign in|log in|login|entrar)$/.test(words(action).trim())));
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

// A password that opens no account, or one typed to be replaced.
const notAccount = /\b(pin|cvv|cvc|captcha|social security|ssn|licen[cs]e|passport)\b/;
const replaces = /\b(update|change|cambiar|actualizar) .*\b(password|contrasena|clave|profile|perfil|account|cuenta)\b/;
const aside = /\b(show|hide|toggle|mostrar|ocultar|ver|cancel\w*|back|clear|google|facebook|apple|microsoft|github|resend|reenviar)\b/;
const phone = /\b(phone|mobile|telefono|movil|celular)\b/;

/** What to offer to save of a form the user has just sent. It hands nothing
 * over and the user has the last word, so it asks for far less evidence than
 * filling: a password beside someone's name. All of `usernames` must hold the
 * same value, and so must all of `passwords`: a repeated one is a confirmation,
 * and a different one means that a password is being changed. */
export function accountFields(group: Group, action: string) {
  const purpose = words(group.heading, action);
  if (recover.test(purpose) || change.test(purpose) || replaces.test(purpose) || aside.test(words(action))) return;
  const fields = group.fields.filter((field) => field.visible && !field.empty).map(signals);
  const passwords = fields.filter(({ field }) => field.type === 'password');
  if (!passwords.length || passwords.length > 2 || passwords.some(({ label }) => notAccount.test(label))) return;
  const names = fields.filter(({ field, label, role }) => ['text', 'email', 'tel', 'number'].includes(field.type)
    && role !== 'oneTimeCode' && !profile.test(label) && !notAccount.test(label)
    && !field.autocomplete.some((token) => /-name$|^(bday|name|organization)|^address|postal|country/.test(token)));
  // The first kind there is, from the most to the least certain.
  const kinds = [
    names.filter((s) => s.field.autocomplete.includes('username')),
    names.filter((s) => s.username && !s.mail),
    names.filter((s) => s.mail),
    names.filter((s) => s.field.type === 'tel' || phone.test(s.label)),
    names.length === 1 ? names : [],
  ];
  const users = kinds.find((kind) => kind.length);
  if (!users) return;
  return { usernames: users.map((s) => s.field.ref), passwords: passwords.map((s) => s.field.ref) };
}
