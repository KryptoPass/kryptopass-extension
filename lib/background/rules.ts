import { logger } from '@kryptopass/log';
import type { Around } from '@kryptopass/page-messages';
import { rulesOf, type Mark, type Rules } from '@kryptopass/password-rules';
import { reasonOf } from './fault';
import { marks } from './model';

const log = logger('rules');

/** What a page asks of a new password. Without the model, what it declares. */
export async function rulesAround({ title, texts, ...declared }: Around): Promise<{ rules: Rules; marks: readonly Mark[] }> {
  const started = performance.now();
  // Everything is read together, since a text explains the next one, but what
  // belongs to another field does not count.
  const said = await marks(title, texts.map(({ text }) => text)).catch((error: unknown) => {
    log.warn('unavailable', { reason: reasonOf(error) });
    return [];
  });
  const own = said.filter(({ text }) => !texts[text]?.other);
  const rules = rulesOf(own, declared);
  log.info('read', { texts: texts.length, marks: own.map(({ kind }) => kind), others: said.length - own.length,
    accents: rules.accents, ms: performance.now() - started });
  return { rules, marks: own };
}
