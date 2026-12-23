import { browser } from 'wxt/browser';
import { restore, type Session } from '@kryptopass/session';

// storage.session is restricted to trusted extension contexts by default.
const key = (tabId: number) => `login:${tabId}`;
export const close = (tabId: number) => browser.storage.session.remove(key(tabId));

export async function find(tabId: number) {
  const raw: unknown = (await browser.storage.session.get(key(tabId)))[key(tabId)];
  const session = restore(raw, Date.now());
  if (raw !== undefined && !session) await close(tabId);
  return session;
}

// Explicit projection: no values, snapshots or host messages in storage.
export async function save(tabId: number, session: Session): Promise<void> {
  const { origin, documentId, step, ticket, until, given, missing } = session;
  await browser.storage.session.set({ [key(tabId)]: {
    origin, documentId, step, ticket, until, given, missing,
  } });
}
