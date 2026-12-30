import type { NewValues, Operation, PageRules, Place, Request } from '@kryptopass/connection';
import type { Opinion } from '@kryptopass/decision';
import type { Address, Page, Ready, Written } from '@kryptopass/fill-flow';
import type { Area, Group, Who, Write } from '@kryptopass/page-messages';

/** What the page asks of the password, and whether it refuses what it has. */
export type Said = Readonly<{ rules: PageRules; invalid: boolean }>;

/** A password that was written and that the page has not taken yet. Never the
 * password itself. */
export type Session = Readonly<{
  origin: string; documentId: string; operation: Operation; ticket: string; until: number;
  /** What the page said when it was last looked at. */
  said: Said;
}>;

export type Answer =
  | { type: 'given'; ticket: string; values: NewValues }
  /** KryptoPass no longer knows the ticket: it was locked, or too late. */
  | { type: 'expired' }
  | { type: 'cancelled' };

/** What happened, for the log. */
export type Told =
  | { what: 'asked'; operation: Operation; reason: Reason }
  | { what: 'written'; operation: Operation; reason: Reason; count: number }
  | { what: 'stopped'; why: 'cancelled' | 'fieldsChanged' | 'pageErases' };
/** `new`: there was none. The rest, why the last one does not do. */
export type Reason = 'new' | Extract<Request, { type: 'adjust' }>['reason'];

/** What the flow needs from outside. */
export type Ports = Readonly<{
  inject(tabId: number): Promise<Address>;
  currentDocument(tabId: number): Promise<string | undefined>;
  scan(address: Address, manual: boolean): Promise<Page>;
  prepare(page: Page, refs: number[], who: Who): Promise<Ready | undefined>;
  /** Whose the account is, when its form does not ask: the user sent in an earlier
   * step, or else `seen`, the one that the page shows. */
  userOf(tabId: number, origin: string, seen: string | null): Promise<string | undefined>;
  placeOf(tabId: number, area: Area | null): Promise<Place | null>;
  /** `fresh`: those that hold the new password. */
  write(page: Page, writes: Write[], until: number, fresh: readonly number[]): Promise<Written>;
  /** Nothing if the fields are gone. */
  listen(page: Page, refs: readonly number[]): Promise<Said | undefined>;
  /** The page will speak up when what it says of these fields changes. */
  observe(page: Page, refs: readonly number[], until: number): Promise<void>;
  consult(group: Group, path: string): Promise<Opinion | null>;
  ask(request: Extract<Request, { type: 'propose' | 'adjust' }>, signal: AbortSignal): Promise<Answer>;
  /** Takes the question down. */
  cancel(): Promise<void>;
  find(tabId: number): Promise<Session | undefined>;
  save(tabId: number, session: Session): Promise<void>;
  close(tabId: number): Promise<void>;
  pause(ms: number): Promise<void>;
  now(): number;
  tell(tabId: number, told: Told): void;
}>;
