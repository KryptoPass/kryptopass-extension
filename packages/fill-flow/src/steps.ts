import type { Request, Values } from '@kryptopass/connection';
import { judge, type Judgement } from '@kryptopass/decision';
import type { Role, Target, Verdict } from '@kryptopass/heuristics';
import type { Who, Write } from '@kryptopass/page-messages';
import { decide, record, shape, type Session } from '@kryptopass/session';
import { Once, Refusal, type Page, type Ports, type Ready } from './ports.ts';

/** Fields with text that is not ours. */
function occupied(page: Page): number[] {
  return page.snapshot.input.groups.flatMap((g) => g.fields)
    .filter((field) => !field.empty && !field.written).map(({ ref }) => ref);
}

export function planOf(page: Page, verdict: Verdict, previous: Session | undefined, now: number) {
  const { origin, documentId, snapshot: { step, input } } = page;
  const written = input.groups.flatMap((g) => g.fields).filter((field) => field.written).map(({ ref }) => ref);
  return decide(previous, { origin, documentId, step }, verdict, now, written, occupied(page));
}
export type Plan = ReturnType<typeof planOf>;

export async function read(ports: Ports, page: Page, previous: Session | undefined) {
  const started = performance.now();
  const judgement = await judge(page.snapshot.input, !previous, (group) => ports.consult(group, page.path));
  ports.tell(page.tabId, { what: 'decided', judgement, ms: performance.now() - started });
  const plan = planOf(page, judgement.verdict, previous, ports.now());
  // The user's answer beats any doubt, but it only spares the question: what
  // may be filled was decided without it.
  const group = judgement.asks && page.snapshot.input.groups.find(({ id }) => id === judgement.verdict.group);
  const form = group ? shape(group) : undefined;
  const answered = form !== undefined && await ports.answered(page.origin, form).catch(() => false);
  ports.tell(page.tabId, {
    what: 'planned', step: page.snapshot.step, follows: Boolean(previous), plan: plan.type,
    reading: judgement.reading, answered,
    ...(plan.type === 'request' && { gesture: plan.gesture, fields: plan.targets.map(({ role }) => role) }),
  });
  return { judgement, plan, doubt: answered ? undefined : form };
}

/** What will be asked, and how the page was when it was decided. */
export type Question = Readonly<{
  request: Extract<Request, { type: 'start' | 'continue' }>;
  fields: readonly Role[];
  targets: readonly Target[];
  who: Who;
  shown: Ready['shown'];
  change: boolean;
}>;

/** Nothing if the page shows several users in a step that follows. */
export async function prepare(ports: Ports, page: Page, plan: Extract<Plan, { type: 'request' }>, asks: boolean,
  previous: Session | undefined): Promise<Question | undefined> {
  const { origin, tabId } = page;
  const { targets } = plan;
  const fields = targets.map(({ role }) => role);
  // Someone typed a username, or the page shows one. A code step may show the
  // address it was sent to, which can be another.
  const taken = occupied(page);
  const typed = targets.find(({ role, refs }) => role === 'username' && taken.includes(refs[0]))?.refs[0];
  const who: Who = typed ?? (!fields.includes('username') && (!previous || fields.includes('password')) ? 'page' : null);
  const ready = await ports.prepare(page, targets.flatMap(({ refs }) => refs), who);
  if (!ready) throw new Refusal('fieldsNotReady');
  // Text that is no username cannot choose an account, and it must not be lost
  // without asking.
  if (previous && ready.shown === false) return;
  const shown = ready.shown || null;
  const uncertain = ready.shown === false || (typed !== undefined && !shown);
  const gesture = plan.gesture === 'login' && uncertain ? 'change' : plan.gesture;
  const common = { fields, targets, who, shown: ready.shown, change: gesture === 'change' };
  if (previous) return { ...common, request: { type: 'continue', origin, ticket: previous.ticket, fields, shown } };
  // A form that may not be a sign-in: always ask, and with only a username
  // remember no permission either.
  const asked = asks && gesture === 'login'
    ? fields.length === 1 && fields[0] === 'username' ? 'guess' : 'change' : gesture;
  const place = await ports.placeOf(tabId, ready.area).catch(() => null);
  return { ...common, request: { type: 'start', origin, fields, gesture: asked, place, shown } };
}

export type Delivery = Readonly<{ ticket: string; received: readonly Role[]; at: number; values: Once<Values> }>;

/** Nothing if there is nothing to write. */
export async function ask(ports: Ports, { request, fields }: Question, signal: AbortSignal): Promise<Delivery | undefined> {
  const reply = await ports.ask(request, signal);
  if (reply?.type !== 'values') return;
  const { ticket, values } = reply;
  if (request.type === 'start' && request.gesture === 'guess' && !values.username) return;
  return { ticket, at: ports.now(), received: fields.filter((field) => Object.hasOwn(values, field)), values: new Once(values) };
}

function groupDescription(page: Page, verdict: Verdict, targets: readonly Target[]) {
  const group = page.snapshot.input.groups.find((item) => item.id === verdict.group);
  return JSON.stringify(group?.fields.map(({ ref, type, name, autocomplete, maxLength, written, empty }) =>
    [type, name, autocomplete, maxLength, written, empty, targets.find((t) => t.refs.includes(ref))?.role]));
}

/** One fresh scan after the wait. Never transfer the answer to a different
 * group or reinterpret an offer as permission to send additional fields. */
async function again(ports: Ports, page: Page, { verdict, asks, opinions }: Judgement, targets: readonly Target[],
  previous: Session | undefined) {
  const fresh = await ports.scan(page, !previous);
  if (fresh.origin !== page.origin || fresh.documentId !== page.documentId) throw new Refusal('documentChanged');
  // What was decided without the model is checked without it.
  const judgement = await judge(fresh.snapshot.input, !previous,
    async (group) => opinions.length ? ports.consult(group, fresh.path) : null);
  const current = judgement.verdict;
  if (judgement.asks !== asks || current.kind !== verdict.kind || current.intent !== verdict.intent
    || current.group !== verdict.group) throw new Refusal('decisionChanged');
  const plan = planOf(fresh, current, previous, ports.now());
  if (plan.type !== 'request' || plan.targets.length !== targets.length
    || groupDescription(page, verdict, targets) !== groupDescription(fresh, current, plan.targets)) {
    throw new Refusal('fieldsChanged');
  }
  return { page: fresh, targets: plan.targets };
}

/** A code for several fields, one digit in each. */
function writesFor(targets: readonly Target[], values: Values): Write[] {
  return targets.flatMap(({ role, refs }) => {
    const value = values[role];
    if (value === undefined) return [];
    if (refs.length === 1) return [{ ref: refs[0], value }];
    if (role !== 'oneTimeCode' || value.length !== refs.length || !/^[0-9]+$/.test(value)) {
      throw new Refusal('codeDoesNotFit');
    }
    return refs.map((ref, index) => ({ ref, value: value[index]! }));
  });
}

export type Checked = Readonly<{ page: Page; session: Session; writes: Once<Write[]> }>;

export async function check(ports: Ports, page: Page, judgement: Judgement, question: Question, delivery: Delivery,
  previous: Session | undefined): Promise<Checked> {
  const { targets, fields, who, shown, change } = question;
  const { ticket, received, at } = delivery;
  const values = delivery.values.take() ?? {};
  const taken = occupied(page);
  const checked = await again(ports, page, judgement, targets, previous);
  // Never leave part of one account beside part of another.
  const keeps = targets.some(({ role, refs }) => !received.includes(role) && refs.some((ref) => taken.includes(ref)));
  if (keeps || (change && received.length !== fields.length)) throw new Refusal('incompleteReplacement');
  const { origin, documentId, snapshot: { step } } = checked.page;
  const session = record(previous, { origin, documentId, step }, ticket, fields, received, at);
  const writes = writesFor(checked.targets, values);
  if (writes.length) {
    const currentWho = typeof who === 'number'
      ? checked.targets.find(({ role }) => role === 'username')!.refs[0] : who;
    const current = await ports.prepare(checked.page, writes.map(({ ref }) => ref), currentWho);
    if (!current) throw new Refusal('fieldsNotReady');
    if (current.shown !== shown) throw new Refusal('userChanged');
  }
  return { page: checked.page, session, writes: new Once(writes) };
}

export async function write(ports: Ports, { page, session, writes }: Checked, fields: readonly Role[],
  doubt: string | undefined): Promise<void> {
  const list = writes.take() ?? [];
  if (list.length && !await ports.write(page, list, session.until)) throw new Refusal('writeFailed');
  ports.tell(page.tabId, { what: 'filled', fields });
  if (doubt !== undefined && list.length) await ports.remember(page.origin, doubt).catch(() => {});
}
