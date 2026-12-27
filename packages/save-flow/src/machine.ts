import { assign, fromPromise, setup } from 'xstate';

export type Account = Readonly<{ origin: string; username: string; password: string }>;
/** What the flow needs from outside. None of them may throw. */
export type Ports = Readonly<{
  /** Ask the page of the tab whether the password is still there. */
  probe(tabId: number, attempt: string, fresh: boolean): void;
  /** `fresh`: a new password that KryptoPass gave, so the user may be empty. */
  offer(account: Account & { tabId: number; fresh: boolean }): void;
  withdraw(): void;
  /** The question is over: the user of an earlier step is no longer needed. */
  settled(tabId: number, username: string): void;
}>;
export type Submitted = Readonly<{
  tabId: number; documentId: string; origin: string; attempt: string; fresh: boolean;
  /** Nothing if it is not clear whose password it is. */
  username: Promise<string | undefined>;
  password: Secret;
}>;
type Place = { documentId: string; origin: string };
export type Evidence =
  /** The same document no longer asks for the password. */
  | { type: 'gone' } & Place
  /** The tab shows another document. */
  | { type: 'arrived' } & Place
  /** The sign-in is there again, or the user is typing in it. */
  | { type: 'returned' } & Place
  | { type: 'closed' }
  /** Another login takes its place. */
  | { type: 'replaced' };

/** Gives the value once. It stays out of the machine's context, which can be
 * inspected and copied. */
export class Secret {
  #value: string | undefined;
  constructor(value: string) { this.#value = value; }
  take(): string | undefined {
    const value = this.#value;
    this.#value = undefined;
    return value;
  }
}

/** One submitted login, from the button to the end of the question. */
export const saveMachine = setup({
  types: {
    context: {} as Submitted & { ports: Ports; name: string },
    input: {} as Submitted & { ports: Ports },
    events: {} as Evidence,
  },
  actors: {
    name: fromPromise(({ input }: { input: Promise<string | undefined> }) => input),
  },
  delays: { probe: 400, page: 15_000, rejection: 400, question: 60_000 },
  guards: {
    sameOrigin: ({ context, event }) => 'origin' in event && event.origin === context.origin,
    sameDocument: ({ context, event }) => 'origin' in event && event.origin === context.origin
      && event.documentId === context.documentId,
    otherDocument: ({ context, event }) => 'origin' in event && event.documentId !== context.documentId,
  },
  actions: {
    probe: ({ context }) => context.ports.probe(context.tabId, context.attempt, context.fresh),
    offer: ({ context: { tabId, fresh, origin, name, password, ports } }) => {
      const value = password.take();
      if (value !== undefined) ports.offer({ tabId, fresh, origin, username: name, password: value });
    },
    withdraw: ({ context }) => context.ports.withdraw(),
    settle: ({ context }) => context.ports.settled(context.tabId, context.name),
    wipe: ({ context }) => { context.password.take(); },
  },
}).createMachine({
  id: 'save',
  context: ({ input }) => ({ ...input, name: '' }),
  initial: 'submitted',
  states: {
    // Sent, but the page has not moved on yet.
    submitted: {
      initial: 'waiting',
      states: {
        waiting: { after: { probe: { target: 'waiting', reenter: true, actions: 'probe' } } },
      },
      after: { page: 'over' },
      on: {
        gone: { guard: 'sameDocument', target: 'advanced' },
        arrived: { guard: 'otherDocument', target: 'advanced' },
        returned: { guard: 'sameDocument', target: 'over' },
        closed: 'over',
        replaced: 'over',
      },
    },
    // Let the site show the sign-in again before asking anything. Redirects
    // do not start the wait again, and closing the tab does not end it.
    advanced: {
      after: { rejection: 'naming' },
      on: { returned: { guard: 'sameOrigin', target: 'over' }, replaced: 'over' },
    },
    naming: {
      invoke: {
        src: 'name',
        input: ({ context }) => context.username,
        onDone: [
          { guard: ({ context, event }) => context.fresh || Boolean(event.output), target: 'offered',
            actions: assign({ name: ({ event }) => event.output ?? '' }) },
          { target: 'over' },
        ],
        onError: 'over',
      },
      on: { returned: { guard: 'sameOrigin', target: 'over' }, replaced: 'over' },
    },
    offered: {
      entry: 'offer',
      after: { question: { target: 'over', actions: 'settle' } },
      on: {
        returned: { guard: 'sameOrigin', target: 'over', actions: 'withdraw' },
        replaced: { target: 'over', actions: 'withdraw' },
      },
    },
    over: { type: 'final', entry: 'wipe' },
  },
});
