import type { Turns } from '@kryptopass/fill-flow';
import { logger } from '@kryptopass/log';
import { PasswordFlows, type Answer, type Told } from '@kryptopass/password-flow';
import { reply } from './host';
import { recall, settle } from './identity';
import * as pages from './page';
import { rulesAround } from './rules';
import * as storage from './password-session';
import { consult } from './zap';

export { asksForNew } from '@kryptopass/password-flow';
const log = logger('password');

function tell(tab: number, told: Told): void {
  switch (told.what) {
    case 'asked': return log.info('asked', { tab, operation: told.operation, reason: told.reason });
    case 'written': return log.info('written', { tab, operation: told.operation, reason: told.reason, count: told.count });
    case 'stopped': return log.info('stopped', { tab, reason: told.why });
  }
}

async function answer(request: Parameters<typeof reply>[0], signal: AbortSignal): Promise<Answer> {
  const got = await reply(request, signal);
  if (got.type === 'passwords') return { type: 'given', ticket: got.ticket, values: got.values };
  return { type: got.type === 'error' && got.error === 'expired' ? 'expired' : 'cancelled' };
}

export function passwordFlows(turns: Turns): PasswordFlows {
  return new PasswordFlows({
    inject: pages.inject, currentDocument: pages.currentDocument, scan: pages.scan, prepare: pages.prepare,
    userOf: async (tabId, origin, seen) => settle(await recall(tabId, origin), seen),
    placeOf: pages.placeOf, write: pages.write, observe: pages.observe,
    async listen(page, refs) {
      const around = await pages.around(page, refs);
      if (!around) return;
      const { rules } = await rulesAround(around);
      return { rules: { rules: rules.text, excluded: rules.excluded }, invalid: around.invalid };
    },
    consult, ask: answer, tell, now: Date.now,
    cancel: async () => { await reply({ type: 'cancel' }, new AbortController().signal); },
    find: storage.find, save: storage.save, close: storage.close,
    pause: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  }, turns);
}
