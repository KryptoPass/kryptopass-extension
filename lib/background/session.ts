import { browser } from 'wxt/browser';
import type { Hint } from '../protocol';

const LIFETIME_MS = 2 * 60 * 1000;

/** One login in progress: a tab, an origin and an account, for two minutes. */
export interface Session {
  origin: string;
  accountId: string;
  until: number;
  /** Each kind of value is handed out once per gesture. */
  given: Hint[];
}

// `storage.session` stays in memory and outlives the service worker.
const key = (tabId: number) => `login:${tabId}`;

export async function open(tabId: number, origin: string, accountId: string): Promise<Session> {
  const session: Session = { origin, accountId, until: Date.now() + LIFETIME_MS, given: [] };
  await save(tabId, session);
  return session;
}

export async function find(tabId: number): Promise<Session | undefined> {
  const session = (await browser.storage.session.get(key(tabId)))[key(tabId)] as
    | Session
    | undefined;
  if (!session || Date.now() < session.until) return session;
  await close(tabId);
  return undefined;
}

export const save = (tabId: number, session: Session): Promise<void> =>
  browser.storage.session.set({ [key(tabId)]: session });

export const close = (tabId: number): Promise<void> => browser.storage.session.remove(key(tabId));

const lastKey = (origin: string) => `last:${origin}`;

/** The account last used in an origin since the browser started. */
export const lastUsed = async (origin: string): Promise<string | undefined> =>
  (await browser.storage.session.get(lastKey(origin)))[lastKey(origin)] as string | undefined;

export const remember = (origin: string, accountId: string): Promise<void> =>
  browser.storage.session.set({ [lastKey(origin)]: accountId });
