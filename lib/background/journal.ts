import { browser } from 'wxt/browser';
import type { Judgement } from '@kryptopass/decision';
import { logger } from '@kryptopass/log';

const KEY = 'model:seen';
const KEPT = 200;
const log = logger('fill');
let writing: Promise<void> = Promise.resolve();

/** Notes each decision, to examine it. Neither the site nor the text of the
 * page is kept. */
export async function note(tab: number, { verdict, decision, opinions, asks }: Judgement, ms: number): Promise<void> {
  const seen = {
    rules: verdict.reasons, action: decision.action, why: decision.why, purpose: decision.purpose,
    forms: opinions.map(({ purposes: [best] }) => ({ purpose: best!.is, confidence: Math.round(best!.confidence * 100) })),
    ms: Math.round(ms),
  };
  const best = opinions[0]?.purposes[0];
  log.info('decided', {
    tab, action: decision.action, why: decision.why, purpose: decision.purpose, rules: verdict.reasons, asks,
    model: best?.is, confidence: best && best.confidence * 100, forms: opinions.length, ms,
  });
  writing = writing.catch(() => {}).then(async () => {
    const old: unknown = (await browser.storage.local.get(KEY))[KEY];
    await browser.storage.local.set({ [KEY]: [...(Array.isArray(old) ? old : []), seen].slice(-KEPT) });
  });
  await writing.catch(() => {});
}
