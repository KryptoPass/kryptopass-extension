import { browser } from 'wxt/browser';
import type { Judgement } from '@kryptopass/decision';

const KEY = 'model:seen';
const KEPT = 200;
let writing: Promise<void> = Promise.resolve();

/** Notes each decision, to examine it. Neither the site nor the text of the
 * page is kept. */
export async function note({ verdict, decision, opinions }: Judgement, ms: number): Promise<void> {
  const seen = {
    rules: verdict.reasons, action: decision.action, why: decision.why, purpose: decision.purpose,
    forms: opinions.map(({ purposes: [best] }) => ({ purpose: best!.is, confidence: Math.round(best!.confidence * 100) })),
    ms: Math.round(ms),
  };
  console.info('KryptoPass decision', JSON.stringify(seen));
  writing = writing.catch(() => {}).then(async () => {
    const old: unknown = (await browser.storage.local.get(KEY))[KEY];
    await browser.storage.local.set({ [KEY]: [...(Array.isArray(old) ? old : []), seen].slice(-KEPT) });
  });
  await writing.catch(() => {});
}
