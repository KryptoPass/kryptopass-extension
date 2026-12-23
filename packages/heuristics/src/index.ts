import type { Field, Group, HeuristicsInput } from '@kryptopass/page-messages';
import type { Intent, Reason, Role, Target, Verdict } from './verdict';
export type { Intent, Reason, Role, Target, Verdict } from './verdict';

const signup = /\b(sign ?up|register|registration|create (an )?account|crear (una )?cuenta|registr\w*|alta|join|get started|unete|comenzar)\b/;
const change = /\b(change password|cambiar (la )?contrasena|actualizar contrasena)\b/;
const recover = /\b(forgot|reset|recover\w*|recuper\w*|olvid\w*|restablec\w*)\b/;
const newsletter = /\b(newsletter|subscribe\w*|boletin|suscri\w*)\b/;
const login = /\b(sign ?in|log ?in|iniciar? sesion|acceder|accede a tu cuenta|entrar)\b/;
const newPassword = /\b(new|confirm|repeat|retype|nueva|confirmar|repetir|repit\w*) ?(password|pass|contrasena|clave)\b/;
const code = /\b(otp|totp|2fa|mfa|one time code|verification code|codigo de (acceso|verificacion|seguridad))\b/;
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
  const otp = tokens.includes('one-time-code') || code.test(label)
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
  return { field, label, role, fresh, conflict, username, mail, explicit };
}

function abstain(group: number | null, reason: Reason, intent: Intent = 'uncertain'): Verdict {
  return { kind: 'abstain', intent, group, reasons: [reason] };
}

function interpret(group: Group): Verdict {
  const { id } = group;
  if (group.truncated) return abstain(id, 'truncatedGroup');
  const fields = group.fields.map(signals);
  const loginHeading = signIn(group.heading);
  const loginContext = loginHeading || signIn(group.submit);
  const proven = loginContext || fields.some((s) => s.field.autocomplete.includes('current-password'));
  // Registration and recovery also use autocomplete=username. Only ignore
  // secondary actions when there is independent evidence of a sign-in.
  const intent = words(group.heading, group.submit, ...fields.map((s) => s.label), ...(proven ? [] : group.actions));
  if (newsletter.test(intent)) return abstain(id, 'newsletter', 'other');
  if (recover.test(intent)) return abstain(id, 'conflictingSignals', 'recovery');
  if (change.test(intent)) return abstain(id, 'newPassword', 'passwordChange');
  if (signup.test(intent)) return abstain(id, 'conflictingSignals', 'signup');
  if (fields.some((s) => s.fresh)) {
    const current = fields.some((s) => s.role === 'password' && !s.fresh);
    return abstain(id, 'newPassword', current ? 'passwordChange' : 'signup');
  }
  if (fields.filter((s) => s.role === 'password').length > 1) return abstain(id, 'multiplePasswords');
  if (fields.some((s) => s.conflict)) return abstain(id, 'conflictingSignals');

  const visible = fields.filter(({ field }) => field.visible);
  const [identifier, secret] = visible;
  const inferred = proven && visible.length === 2 && identifier?.field.type === 'text'
    && !identifier.role && secret?.role === 'password' && !identifier.field.autocomplete.length;
  if (inferred) identifier.role = 'username';
  const users = visible.filter((s) => s.role === 'username');
  const codes = visible.filter((s) => s.role === 'oneTimeCode');
  const password = visible.find((s) => s.role === 'password');
  if (users.length > 1 || codes.length > 1 || codes.some((s) => s.field.maxLength === 1)) {
    return abstain(id, 'ambiguousField');
  }
  const targets = visible.filter((s) => s.role);
  const recognized = proven || (password && group.source !== 'single') || codes[0]?.explicit || users[0]?.explicit;
  if (recognized && targets.some(({ field }) => !field.written)
    && targets.every(({ field }) => field.editable && !field.empty && field.maxLength !== 0)) {
    return abstain(id, 'filledFields');
  }
  const eligible = targets.filter(({ field }) =>
    field.editable && (field.empty || field.written) && field.maxLength !== 0);
  // A change replaces a complete set. Never pair a new password with
  // a username the user edited or cleared after the previous fill.
  if (visible.some(({ field }) => field.written)
    && visible.some(({ field, role }) => role && (!field.written || !field.editable))) {
    return abstain(id, 'conflictingSignals');
  }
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
        candidate: { ref: account.field.ref, role: 'username' },
      };
    }
  }
  if (first.role === 'oneTimeCode' && eligible.length === 1) {
    return {
      kind: 'match', intent: 'verification', group: id, reasons: [reason],
      targets: [{ ref: first.field.ref, role: 'oneTimeCode' }],
    };
  }
  if (codes.length && !password) return abstain(id, 'conflictingSignals');
  const target = (s: typeof first): Target => ({ ref: s.field.ref, role: s.role! });
  return {
    kind: 'match', intent: 'login', group: id,
    reasons: [account?.mail && !account.username && !password
      ? loginHeading ? 'heading' : 'action' : reason],
    targets: [target(first), ...eligible.slice(1).map(target)],
  };
}

export function classify(input: HeuristicsInput): Verdict {
  if (input.incomplete) return abstain(null, 'incompleteScan');
  const results = input.groups.map(interpret);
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
