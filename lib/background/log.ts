import { browser } from 'wxt/browser';
import { recent, start } from '@kryptopass/log';

export const LOG = 'log';

/** In memory: closing the browser forgets it. Pages cannot read it. */
export function startLog(): void {
  start(recent({
    read: async () => (await browser.storage.session.get(LOG))[LOG],
    write: (entries) => browser.storage.session.set({ [LOG]: entries }),
  }, (action, ms) => { setTimeout(action, ms); }));
}
