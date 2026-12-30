import type { NewValues, Operation, Wanted } from '@kryptopass/connection';
import { judge, type Flow, type Judgement } from '@kryptopass/decision';
import { Once, type Page } from '@kryptopass/fill-flow';
import { wantsEmail } from '@kryptopass/heuristics';
import type { Field, Write } from '@kryptopass/page-messages';
import type { Ports, Reason, Said, Session } from './ports.ts';

/** As long as KryptoPass keeps the ticket. */
export const LIFETIME = 10 * 60_000;
const operations: Partial<Record<Flow, Operation>> = {
  create: 'create', changePassword: 'change', setPassword: 'reset',
};

/** The fields of a form that asks for a new password. */
export type Form = Readonly<{
  operation: Operation;
  /** The new one and its confirmation. */
  fresh: readonly Field[];
  current: Field | undefined;
  /** Who the account is for, in the form itself: the field the person is in, or
   * else the one that already says it. */
  user: Field | undefined;
}>;

/** Nothing if what was read asks for no new password. */
export function formOf(page: Page, reading: Judgement['reading']): Form | undefined {
  const operation = reading?.flow && operations[reading.flow];
  if (!operation) return;
  const group = page.snapshot.input.groups.find(({ fields }) =>
    reading.fields.some(({ ref, holds }) => holds === 'newPassword' && fields.some((field) => field.ref === ref)));
  if (!group || group.truncated) return;
  const holding = (content: string) => group.fields.filter((field) => field.editable && field.type !== 'search'
    && reading.fields.some(({ ref, holds }) => holds === content && ref === field.ref));
  const fresh = holding('newPassword').filter(({ type }) => type === 'password');
  const read = holding('identity');
  // Without the model, what the fields themselves declare.
  const users = read.length ? read : group.fields.filter(({ type, visible, editable, autocomplete }) => visible && editable
    && (type === 'email' || autocomplete.includes('username') || autocomplete.includes('email')));
  // More than a password and its confirmation is not understood.
  if (!fresh.length || fresh.length > 2) return;
  return { operation, fresh, current: holding('currentPassword')[0], 
    user: users.find(({ focused }) => focused) ?? users.find(({ empty }) => !empty) ?? users[0] };
}

/** Whether a gesture is about a new password and not about signing in. */
export function asksForNew(page: Page, { reading, asks, decision }: Judgement): boolean {
  return formOf(page, reading) !== undefined && (decision.action === 'nothing' || (asks && reading!.sure));
}

export type Seen = Readonly<{ page: Page; form: Form; said: Said }>;

/** Nothing if the page asks for no new password. A rule that only shows while it
 * is broken, in the message of the error, still counts when the message goes. */
export async function look(ports: Ports, page: Page, session?: Session): Promise<Seen | undefined> {
  const { reading } = await judge(page.snapshot.input, true, (group) => ports.consult(group, page.path));
  const form = formOf(page, reading);
  const said = form && await ports.listen(page, form.fresh.map(({ ref }) => ref));
  if (!said) return;
  const { rules } = said.rules;
  const known = !rules && session?.origin === page.origin && session.operation === form.operation;
  return { page, form, said: known ? { ...said, rules: session.said.rules } : said };
}

export type Cause =
  /** The user asks for it. */
  | 'gesture'
  /** The page says something else about the fields. */
  | 'spoke'
  /** The tab has loaded a page. */
  | 'arrived'
  /** Just after writing. */
  | 'settled';
const same = (a: Said, b: Said) => a.rules.rules === b.rules.rules && a.rules.excluded === b.rules.excluded;

/** What to ask KryptoPass for. Nothing if the password still does. */
export function reasonFor(cause: Cause, session: Session | undefined, { page, form, said }: Seen): Reason | undefined {
  if (cause === 'gesture') {
    // In another document the last one may already be somebody's: it is never replaced.
    return session?.operation === form.operation && session.origin === page.origin
      && session.documentId === page.documentId ? 'gesture' : 'new';
  }
  if (!session || session.origin !== page.origin || session.operation !== form.operation) return;
  const elsewhere = page.documentId !== session.documentId;
  // The page of a login already finished may load again by itself.
  if (cause === 'arrived' && !elsewhere) return;
  // One that was already marked before writing says nothing about it.
  if (said.invalid && (elsewhere || !session.said.invalid)) return 'refused';
  // Changing it often ends in the same form, empty.
  if (form.fresh.every(({ empty }) => empty)) return form.operation === 'change' && same(said, session.said) ? undefined : 'emptied';
  return same(said, session.said) ? undefined : 'rules';
}

export type Given = Readonly<{ ticket: string; values: Once<NewValues> }>;

export async function ask(ports: Ports, { page, form, said }: Seen, reason: Reason, session: Session | undefined,
  signal: AbortSignal): Promise<Given | 'cancelled' | 'expired' | 'fieldsChanged'> {
  const { operation, fresh, current, user } = form;
  const refs = [...(current ? [current] : []), ...fresh].map(({ ref }) => ref);
  // Whose it is: what was typed in the form or, without a field for it, what the page shows.
  const typed = operation === 'create' && user && !user.empty ? user.ref : null;
  const ready = await ports.prepare(page, refs, typed ?? (operation === 'create' && user ? null : 'page'));
  if (!ready) return 'fieldsChanged';
  const seen = ready.shown || null;
  // A sign-up in steps asks for the user in the first one, and may not show it again.
  const shown = operation === 'create' && !user
    ? await ports.userOf(page.tabId, page.origin, seen).catch(() => undefined) ?? null : seen;
  // The gesture in a user that was written here changes it, as when signing in.
  const asked = reason === 'gesture' || reason === 'new';
  const changes = asked && user?.focused && user.written;
  const wants: Wanted | null = operation === 'create' && user && (user.empty || changes)
    ? wantsEmail(user) ? 'email' : 'name' : null;
  // Beside the field the person is in: the others may be far. When it is the page
  // that speaks, off all of them, and of what it says under each one.
  const here = asked ? [user, current, ...fresh].find((field) => field?.focused) : undefined;
  const beside = here && await ports.prepare(page, [here.ref], null);
  const area = await ports.placeOf(page.tabId, (beside ?? ready).area).catch(() => null);
  const common = { origin: page.origin, page: said.rules, user: wants, place: area } as const;
  ports.tell(page.tabId, { what: 'asked', operation, reason });
  const answer = await ports.ask(reason === 'new'
    ? { ...common, type: 'propose', operation, shown }
    : { ...common, type: 'adjust', reason, ticket: session!.ticket }, signal);
  if (answer.type !== 'given') return answer.type;
  return { ticket: answer.ticket, values: new Once(answer.values) };
}

/** When the form is being redrawn, how long to wait before each new look. */
const LOOKS = [0, 200, 500] as const;

/** Writes what was given where the page asks for it now. Nothing if there was
 * nothing to write, because the last one still does. */
export async function write(ports: Ports, before: Seen, given: Given): Promise<Seen | 'fieldsChanged' | undefined> {
  const { username, newPassword, password } = given.values.take() ?? {};
  if (newPassword === undefined) return;
  for (const wait of LOOKS) {
    if (wait) await ports.pause(wait);
    const page = await ports.scan(before.page, true);
    if (page.origin !== before.page.origin || page.documentId !== before.page.documentId) return 'fieldsChanged';
    const seen = await look(ports, page);
    if (!seen || seen.form.operation !== before.form.operation) continue;
    const { fresh, current, user } = seen.form;
    const writes: Write[] = [
      ...(user && username !== undefined && (user.empty || user.written) ? [{ ref: user.ref, value: username }] : []),
      ...(current && password !== undefined && (current.empty || current.written) ? [{ ref: current.ref, value: password }] : []),
      ...fresh.map(({ ref }) => ({ ref, value: newPassword })),
    ];
    if (!await ports.prepare(page, writes.map(({ ref }) => ref), null)) continue;
    const refs = fresh.map(({ ref }) => ref);
    const written = await ports.write(page, writes, ports.now() + LIFETIME, refs);
    if (written === 'all') return seen;
  }
  return 'fieldsChanged';
}
