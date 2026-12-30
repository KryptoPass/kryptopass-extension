import type { Place, Reply, Request } from '@kryptopass/connection';
import type { Judgement, Opinion, Reading } from '@kryptopass/decision';
import type { Area, Group, Shown, Snapshot, Who, Write } from '@kryptopass/page-messages';
import type { Role } from '@kryptopass/heuristics';
import type { Session } from '@kryptopass/session';

export type Address = { tabId: number; documentId: string };
export type Page = Address & { origin: string; path: string; snapshot: Snapshot };
export type Ready = { area: Area | null; shown: Shown };

/** How much of what was sent the page took. */
export type Written = 'all' | 'some' | 'none';

/** What happened, for the log. */
export type Told =
  | { what: 'unreadable'; error: unknown }
  | { what: 'decided'; judgement: Judgement; ms: number }
  | { what: 'planned'; step: number; reading: Reading | null; answered: boolean; follows: boolean; plan: 'stop' | 'wait' | 'request' | 'noFields' | 'filledFields';
      gesture?: 'login' | 'change' | 'guess'; fields?: readonly Role[] }
  | { what: 'userUnclear' }
  | { what: 'filled'; fields: readonly Role[] }
  /** The page emptied something and got it once more. */
  | { what: 'mended'; fields: readonly Role[] };

/** What the flow needs from outside. */
export type Ports = Readonly<{
  /** The top document of the tab, ready to be read. */
  inject(tabId: number): Promise<Address>;
  currentDocument(tabId: number): Promise<string | undefined>;
  scan(address: Address, manual: boolean): Promise<Page>;
  /** Nothing if the fields changed. */
  prepare(page: Page, refs: number[], who: Who): Promise<Ready | undefined>;
  placeOf(tabId: number, area: Area | null): Promise<Place | null>;
  write(page: Page, writes: Write[], until: number): Promise<Written>;
  pause(ms: number): Promise<void>;
  watch(address: Address, until: number): Promise<void>;
  /** The opinion of the model. */
  consult(group: Group, path: string): Promise<Opinion | null>;
  /** Nothing if it was cancelled or the user has no account. */
  ask(request: Request, signal: AbortSignal): Promise<Reply | undefined>;
  find(tabId: number): Promise<Session | undefined>;
  save(tabId: number, session: Session): Promise<void>;
  close(tabId: number): Promise<void>;
  /** Whether the user already chose an account for this doubtful form. */
  answered(origin: string, form: string): Promise<boolean>;
  remember(origin: string, form: string): Promise<void>;
  /** The user typed this one. A sign-up may follow that never lets them type it. */
  typed(tabId: number, origin: string, username: string): void;
  /** The page asks for a new password: another flow takes the gesture. */
  isNew(page: Page, judgement: Judgement): boolean;
  now(): number;
  tell(tabId: number, told: Told): void;
}>;

/** Why the flow refuses to go on. */
export type Refused = 'fieldsNotReady' | 'documentChanged' | 'decisionChanged' | 'fieldsChanged' | 'userChanged'
  | 'incompleteReplacement' | 'codeDoesNotFit' | 'writeFailed'
  /** The page does not keep what is written in it. */
  | 'erased';

export class Refusal extends Error {
  readonly reason: Refused;

  constructor(reason: Refused) {
    super(reason);
    this.reason = reason;
  }
}

/** Gives the value once. It keeps the secrets out of the context of the
 * machine, which can be inspected and copied. */
export class Once<T> {
  #value: T | undefined;
  constructor(value: T) { this.#value = value; }
  take(): T | undefined {
    const value = this.#value;
    this.#value = undefined;
    return value;
  }
}
