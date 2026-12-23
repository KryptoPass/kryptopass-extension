import { browser } from 'wxt/browser';
import { classify, type Target } from '@kryptopass/heuristics';
import { type Account, accountsFor } from './accounts';
import { notify as sendNotification } from './host';
import * as sessions from './session';
import * as pages from './page';

const SHOWN = 2;
const MORE = 'more';
const asking = new Set<number>();
const text = browser.i18n.getMessage;

export class NotificationError extends Error {}

async function notify(...args: Parameters<typeof sendNotification>) {
  try {
    return await sendNotification(...args);
  } catch {
    throw new NotificationError();
  }
}

async function choose(origin: string, accounts: Account[], offer: boolean): Promise<Account | undefined> {
  const last = await sessions.lastUsed(origin);
  if (!offer && accounts.length === 1 && accounts[0]?.id === last) return accounts[0];

  const sorted = accounts.toSorted((a, b) => Number(b.id === last) - Number(a.id === last));
  const title = text(offer ? 'offerUsername' : 'fillIn', new URL(origin).hostname);
  const buttons = (list: Account[]) => list.map(({ id, label }) => ({ key: id, label }));
  // A lone leftover goes straight in: "More…" would take the same room.
  const shown = sorted.length > SHOWN + 1 ? SHOWN : sorted.length;
  const rest = sorted.slice(shown);

  let key = await notify(title, '', [
    ...buttons(sorted.slice(0, shown)),
    ...(rest.length ? [{ key: MORE, label: text('more') }] : []),
  ]);
  if (key === MORE) key = await notify(title, '', buttons(rest));
  return accounts.find(({ id }) => id === key);
}

// A gesture, navigation and mutation can race across storage.session awaits.
const queues = new Map<number, Promise<void>>();
function serial(tabId: number, work: () => Promise<void>): Promise<void> {
  const previous = queues.get(tabId) ?? Promise.resolve();
  const next = previous.catch(() => {}).then(work).finally(() => {
    if (queues.get(tabId) === next) queues.delete(tabId);
  });
  queues.set(tabId, next);
  return next;
}

async function stop(address: pages.Address): Promise<void> {
  await sessions.close(address.tabId);
  await pages.watch(address, 1).catch(() => {}); // The document may already be gone.
}

async function deliver(page: pages.Page, account: Account, session: sessions.Session, targets: readonly Target[]) {
  const pending = targets.filter(({ role }) => !session.given.includes(role) && account.values[role]);
  if (!pending.length || Date.now() >= session.until) return 'stop';
  if (!await pages.prepare(page, pending.map(({ ref }) => ref))) return 'retry';
  // Persist the reservation before crossing the boundary. Even a missing reply
  // cannot authorize another copy of these values.
  session.given.push(...pending.map(({ role }) => role));
  await sessions.save(page.tabId, session);
  if (Date.now() >= session.until) return 'stop';
  const writes = pending.map(({ ref, role }) => ({ ref, value: account.values[role]! }));
  if (!await pages.write(page, writes, session.until)) return 'stop';
  await sessions.remember(session.origin, account.id);
  return session.given.length === 3 ? 'stop' : 'watch';
}

async function handle(page: pages.Page, until: number, previous?: sessions.Session, retry = true): Promise<void> {
  const { tabId, documentId, origin, snapshot } = page;
  if (Date.now() >= until || (previous && previous.origin !== origin)) return stop(page);
  const input = snapshot.input;
  const verdict = classify(input);
  if (import.meta.env.DEV) {
    console.debug('KryptoPass', previous ? 'resume' : 'gesture', verdict.kind, verdict.intent, verdict.reasons);
  }
  // A loading screen can retain a search bar or the previous, already filled
  // fields. Only a new step can end the session through an abstention.
  if (previous && verdict.kind === 'abstain' && !input.incomplete
    && verdict.intent === 'uncertain' && !input.groups.some((group) => group.truncated ||
      group.fields.some((f) => f.visible && f.editable && f.empty && f.type !== 'search'))) {
    await sessions.save(tabId, { ...previous, documentId, step: snapshot.step });
    return pages.watch(page, until);
  }
  if (verdict.kind === 'abstain' || (previous && verdict.kind === 'offerUsername')) {
    await stop(page);
    if (!previous) await notify(text('noFields'));
    return;
  }
  const accounts = accountsFor(origin);
  if (!accounts.length) {
    await stop(page);
    if (!previous) await notify(text('noAccounts', new URL(origin).hostname));
    return;
  }
  const account = previous ? accounts.find((item) => item.id === previous.accountId)
    : await choose(origin, accounts, verdict.kind === 'offerUsername');
  if (!account) return stop(page);
  const session: sessions.Session = {
    origin, documentId, step: snapshot.step, accountId: account.id, until, given: previous?.given ?? [],
  };
  const targets = verdict.kind === 'match' ? verdict.targets : [verdict.candidate];
  const result = await deliver(page, account, session, targets);
  if (result === 'retry' && retry && Date.now() < until) {
    const fresh = await pages.scan(page);
    if (fresh.origin === origin) return handle(fresh, until, previous, false);
  }
  if (result === 'watch') return pages.watch(page, until);
  return stop(page);
}

export async function begin(tabId: number): Promise<void> {
  if (asking.has(tabId)) return;
  asking.add(tabId);
  const until = Date.now() + sessions.LIFETIME_MS;
  try {
    await serial(tabId, async () => {
      const old = await sessions.find(tabId);
      if (old) await stop({ tabId, documentId: old.documentId });
      const page = await pages.inject(tabId).then(pages.scan).catch(() => undefined);
      if (!page) return void (await notify(text('blockedPage')));
      try {
        await handle(page, until);
      } catch (error) {
        await stop(page);
        throw error;
      }
    });
  } finally {
    asking.delete(tabId);
  }
}

type Change = pages.Address & { origin: string; step: number };

export function resume(tabId: number, change?: Change): Promise<void> {
  return serial(tabId, async () => {
    const session = await sessions.find(tabId);
    if (!session) return;
    let address: pages.Address = { tabId, documentId: session.documentId };
    try {
      if (change) {
        if (change.documentId !== session.documentId || change.origin !== session.origin
          || change.step <= session.step) return;
      } else {
        address = await pages.inject(tabId);
        if (address.documentId === session.documentId) return;
      }
      const page = await pages.scan(address);
      if (change && page.snapshot.step <= session.step) return;
      await handle(page, session.until, session);
    } catch {
      await stop(address);
    }
  });
}

const scheduled = new Map<number, ReturnType<typeof setTimeout>>();
export function changed(address: pages.Address, origin: string, step: number): void {
  const { tabId } = address;
  if (scheduled.has(tabId)) return;
  scheduled.set(tabId, setTimeout(() => {
    void resume(tabId, { ...address, origin, step }).finally(() => scheduled.delete(tabId));
  }, 100));
}

export function forget(tabId: number): Promise<void> {
  clearTimeout(scheduled.get(tabId));
  scheduled.delete(tabId);
  return serial(tabId, () => sessions.close(tabId));
}
