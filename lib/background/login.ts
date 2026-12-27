import { FillFlows, type Change, type Told } from '@kryptopass/fill-flow';
import { logger } from '@kryptopass/log';
import { reasonOf } from './fault';
import * as answers from './answers';
import { ask } from './host';
import { note } from './journal';
import * as pages from './page';
import * as storage from './session';
import { consult, warm } from './zap';

const log = logger('fill');

function tell(tab: number, told: Told): void {
  switch (told.what) {
    case 'unreadable': return log.warn('unreadable', { tab, reason: reasonOf(told.error) });
    case 'decided': return void note(tab, told.judgement, told.ms);
    case 'userUnclear': return log.info('stopped', { tab, reason: 'userUnclear' });
    case 'filled': return log.info('filled', { tab, fields: told.fields });
    case 'mended': return log.info('mended', { tab, fields: told.fields });
    case 'planned': {
      const { step, reading, answered, follows, plan, gesture, fields } = told;
      return log.info('planned', { tab, step, operation: reading?.operation ?? 'unknown', flow: reading?.flow ?? 'none', sure: reading?.sure, answered,
        holds: reading?.fields.map(({ holds }) => holds), follows, plan, gesture, fields });
    }
  }
}

const flows = new FillFlows({
  inject: pages.inject, currentDocument: pages.currentDocument, scan: pages.scan, prepare: pages.prepare,
  placeOf: pages.placeOf, write: pages.write, watch: pages.watch,
  pause: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  find: storage.find, save: storage.save, close: storage.close,
  answered: answers.answered, remember: answers.remember, consult, ask, tell, now: Date.now,
});

export function begin(tabId: number): Promise<void> {
  log.info('gesture', { tab: tabId });
  warm();
  return flows.begin(tabId);
}

export const resume = (tabId: number, change?: Change) => flows.resume(tabId, change);
export const forget = (tabId: number) => flows.forget(tabId);
export const navigating = (tabId: number) => flows.navigating(tabId);
