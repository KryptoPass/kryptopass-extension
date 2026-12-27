/** Everything that may be noted about an event, besides its name. */
const keys = [
  'tab', 'step', 'ms', 'count', 'forms', 'confidence', 'asks', 'sure', 'action', 'why', 'purpose', 'rules',
  'model', 'plan', 'fields', 'operation', 'flow', 'holds', 'answered', 'gesture', 'request', 'answer', 'reason', 'user', 'follows',
  'texts', 'marks', 'others', 'accents', 'fresh',
] as const;
type Key = typeof keys[number];
const known: ReadonlySet<string> = new Set(keys);

/** Words written in our code, never any text: a `string` does not compile. */
type Word<T> = T extends string ? (string extends T ? never : T) : T;
type Words<T> = T extends readonly (infer W)[] ? readonly Word<W>[] : Word<T>;
type Value = string | number | boolean | readonly string[] | undefined;

export type Fields = Partial<Record<Key, Value>>;
export type Safe<F> = { [K in keyof F]: K extends Key ? Words<F[K]> : never };
export type Name<T extends string> = Word<T>;

export type Kept = string | number | boolean | readonly string[];

const word = (value: string) => /^[a-z]{1,32}$/i.test(value) ? value : '?';

/** The same rule again when it runs, for what the types cannot see. */
export function clean(fields: Readonly<Record<string, unknown>>): Record<string, Kept> {
  const kept: Record<string, Kept> = {};
  for (const [key, value] of Object.entries(fields)) {
    if (!known.has(key) || value === undefined) continue;
    if (typeof value === 'number') kept[key] = Math.round(value);
    else if (typeof value === 'boolean') kept[key] = value;
    else if (Array.isArray(value)) kept[key] = value.map((item) => word(String(item)));
    else kept[key] = word(String(value));
  }
  return kept;
}
