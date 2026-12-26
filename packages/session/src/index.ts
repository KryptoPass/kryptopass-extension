import type { Role, Target, Verdict } from '@kryptopass/heuristics';
import { valuesOf } from '@kryptopass/operation';
import { asked } from './asked.ts';
export { asked, type Asked } from './asked.ts';

const lifetime = 120_000;
/** Only a sign-in gives anything yet, by itself or one piece of it. */
const roles: readonly Role[] = valuesOf('signIn');
export type Location = Readonly<{ origin: string; documentId: string; step: number }>;
/** What we did, and where. Never where the site is: the page says that. */
export type Session = Location & Readonly<{
  ticket: string;
  until: number;
  given: readonly Role[];
  missing: readonly Role[];
}>;

type Decision =
  | { type: 'stop' | 'noFields' | 'filledFields' }
  | { type: 'wait'; session: Session }
  | { type: 'request'; targets: readonly Target[]; gesture: 'login' | 'change' | 'guess' };

export function restore(raw: unknown, now: number): Session | undefined {
  if (!raw || typeof raw !== 'object') return;
  const x = raw as Partial<Session>;
  if (typeof x.ticket !== 'string' || !x.ticket.length || x.ticket.length > 256
    || typeof x.origin !== 'string' || !x.origin || typeof x.documentId !== 'string' || !x.documentId
    || typeof x.step !== 'number' || !Number.isSafeInteger(x.step) || x.step < 1
    || typeof x.until !== 'number' || !Number.isSafeInteger(x.until) || x.until <= now
    || x.until > now + lifetime || !Array.isArray(x.given) || !Array.isArray(x.missing)) return;
  const used = [...x.given, ...x.missing];
  if (used.length >= roles.length || new Set(used).size !== used.length
    || !used.every((role) => roles.includes(role))) return;
  return {
    ticket: x.ticket, origin: x.origin, documentId: x.documentId, step: x.step,
    until: x.until, given: x.given, missing: x.missing,
  };
}

/** What the page asks for, less what we already did. */
function pending(targets: readonly Target[], done: Session | undefined): readonly Target[] {
  return targets.filter(({ role }) => !done?.given.includes(role) && !done?.missing.includes(role));
}

export function decide(previous: Session | undefined, at: Location, verdict: Verdict, now: number,
  written: readonly number[], occupied: readonly number[]): Decision {
  if (previous && (at.origin !== previous.origin || now >= previous.until)) return { type: 'stop' };
  if (verdict.kind === 'offerUsername') {
    return previous ? { type: 'stop' }
      : { type: 'request', gesture: written.includes(verdict.candidate.refs[0]) ? 'change' : 'guess',
          targets: [verdict.candidate] };
  }
  if (verdict.kind === 'match') {
    const targets = pending(asked(verdict).targets, previous);
    const has = (list: readonly number[]) => ({ refs }: Target) => refs.some((ref) => list.includes(ref));
    // A typed username tells which account it is; a typed secret is about to
    // be lost, so the user chooses what replaces it.
    const change = targets.some(has(written))
      || targets.some((target) => target.role !== 'username' && has(occupied)(target));
    if (change && previous) return { type: 'stop' };
    if (targets.length) return { type: 'request', gesture: change ? 'change' : 'login', targets };
  }
  if (previous) return { type: 'wait', session: { ...previous, ...at } };
  return { type: verdict.reasons.includes('filledFields') ? 'filledFields' : 'noFields' };
}

/** Commit a host response before sending any values to the page. */
export function record(previous: Session | undefined, at: Location, ticket: string,
  requested: readonly Role[], received: readonly Role[], now: number): Session {
  return {
    origin: at.origin, documentId: at.documentId, step: at.step, ticket,
    until: previous?.until ?? now + lifetime,
    given: [...(previous?.given ?? []), ...received],
    missing: [...(previous?.missing ?? []), ...requested.filter((role) => !received.includes(role))],
  };
}

export function complete(session: Session): boolean {
  return session.given.length + session.missing.length === roles.length;
}
