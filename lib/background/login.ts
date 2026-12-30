import { FillFlows, Turns, type Change, type Told } from '@kryptopass/fill-flow';
import { logger } from '@kryptopass/log';
import { reasonOf } from './fault';
import * as answers from './answers';
import { ask } from './host';
import { remember } from './identity';
import { note } from './journal';
import * as pages from './page';
import { asksForNew, passwordFlows } from './password';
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

// One thing at a time in each tab, whatever it is.
const turns = new Turns();
const passwords = passwordFlows(turns);
const typed = (tabId: number, origin: string, username: string) => void remember(tabId, origin, username).catch(() => {});
const flows = new FillFlows({
  inject: pages.inject, currentDocument: pages.currentDocument, scan: pages.scan, prepare: pages.prepare,
  placeOf: pages.placeOf, write: pages.write, watch: pages.watch,
  pause: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  find: storage.find, save: storage.save, close: storage.close,
  answered: answers.answered, remember: answers.remember, typed, consult, ask, tell, now: Date.now,
  isNew: asksForNew,
}, turns);

export async function begin(tabId: number): Promise<void> {
  log.info('gesture', { tab: tabId });
  warm();
  passwords.interrupt();
  if (await flows.begin(tabId)) await passwords.begin(tabId);
}

export const resume = (tabId: number, change?: Change) => flows.resume(tabId, change);
export const forget = (tabId: number) => flows.forget(tabId);
/** The new password of the tab is no longer in play. */
export const forgetNew = (tabId: number) => passwords.forget(tabId);
export async function navigating(tabId: number): Promise<void> {
  await Promise.all([flows.navigating(tabId), passwords.navigating(tabId)]);
}
/** The tab has loaded a page: maybe the one that refuses the new password. */
export const arrived = (tabId: number) => passwords.arrived(tabId);
/** The page says something else about it, or the user typed another. */
export const spoke = (tabId: number, ours: boolean) => ours ? passwords.spoke(tabId) : passwords.forget(tabId);
