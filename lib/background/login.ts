import { judge, type Judgement } from '@kryptopass/decision';
import type { Target, Verdict } from '@kryptopass/heuristics';
import { logger } from '@kryptopass/log';
import { complete, decide, record, type Location, type Session } from '@kryptopass/session';
import { Fault, reasonOf } from './fault';
import { ask } from './host';
import { note } from './journal';
import * as pages from './page';
import * as storage from './session';
import { consult, warm } from './zap';

const log = logger('fill');
const queues = new Map<number, Promise<void>>();
const active = new Map<number, AbortController>();
let choosing: AbortController | undefined;
let pendingChoice: { page: pages.Address; signal: AbortSignal } | undefined;
let cancelling: Promise<void> = Promise.resolve();

// Serialize storage changes per tab, but allow a gesture or navigation to
// interrupt an outstanding native request before its reply reaches the page.
function serial(tabId: number, fn: (signal: AbortSignal) => Promise<void>, gesture = false) {
  const controller = new AbortController();
  if (gesture) {
    choosing?.abort();
    choosing = controller;
  }
  const previous = queues.get(tabId) ?? Promise.resolve();
  const next = previous.catch(() => {}).then(async () => {
    if (controller.signal.aborted) return;
    active.set(tabId, controller);
    try {
      await fn(controller.signal);
    } finally {
      active.delete(tabId);
    }
  }).finally(() => {
    if (choosing === controller) choosing = undefined;
    if (queues.get(tabId) === next) queues.delete(tabId);
  });
  queues.set(tabId, next);
  return next;
}

async function stop(address: pages.Address): Promise<void> {
  await storage.close(address.tabId);
  // A previous document may be suspended in the back/forward cache.
  void pages.watch(address, 1).catch(() => {});
}

function location(page: pages.Page): Location {
  return { origin: page.origin, documentId: page.documentId, step: page.snapshot.step };
}

function groupDescription(page: pages.Page, verdict: Verdict, targets: readonly Target[]) {
  const group = page.snapshot.input.groups.find((item) => item.id === verdict.group);
  return JSON.stringify(group?.fields.map(({ ref, type, name, autocomplete, maxLength, written, empty }) =>
    [type, name, autocomplete, maxLength, written, empty, targets.find((t) => t.refs.includes(ref))?.role]));
}

function decision(page: pages.Page, verdict: Verdict, previous?: Session) {
  const fields = page.snapshot.input.groups.flatMap((g) => g.fields);
  const written = fields.filter((field) => field.written).map(({ ref }) => ref);
  return decide(previous, location(page), verdict, Date.now(), written, occupied(page));
}

/** Fields with text that is not ours. */
function occupied(page: pages.Page): number[] {
  return page.snapshot.input.groups.flatMap((g) => g.fields)
    .filter((field) => !field.empty && !field.written).map(({ ref }) => ref);
}

/** One fresh scan after the wait. Never transfer the answer to a different
 * group or reinterpret an offer as permission to send additional fields. */
async function recheck(page: pages.Page, { verdict, asks, opinions }: Judgement, targets: readonly Target[],
  previous: Session | undefined, signal: AbortSignal) {
  const fresh = await pages.scan(page, !previous);
  if (signal.aborted || fresh.origin !== page.origin || fresh.documentId !== page.documentId) {
    throw new Fault('documentChanged');
  }
  // What was decided without the model is checked without it.
  const again = await judge(fresh.snapshot.input, !previous,
    async (group) => opinions.length ? consult(group, fresh.path) : null);
  const current = again.verdict;
  if (signal.aborted || again.asks !== asks || current.kind !== verdict.kind
    || current.intent !== verdict.intent || current.group !== verdict.group) throw new Fault('decisionChanged');
  const plan = decision(fresh, current, previous);
  if (plan.type !== 'request' || plan.targets.length !== targets.length
    || groupDescription(page, verdict, targets) !== groupDescription(fresh, current, plan.targets)) throw new Fault('fieldsChanged');
  return { page: fresh, targets: plan.targets };
}

async function handle(page: pages.Page, signal: AbortSignal, previous?: Session): Promise<void> {
  const { tabId, origin } = page;
  if (signal.aborted) return;
  const started = performance.now();
  const judgement = await judge(page.snapshot.input, !previous, (group) => consult(group, page.path));
  const { verdict, asks } = judgement;
  void note(tabId, judgement, performance.now() - started);
  if (signal.aborted) return;
  const plan = decision(page, verdict, previous);
  log.info('planned', {
    tab: tabId, step: page.snapshot.step, plan: plan.type, follows: Boolean(previous),
    ...(plan.type === 'request' && { gesture: plan.gesture, fields: plan.targets.map(({ role }) => role) }),
  });
  if (plan.type === 'wait') {
    await storage.save(tabId, plan.session);
    return pages.watch(page, plan.session.until);
  }
  if (plan.type !== 'request') {
    await stop(page);
    if (plan.type !== 'stop') {
      await cancelling;
      await ask({ type: 'notice', reason: plan.type }, signal);
    }
    return;
  }

  const fields = plan.targets.map(({ role }) => role);
  // Someone typed a username, or the page shows one. A code step may show the
  // address it was sent to, which can be another.
  const taken = occupied(page);
  const typed = plan.targets.find(({ role, refs }) => role === 'username' && taken.includes(refs[0]))?.refs[0];
  const who = typed ?? (!fields.includes('username') && (!previous || fields.includes('password')) ? 'page' : null);
  const ready = await pages.prepare(page, plan.targets.flatMap(({ refs }) => refs), who);
  if (!ready) throw new Fault('fieldsNotReady');
  // Text that is no username cannot choose an account, and it must not be lost
  // without asking.
  if (previous && ready.shown === false) {
    log.info('stopped', { tab: tabId, reason: 'userUnclear' });
    return stop(page);
  }
  const shown = ready.shown || null;
  const uncertain = ready.shown === false || (typed !== undefined && !shown);
  const gesture = plan.gesture === 'login' && uncertain ? 'change' : plan.gesture;
  // A form that may not be a sign-in: always ask, and with only a username
  // remember no permission either.
  const request = asks && gesture === 'login'
    ? fields.length === 1 && fields[0] === 'username' ? 'guess' : 'change' : gesture;
  const place = previous ? null : await pages.placeOf(tabId, ready.area).catch(() => null);
  if (signal.aborted) return stop(page);
  // Remove the prior state while Continue is outstanding. If the worker dies
  // mid-request, it cannot retry fields whose delivery is unknown.
  if (previous) {
    await storage.close(tabId);
    if (Date.now() >= previous.until) return stop(page);
  } else {
    await cancelling;
    if (signal.aborted) return stop(page);
    pendingChoice = { page, signal };
  }
  const reply = await ask(previous
    ? { type: 'continue', origin, ticket: previous.ticket, fields, shown }
    : { type: 'start', origin, fields, gesture: request, place, shown }, signal).finally(() => {
    if (pendingChoice?.signal === signal) pendingChoice = undefined;
  });
  const receivedAt = Date.now();
  if (signal.aborted || reply?.type !== 'values' || (request === 'guess' && !reply.values.username)) {
    return stop(page);
  }
  const checked = await recheck(page, judgement, plan.targets, previous, signal);
  const received = fields.filter((field) => Object.hasOwn(reply.values, field));
  // Never leave part of one account beside part of another.
  const keeps = plan.targets.some(({ role, refs }) => !received.includes(role)
    && refs.some((ref) => taken.includes(ref)));
  if (keeps || (gesture === 'change' && received.length !== fields.length)) {
    throw new Fault('incompleteReplacement');
  }
  const session = record(previous, location(checked.page), reply.ticket, fields, received, receivedAt);
  const writes = checked.targets.flatMap(({ role, refs }) => {
    const value = reply.values[role];
    if (value === undefined) return [];
    if (refs.length === 1) return [{ ref: refs[0], value }];
    if (role !== 'oneTimeCode' || value.length !== refs.length || !/^[0-9]+$/.test(value)) {
      throw new Fault('codeDoesNotFit');
    }
    return refs.map((ref, index) => ({ ref, value: value[index]! }));
  });
  if (writes.length) {
    const currentWho = typeof who === 'number'
      ? checked.targets.find(({ role }) => role === 'username')!.refs[0] : who;
    const current = await pages.prepare(checked.page, writes.map(({ ref }) => ref), currentWho);
    if (!current) throw new Fault('fieldsNotReady');
    if (current.shown !== ready.shown) throw new Fault('userChanged');
  }
  if (signal.aborted || Date.now() >= session.until) return stop(page);
  if (!complete(session)) await storage.save(tabId, session);
  if (signal.aborted || Date.now() >= session.until) return stop(page);
  if (writes.length && !await pages.write(checked.page, writes, session.until)) throw new Fault('writeFailed');
  log.info('filled', { tab: tabId, fields: received });
  if (complete(session)) return stop(page);
  if (!signal.aborted) await pages.watch(page, session.until);
}

function interrupt(tabId: number): void {
  if (pendingChoice?.page.tabId === tabId && !pendingChoice.signal.aborted) {
    pendingChoice = undefined;
    cancelling = ask({ type: 'cancel' }, new AbortController().signal).then(() => {}, () => {});
  }
  active.get(tabId)?.abort();
}

export async function navigating(tabId: number): Promise<void> {
  const operation = active.get(tabId);
  if (!operation || pendingChoice?.page.tabId !== tabId) return;
  const { documentId } = pendingChoice.page;
  const current = await pages.currentDocument(tabId).catch(() => undefined);
  if (active.get(tabId) === operation && current !== documentId) interrupt(tabId);
}

export function begin(tabId: number): Promise<void> {
  // The next gesture may end in a notice instead of a Start. In that case
  // there is no new native chooser to dismiss the outstanding question.
  if (pendingChoice) interrupt(pendingChoice.page.tabId);
  active.get(tabId)?.abort();
  log.info('gesture', { tab: tabId });
  warm();
  return serial(tabId, async (signal) => {
    const old = await storage.find(tabId);
    if (old) await stop({ tabId, documentId: old.documentId });
    if (signal.aborted) return;
    const page = await pages.inject(tabId).then((address) => pages.scan(address, true)).catch((error: unknown) => {
      log.warn('unreadable', { tab: tabId, reason: reasonOf(error) });
      return undefined;
    });
    if (!page) {
      await cancelling;
      await ask({ type: 'notice', reason: 'blockedPage' }, signal);
      return;
    }
    try {
      await handle(page, signal);
    } catch (error) {
      await stop(page);
      if (!signal.aborted) throw error;
    }
  }, true);
}

type Change = pages.Address & { origin: string; step: number };

export function resume(tabId: number, change?: Change): Promise<void> {
  return serial(tabId, async (signal) => {
    const session = await storage.find(tabId);
    if (!session || signal.aborted) return;
    let address: pages.Address = { tabId, documentId: session.documentId };
    try {
      if (change) {
        if (change.documentId !== session.documentId || change.origin !== session.origin
          || change.step <= session.step) return;
      } else {
        const next = await pages.inject(tabId).catch(() => undefined);
        // Navigation can withdraw activeTab. End that login quietly.
        if (!next) return stop(address);
        address = next;
        if (address.documentId === session.documentId) return;
      }
      const page = await pages.scan(address);
      if (change && page.snapshot.step <= session.step) return;
      await handle(page, signal, session);
    } catch (error) {
      await stop(address);
      if (!signal.aborted) throw error;
    }
  });
}

export function forget(tabId: number): Promise<void> {
  interrupt(tabId);
  return serial(tabId, () => storage.close(tabId));
}
