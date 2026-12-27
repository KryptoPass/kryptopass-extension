import { configureSync, getConsoleSink, getLogger, type LogLevel, type Sink } from '@logtape/logtape';
import { entry, line } from './recent.ts';
import type { Fields, Name, Safe } from './safe.ts';
export { line, recent, type Entry, type Store } from './recent.ts';

const ROOT = 'kryptopass';
/** Who notes it. */
export type Part = 'fill' | 'save' | 'zap' | 'rules' | 'password' | 'host' | 'page';

type Note = <const W extends string, const F extends Fields>(what: Name<W>, fields?: F & Safe<F>) => void;
export type Log = Readonly<Record<'debug' | 'info' | 'warn' | 'error', Note>>;

/** Before `start`, what is noted goes nowhere. */
export function logger(part: Part): Log {
  const target = getLogger([ROOT, part]);
  const note = (level: LogLevel): Note => (what, fields) => target.emit({
    level, timestamp: Date.now(), message: [what], rawMessage: what, properties: fields ?? {},
  });
  return { debug: note('debug'), info: note('info'), warn: note('warning'), error: note('error') };
}

/** Everything goes to the console and to `kept`. */
export function start(kept: Sink): void {
  configureSync({
    reset: true,
    sinks: { console: getConsoleSink({ formatter: (record) => [`KryptoPass ${line(entry(record))}`] }), kept },
    loggers: [
      { category: ROOT, lowestLevel: 'debug', sinks: ['console', 'kept'] },
      { category: ['logtape', 'meta'], lowestLevel: 'error', sinks: ['console'] },
    ],
  });
}
