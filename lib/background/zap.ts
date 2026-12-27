import type { Opinion } from '@kryptopass/decision';
import { logger } from '@kryptopass/log';
import type { Group } from '@kryptopass/page-messages';
import { Fault, reasonOf } from './fault';
import { open, read } from './model';

const log = logger('zap');
const FORMS = 4;
const PATIENCE_MS = 1500;

/** The same form is asked about again just before writing on it. */
const recent = new Map<string, Opinion>();

/** `null` if the model is missing, broken or slow: then the rules decide. */
export async function consult(group: Group, path: string): Promise<Opinion | null> {
  const key = path + JSON.stringify(group, (name, value) =>
    ['focused', 'empty', 'written'].includes(name) ? undefined : value);
  const known = recent.get(key);
  if (known) return known;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const opinion = await Promise.race([read(group, path), new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Fault('slow')), PATIENCE_MS);
    })]);
    recent.set(key, opinion);
    if (recent.size > FORMS * 2) recent.delete(recent.keys().next().value!);
    return opinion;
  } catch (error) {
    log.warn('unavailable', { reason: reasonOf(error) });
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Loads it before the gesture. */
export function warm(): void {
  void open().catch((error: unknown) => log.warn('unavailable', { reason: reasonOf(error) }));
}
