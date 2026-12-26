import type { Group } from '@kryptopass/page-messages';
import { read, type Signals } from './fields.ts';
import type { Intent, Reason, Verdict } from './verdict.ts';
import { forgot, login, loginButton, loginOnly, signup, words } from './words.ts';

export function signIn(text: string): boolean {
  const label = words(text);
  // "Accede" alone is a sign-in action, but "Accede a promociones" is not.
  return loginOnly.test(label) || login.test(label);
}

/** What a form says, gathered once for all the rules. */
export type Evidence = Readonly<{
  group: Group;
  /** The user asked for it: what the fields already hold may be replaced. */
  manual: boolean;
  fields: readonly Signals[];
  visible: readonly Signals[];
  password: Signals | undefined;
  loginHeading: boolean;
  /** The title or the button say that it is a sign-in. */
  loginContext: boolean;
  /** `loginContext`, or a declared current password. */
  proven: boolean;
  /** One of its plain buttons is just "Sign in". */
  offersLogin: boolean;
  /** What the form says of itself. */
  own: string;
  /** The same, with its secondary actions if nothing proves a sign-in. */
  intent: string;
}>;

export function gather(group: Group, manual: boolean): Evidence {
  const fields = read(group.fields);
  const visible = fields.filter(({ field }) => field.visible);
  const password = visible.find((s) => s.role === 'password');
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
  return {
    group, manual, fields, visible, password, loginHeading, loginContext, proven, own,
    offersLogin: group.actions.some((action) => loginButton.test(words(action))),
    intent: proven ? own : words(own, ...group.actions),
  };
}

export function abstain(group: number | null, reason: Reason, intent: Intent = 'uncertain'): Verdict {
  return { kind: 'abstain', intent, group, reasons: [reason] };
}
