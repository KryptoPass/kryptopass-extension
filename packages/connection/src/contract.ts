import type { Value } from '@kryptopass/operation';

export type Field = Value;
export type Values = Partial<Record<Field, string>>;
/** The fields inside the browser's view, in screen pixels. */
export type Place = Readonly<{
  x: number; y: number; width: number; height: number; viewWidth: number; viewHeight: number;
}>;
/** `shown` is the user the page already shows, if any. */
export type Request =
  | { type: 'start'; origin: string; fields: readonly Field[]; gesture: 'login' | 'change' | 'guess'; place: Place | null; shown: string | null }
  | { type: 'cancel' }
  | { type: 'offer'; origin: string; username: string; password: string }
  | { type: 'withdraw' }
  | { type: 'continue'; origin: string; fields: readonly Field[]; ticket: string; shown: string | null }
  | { type: 'notice'; reason: 'noFields' | 'filledFields' | 'blockedPage' };

const failures = ['cancelled', 'noAccounts', 'expired', 'denied', 'unavailable', 'invalid'] as const;
export type Reply =
  | { type: 'values'; ticket: string; values: Values }
  | { type: 'done' }
  | { type: 'error'; error: typeof failures[number] };

const record = (x: unknown): x is Record<string, unknown> =>
  x !== null && typeof x === 'object' && !Array.isArray(x);

export function messageId(x: unknown): number | undefined {
  if (record(x) && typeof x.id === 'number' && Number.isInteger(x.id) && x.id > 0 && x.id <= 0xffffffff) {
    return x.id;
  }
}

export type Expected = Exclude<Request, { type: 'offer' }> | { type: 'offer' };

/** The caller has already matched the id on the same port. */
export function decode(request: Expected, raw: unknown): Reply | undefined {
  if (!record(raw)) return;
  const count = Object.keys(raw).length;
  if (raw.type === 'error' && count === 3) {
    const error = failures.find((code) => code === raw.error);
    return error && { type: 'error', error };
  }
  if (request.type !== 'start' && request.type !== 'continue') {
    if (raw.type === 'done' && count === 2) return { type: 'done' };
    return;
  }
  if (raw.type !== 'values' || count !== 4 || !record(raw.values)
    || typeof raw.ticket !== 'string' || !raw.ticket.length || raw.ticket.length > 256
    || (request.type === 'continue' && request.ticket !== raw.ticket)) return;
  const values: Values = {};
  for (const [key, value] of Object.entries(raw.values)) {
    const field = request.fields.find((name) => name === key);
    if (!field || typeof value !== 'string' || !value.length || value.length > 65536) return;
    values[field] = value;
  }
  return { type: 'values', ticket: raw.ticket, values };
}
