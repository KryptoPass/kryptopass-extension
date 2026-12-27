import { browser } from 'wxt/browser';
import type { Request } from '@kryptopass/connection';
import { logger } from '@kryptopass/log';
import type { SaveMessage } from '@kryptopass/page-messages';
import { SaveFlows, Secret } from '@kryptopass/save-flow';
import { reasonOf } from './fault';
import { ask } from './host';
import { drop, recall, remember, settle } from './identity';
import { forget, forgetNew } from './login';
import type { Address } from './page';

const log = logger('save');
/** How long the page watches for the sign-in to come back. */
const WATCH_MS = 60_000;

// The host handles requests concurrently. Wait for receipt before the next
// one, so a slow Offer cannot arrive after its Withdraw.
let delivery: Promise<unknown> = Promise.resolve();
function deliver(request: Request): void {
  delivery = delivery.then(() => ask(request, new AbortController().signal))
    .catch((error: unknown) => log.warn('undelivered', { request: request.type, reason: reasonOf(error) }));
}

const flows = new SaveFlows({
  // Target the current top frame. Its reply comes through runtime.onMessage
  // so that the browser, not the page, identifies the new document and site.
  probe(tabId, attempt, fresh) {
    void browser.tabs.sendMessage(tabId, { v: 1, type: 'progress', attempt, fresh }, { frameId: 0 }).catch(() => {});
  },
  offer({ tabId, fresh, ...account }) {
    log.info('offered', { fresh });
    deliver({ type: 'offer', ...account });
    // KryptoPass takes it from here.
    if (fresh) void forgetNew(tabId).catch(() => {});
  },
  withdraw() {
    log.info('withdrawn');
    deliver({ type: 'withdraw' });
  },
  // Not before: after a wrong password, only the password is asked again.
  settled: (tabId, username) => void drop(tabId, username).catch(() => {}),
});

export function progress(tabId: number): void {
  flows.probe(tabId);
}

export function tabClosed(tabId: number): void {
  flows.close(tabId);
  void drop(tabId).catch(() => {});
}

export function saving({ tabId, documentId }: Address, origin: string, message: SaveMessage): number | undefined {
  if (!/^https:\/\//.test(origin) && !/^http:\/\/localhost(:\d+)?$/.test(origin)) return;
  switch (message.type) {
    case 'named':
      log.debug('named', { tab: tabId });
      void remember(tabId, origin, message.username).catch(() => {});
      return;
    case 'submitted': {
      const { attempt, username, sure, password, fresh } = message;
      log.info('submitted', { tab: tabId, user: !username ? 'none' : sure ? 'field' : 'page' });
      // A different, manually typed login cannot inherit an earlier OTP ticket.
      void forget(tabId).catch(() => {});
      flows.submit({
        tabId, documentId, origin, attempt, fresh, password: new Secret(password),
        // Read it now: the tab may be closed before the question.
        username: sure && username ? Promise.resolve(username)
          : recall(tabId, origin).then((sent) => settle(sent, username)),
      });
      return;
    }
    default: {
      const { type, attempt } = message;
      const follows = flows.report(tabId, attempt, { type, documentId, origin });
      log.debug(type, { tab: tabId, follows });
      return follows ? Date.now() + WATCH_MS : undefined;
    }
  }
}
