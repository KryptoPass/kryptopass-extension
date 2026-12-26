import { browser } from 'wxt/browser';

// The user sent in an earlier step, for a password that comes without one.
// It outlives the worker, which sleeps between steps, but never reaches the
// disk or a page. This is the only value of a form kept there: no secrets.
const lifetime = 5 * 60_000;
const key = (tabId: number) => `user:${tabId}`;
type Identity = { origin: string; username: string; until: number };
let queue: Promise<unknown> = Promise.resolve();

/** In order: a step may be sent right after the previous one. */
function next<T>(action: () => Promise<T>): Promise<T> {
  const result = queue.then(action);
  queue = result.catch(() => {});
  return result;
}

export function remember(tabId: number, origin: string, username: string): Promise<void> {
  const identity: Identity = { origin, username, until: Date.now() + lifetime };
  return next(() => browser.storage.session.set({ [key(tabId)]: identity }));
}

/** With `username`, only if no other user was sent in the meantime. */
export function drop(tabId: number, username?: string): Promise<void> {
  return next(async () => {
    const found = (await browser.storage.session.get(key(tabId)))[key(tabId)] as Identity | undefined;
    if (found && (username === undefined || found.username === username)) {
      await browser.storage.session.remove(key(tabId));
    }
  });
}

export function recall(tabId: number, origin: string): Promise<string | undefined> {
  return next(async () => {
    const found = (await browser.storage.session.get(key(tabId)))[key(tabId)] as Identity | undefined;
    if (!found) return;
    if (Date.now() >= found.until) {
      await browser.storage.session.remove(key(tabId));
      return;
    }
    return found.origin === origin ? found.username : undefined;
  });
}

/** `seen` is just an address on the page. What the user sent weighs more, but
 * two different addresses may mean that another account was chosen since. */
export function settle(sent: string | undefined, seen: string | null): string | undefined {
  if (!sent) return seen ?? undefined;
  if (seen && sent.includes('@') && sent.toLowerCase() !== seen.toLowerCase()) return;
  return sent;
}
