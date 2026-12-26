import { abstain, type Evidence } from './evidence.ts';
import type { Signals } from './fields.ts';
import type { Role, Target, Verdict } from './verdict.ts';

type Assigned = Readonly<{ given: readonly (Signals & { role: Role })[]; inferred: boolean }>;

/** Which visible fields would take a value, once they are seen together. */
function assign({ group, visible, password, proven, offersLogin }: Evidence): Assigned {
  const roles = new Map(visible.map((s) => [s, s.role]));
  // A secondary email or a label mentioning a code cannot compete with
  // an explicit destination. Two declarations still require abstention.
  for (const role of ['username', 'oneTimeCode'] as const) {
    if (visible.some((s) => s.explicit && s.role === role)) {
      for (const s of visible) if (!s.explicit && s.role === role) roles.set(s, null);
    }
  }
  const [identifier, secret] = visible;
  const inferred = visible.length === 2 && identifier?.field.type === 'text'
    && !roles.get(identifier) && secret !== undefined && roles.get(secret) === 'password'
    && identifier.field.autocomplete.every((token) => token === 'off')
    && (proven || offersLogin);
  if (inferred) roles.set(identifier, 'username');
  // Beside a password, "verification code" often means an image CAPTCHA.
  if (password) {
    for (const s of visible) if (roles.get(s) === 'oneTimeCode' && !s.strongCode) roles.set(s, null);
  }
  const given = visible.flatMap((s) => {
    const role = roles.get(s);
    return role ? [{ ...s, role }] : [];
  });
  return { given, inferred };
}

/** What to fill in a form that nothing rules out. */
export function choose(evidence: Evidence): Verdict {
  const { group, manual, visible, password, loginHeading, loginContext, proven, offersLogin } = evidence;
  const { id } = group;
  const { given, inferred } = assign(evidence);
  const users = given.filter((s) => s.role === 'username');
  const codes = given.filter((s) => s.role === 'oneTimeCode');
  if (users.length > 1 || codes.length > 1) return abstain(id, 'ambiguousField');
  const recognized = proven || (password && group.source !== 'single') || codes[0]?.explicit || users[0]?.explicit;
  // Only the user's gesture may replace what a field already holds.
  if (!manual && recognized && given.some(({ field }) => !field.written)
    && given.every(({ field }) => field.editable && !field.empty && field.maxLength !== 0)) {
    return abstain(id, 'filledFields');
  }
  const eligible = given.filter(({ field }) =>
    field.editable && (field.empty || manual) && field.maxLength !== 0);
  const [first, ...rest] = eligible;
  if (!first) return abstain(id, 'ineligibleField');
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
  if (first.role === 'oneTimeCode' && !rest.length) {
    return {
      kind: 'match', intent: 'verification', group: id, reasons: [reason],
      targets: [{ refs: [first.field.ref], role: 'oneTimeCode' }],
    };
  }
  if (codes.length && !password) return abstain(id, 'conflictingSignals');
  const target = ({ field, role }: typeof first): Target => ({ refs: [field.ref], role });
  return {
    kind: 'match', intent: 'login', group: id, cue: proven || offersLogin,
    reasons: [account?.mail && !account.username && !password
      ? loginHeading ? 'heading' : 'action' : reason],
    targets: [target(first), ...rest.map(target)],
  };
}
