import type { LogRecord, Sink } from '@logtape/logtape';
import { clean, type Kept } from './safe.ts';

export type Entry = Readonly<{
  at: number; level: string; part: string; what: string; fields: Readonly<Record<string, Kept>>;
}>;
export interface Store {
  read(): Promise<unknown>;
  write(entries: readonly Entry[]): Promise<void>;
}

const KEPT = 400;
const TOGETHER_MS = 200;

export const entry = ({ timestamp, level, category, rawMessage, properties }: LogRecord): Entry => ({
  at: timestamp, level, part: category.at(-1) ?? '', what: String(rawMessage), fields: clean(properties),
});

/** One line, to read it or to paste it somewhere. */
export function line({ at, level, part, what, fields }: Entry): string {
  const date = new Date(at);
  const two = (value: number) => String(value).padStart(2, '0');
  const time = `${two(date.getHours())}:${two(date.getMinutes())}:${two(date.getSeconds())}.${String(date.getMilliseconds()).padStart(3, '0')}`;
  const facts = Object.entries(fields).map(([key, value]) => `${key}=${Array.isArray(value) ? value.join('+') : value}`);
  return [time, level.toUpperCase().padEnd(7), part.padEnd(5), what, ...facts].join(' ');
}

/** Keeps the last ones, also those of before the worker went to sleep. */
export function recent(store: Store, wait: (action: () => void, ms: number) => void): Sink {
  let fresh: Entry[] = [];
  let writing: Promise<void> | undefined;
  async function save(): Promise<void> {
    const old = await store.read();
    const added = fresh;
    fresh = [];
    await store.write([...(Array.isArray(old) ? old as Entry[] : []), ...added].slice(-KEPT));
  }
  return (record) => {
    fresh.push(entry(record));
    writing ??= new Promise<void>((resolve) => wait(resolve, TOGETHER_MS)).then(save).catch(() => {})
      .finally(() => { writing = undefined; });
  };
}
