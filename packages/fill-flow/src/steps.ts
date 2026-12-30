import type { Request, Values } from '@kryptopass/connection';
import { judge, type Judgement } from '@kryptopass/decision';
import type { Role, Target, Verdict } from '@kryptopass/heuristics';
import { valuesOf } from '@kryptopass/operation';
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
  if (typed !== undefined && shown) ports.typed(tabId, origin, shown);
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

/** How long to wait before each new look at a page that is being redrawn. */
const LOOKS = [0, 150, 350, 600] as const;

type Spot = Readonly<{ page: Page; targets: readonly Target[] }>;
type Before = Readonly<{ page: Page; judgement: Judgement; question: Question; previous: Session | undefined }>;

/** Where the page asks now for what the user has just given. A site may redraw
 * its form at any moment, so what counts is what it asks for and not which
 * element does it. The answer is never stretched to other fields. */
async function look(ports: Ports, { page, judgement, question, previous }: Before,
  received: readonly Role[]): Promise<Spot> {
  const { targets, who, shown, change } = question;
  const fresh = await ports.scan(page, !previous);
  if (fresh.origin !== page.origin || fresh.documentId !== page.documentId) throw new Refusal('documentChanged');
  // What was decided without the model is checked without it.
  const now = await judge(fresh.snapshot.input, !previous,
    async (group) => judgement.opinions.length ? ports.consult(group, fresh.path) : null);
  // The form is still there, but the user went to another one.
  const { group } = judgement.verdict;
  const moved = now.verdict.group !== group && fresh.snapshot.input.groups.some(({ id }) => id === group);
  const plan = planOf(fresh, now.verdict, previous, ports.now());
  if (moved || (now.asks && !judgement.asks) || plan.type !== 'request'
    || plan.targets.length !== targets.length
    || plan.targets.some(({ role }, index) => role !== targets[index]!.role)) throw new Refusal('decisionChanged');
  // Somebody typed during the question: that text is theirs.
  const had = occupied(page);
  const has = occupied(fresh);
  const filled = ({ refs }: Target, list: readonly number[]) => refs.some((ref) => list.includes(ref));
  if (plan.targets.some((target, index) => filled(target, has) && !filled(targets[index]!, had))
    || (plan.gesture === 'change' && !change)) throw new Refusal('fieldsChanged');
  // Never leave part of one account beside part of another.
  if (plan.targets.some((target) => !received.includes(target.role) && filled(target, has))) {
    throw new Refusal('incompleteReplacement');
  }
  const refs = plan.targets.filter(({ role }) => received.includes(role)).flatMap((target) => target.refs);
  if (refs.length) {
    const user = plan.targets.find(({ role }) => role === 'username');
    // A redrawn form may lose the username that was typed: nothing to compare.
    const lost = typeof who === 'number' && !filled(user!, has);
    const ready = await ports.prepare(fresh, refs, lost ? null : typeof who === 'number' ? user!.refs[0] : who);
    if (!ready) throw new Refusal('fieldsNotReady');
    if (!lost && ready.shown !== shown) throw new Refusal('userChanged');
  }
  return { page: fresh, targets: plan.targets };
}

/** Looks again for a moment if the form is not there: it may be coming back. */
async function locate(ports: Ports, before: Before, received: readonly Role[]): Promise<Spot> {
  for (const [index, wait] of LOOKS.entries()) {
    if (wait) await ports.pause(wait);
    try {
      return await look(ports, before, received);
    } catch (error) {
      const passing = error instanceof Refusal && ['decisionChanged', 'fieldsNotReady'].includes(error.reason);
      if (!passing || index === LOOKS.length - 1) throw error;
    }
  }
  throw new Refusal('fieldsNotReady');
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

export type Checked = Readonly<{ spot: Spot; session: Session; values: Once<Values> }>;

export async function check(ports: Ports, before: Before, delivery: Delivery): Promise<Checked> {
  const { question: { fields, change }, previous } = before;
  const { ticket, received, at } = delivery;
  const values = delivery.values.take() ?? {};
  if (change && received.length !== fields.length) throw new Refusal('incompleteReplacement');
  const spot = await locate(ports, before, received);
  writesFor(spot.targets, values);
  const { origin, documentId, snapshot: { step } } = spot.page;
  // Nothing follows a recovery: its code comes by mail, and its password is new.
  const asked = before.judgement.decision.purpose === 'recovery' ? valuesOf('signIn') : fields;
  return { spot, session: record(previous, { origin, documentId, step }, ticket, asked, received, at), values: new Once(values) };
}

/** Whether everything went in, and what was given, to look at it once more. */
export type Written = Readonly<{ whole: boolean; values: Once<Values> }>;

export async function write(ports: Ports, before: Before, { spot, session, values }: Checked,
  received: readonly Role[]): Promise<Written> {
  const own = values.take() ?? {};
  const put = ({ page, targets }: Spot) => {
    const writes = writesFor(targets, own);
    return writes.length ? ports.write(page, writes, session.until) : 'all';
  };
  let done = await put(spot);
  // Redrawn just before writing. Only if nothing went in: never write twice.
  if (done === 'none') done = await put(await locate(ports, before, received));
  return { whole: done === 'all', values: new Once(own) };
}

/** When to look at what was written: most sites react at once. */
const CHECKS = [150, 350] as const;
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Some sites empty or redraw their fields when something is written. If the
 * page asks again for what was just given, give it once more. Says whether the
 * page has gone on in the meantime: to another document or to new fields. */
export async function mend(ports: Ports, before: Before, { spot, session }: Checked, written: Written,
  received: readonly Role[], signal: AbortSignal): Promise<'left' | 'next' | 'settled'> {
  const { tabId, origin, documentId } = before.page;
  const own = written.values.take() ?? {};
  // Never a code: a site that empties it has probably tried it already.
  const roles: readonly Role[] = received.filter((role) => role !== 'oneTimeCode');
  let { whole } = written;
  let again = false;
  let step = spot.page.snapshot.step;
  for (const wait of roles.length ? CHECKS : []) {
    await ports.pause(wait);
    if (signal.aborted) return 'settled';
    const fresh = await ports.scan(before.page, true).catch(() => undefined);
    // What a sign-in does: the next document speaks for itself.
    if (!fresh || fresh.origin !== origin || fresh.documentId !== documentId) {
      if (whole) return 'left';
      break;
    }
    ({ step } = fresh.snapshot);
    const { verdict } = await judge(fresh.snapshot.input, true,
      async (group) => before.judgement.opinions.length ? ports.consult(group, fresh.path) : null);
    const plan = planOf(fresh, verdict, undefined, ports.now());
    const asked = plan.type === 'request' ? plan.targets.filter(({ role }) => roles.includes(role)) : [];
    const has = occupied(fresh);
    const full = new Set(fresh.snapshot.input.groups.flatMap(({ fields }) => fields).filter(({ empty }) => !empty)
      .map(({ ref }) => ref));
    const empty = asked.filter(({ refs }) => !refs.some((ref) => full.has(ref)));
    if (!empty.length) continue;
    if (again) throw new Refusal('erased');
    const others = asked.filter(({ refs }) => refs.some((ref) => has.includes(ref)));
    // Only a username can be told apart: nobody else's password is replaced.
    if (others.some(({ role }) => role !== 'username')) break;
    const user = others[0]?.refs[0] ?? null;
    const refs = empty.flatMap((target) => target.refs);
    const ready = await ports.prepare(fresh, refs, user);
    if (!ready) continue;
    if (user !== null && !(ready.shown && same(ready.shown, own.username ?? ''))) break;
    if (signal.aborted) return 'settled';
    again = true;
    whole = await ports.write(fresh, writesFor(empty, own), session.until) === 'all';
    ports.tell(tabId, { what: 'mended', fields: empty.map(({ role }) => role) });
  }
  if (!whole) throw new Refusal('writeFailed');
  return step > spot.page.snapshot.step ? 'next' : 'settled';
}

export async function finish(ports: Ports, { page }: Before, received: readonly Role[], doubt: string | undefined): Promise<void> {
  ports.tell(page.tabId, { what: 'filled', fields: received });
  if (doubt !== undefined && received.length) await ports.remember(page.origin, doubt).catch(() => {});
}
