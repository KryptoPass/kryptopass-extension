import { browser } from 'wxt/browser';
import type { Hint, PageState, Start, Values } from '../protocol';
import { type Account, accountsFor } from './accounts';
import { notify } from './host';
import * as sessions from './session';

const SHOWN = 2;
const MORE = 'more';
const asking = new Set<number>();
const text = browser.i18n.getMessage;

/** Top frame only: other frames never get anything. */
async function inject(tabId: number) {
  const [frame] = await browser.scripting.executeScript({
    target: { tabId },
    files: ['/page.js'],
  });
  if (!frame?.result) throw new Error('page script returned nothing');
  return { documentId: frame.documentId, state: frame.result as PageState };
}

const start = (tabId: number, documentId: string, until: number): Promise<void> => {
  const message: Start = { type: 'start', until };
  return browser.tabs.sendMessage(tabId, message, { documentId });
};

async function choose(origin: string, accounts: Account[]): Promise<Account | undefined> {
  const last = await sessions.lastUsed(origin);
  if (accounts.length === 1 && accounts[0]?.id === last) return accounts[0];

  const sorted = accounts.toSorted((a, b) => Number(b.id === last) - Number(a.id === last));
  const title = text('fillIn', new URL(origin).hostname);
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

/** The user asked to fill this tab. */
export async function begin(tabId: number): Promise<void> {
  if (asking.has(tabId)) return;
  asking.add(tabId);
  try {
    await sessions.close(tabId);
    const page = await inject(tabId).catch(() => undefined);
    if (!page) return void (await notify(text('blockedPage')));
    const { origin, hints } = page.state;
    if (hints.length === 0) return void (await notify(text('noFields')));
    const accounts = accountsFor(origin);
    if (accounts.length === 0) {
      return void (await notify(text('noAccounts', new URL(origin).hostname)));
    }

    const account = await choose(origin, accounts);
    if (!account) return;
    await sessions.remember(origin, account.id);
    const { until } = await sessions.open(tabId, origin, account.id);
    // Bound to the document that was read: gone if the tab moved on meanwhile.
    await start(tabId, page.documentId, until);
  } finally {
    asking.delete(tabId);
  }
}

/** The tab loaded another page: go on only in the same origin. */
export async function resume(tabId: number): Promise<void> {
  const session = await sessions.find(tabId);
  if (!session) return;
  // Injection fails once the browser withdraws access to the tab.
  const page = await inject(tabId).catch(() => undefined);
  if (page?.state.origin !== session.origin) return sessions.close(tabId);
  await start(tabId, page.documentId, session.until);
}

/** Values for the fields a page offers; `origin` comes from the browser. */
export async function answer(tabId: number, origin: string, hints: Hint[]): Promise<Values> {
  const session = await sessions.find(tabId);
  if (!session || session.origin !== origin) return {};
  const account = accountsFor(origin).find(({ id }) => id === session.accountId);
  const values: Values = {};
  for (const hint of hints) {
    const value = account?.values[hint];
    if (value === undefined || session.given.includes(hint)) continue;
    values[hint] = value;
    session.given.push(hint);
  }
  await sessions.save(tabId, session);
  return values;
}

export const forget = sessions.close;
