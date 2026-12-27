import { browser } from 'wxt/browser';
import type { Session } from '@kryptopass/password-flow';

// The ticket and what the page said, never the password. In memory, until the
// browser closes: the worker sleeps while the user finishes the form.
const key = (tabId: number) => `password:${tabId}`;
export const close = (tabId: number) => browser.storage.session.remove(key(tabId));

export async function find(tabId: number): Promise<Session | undefined> {
  const found = (await browser.storage.session.get(key(tabId)))[key(tabId)] as Session | undefined;
  if (found && Date.now() < found.until) return found;
  if (found) await close(tabId);
}

export async function save(tabId: number, { origin, documentId, operation, ticket, until, said }: Session): Promise<void> {
  await browser.storage.session.set({ [key(tabId)]: { origin, documentId, operation, ticket, until, said } });
}
