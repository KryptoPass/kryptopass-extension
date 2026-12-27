import type { Address, Page } from '@kryptopass/fill-flow';
import { assign, fromPromise, setup } from 'xstate';
import type { Ports, Reason, Session } from './ports.ts';
import * as steps from './steps.ts';

export type Input = Readonly<{
  tabId: number;
  ports: Ports;
  cause: steps.Cause;
  /** Until KryptoPass has withdrawn the question before this one. */
  withdrawn(): Promise<void>;
  /** The question is open about this document, or no longer. */
  asking(document: string | undefined): void;
}>;
type Context = Input & {
  interrupted: boolean;
  /** It was already given once more after the page emptied it. */
  repeated: boolean;
  session?: Session;
  seen?: steps.Seen;
  reason?: Reason;
  given?: steps.Given;
  error?: unknown;
};
type Step = { input: Context };

/** Sites check what is written at once, or when they are left in peace. */
const SETTLES = 600;

async function look({ input: { tabId, ports, cause, session, seen } }: Step): Promise<steps.Seen | undefined> {
  let address: Address;
  if (cause === 'gesture') address = await ports.inject(tabId);
  else if (cause === 'settled') address = seen!.page;
  else {
    if (!session) return;
    // Navigation can withdraw activeTab: then there is nothing to look at.
    const found = await ports.inject(tabId).catch(() => undefined);
    if (!found || (cause === 'spoke' && found.documentId !== session.documentId)) return;
    address = found;
  }
  const page: Page | undefined = cause === 'gesture' ? await ports.scan(address, true)
    : await ports.scan(address, true).catch(() => undefined);
  return page && steps.look(ports, page, session);
}

/** From the gesture, or something that the page says, to the password written.
 * It ends when the page has nothing else to say: the next word begins it again. */
export const passwordMachine = setup({
  types: {
    context: {} as Context,
    input: {} as Input,
    events: {} as { type: 'interrupted' },
    output: {} as { error?: unknown },
  },
  actors: {
    find: fromPromise(({ input }: Step) => input.ports.find(input.tabId)),
    look: fromPromise(look),
    ask: fromPromise(async ({ input, signal }: Step & { signal: AbortSignal }) => {
      await input.withdrawn();
      if (signal.aborted) return 'cancelled';
      return steps.ask(input.ports, input.seen!, input.reason!, input.session, signal);
    }),
    write: fromPromise(({ input }: Step) => steps.write(input.ports, input.seen!, input.given!)),
    keep: fromPromise(async ({ input: { ports, tabId, session, seen } }: Step) => {
      await ports.save(tabId, session!);
      await ports.observe(seen!.page, seen!.form.fresh.map(({ ref }) => ref), session!.until);
    }),
    settle: fromPromise(({ input }: Step) => input.ports.pause(SETTLES)),
  },
  guards: { interrupted: ({ context }) => context.interrupted },
  actions: {
    interrupt: assign({ interrupted: true }),
    open: ({ context }) => context.asking(context.seen!.page.documentId),
    shut: ({ context }) => context.asking(undefined),
    wipe: ({ context }) => { context.given?.values.take(); },
    stop: ({ context }, why: 'cancelled' | 'fieldsChanged' | 'pageErases') =>
      context.ports.tell(context.tabId, { what: 'stopped', why }),
  },
}).createMachine({
  id: 'password',
  context: ({ input }) => ({ ...input, interrupted: false, repeated: false }),
  initial: 'finding',
  on: { interrupted: { actions: 'interrupt' } },
  states: {
    finding: {
      invoke: {
        src: 'find', input: ({ context }) => context,
        onDone: { target: 'looking', actions: assign({ session: ({ event }) => event.output }) },
        onError: { target: 'over', actions: assign({ error: ({ event }) => event.error }) },
      },
    },
    looking: {
      invoke: {
        src: 'look', input: ({ context }) => context,
        onDone: [
          { guard: ({ context, event }) => context.interrupted || !event.output, target: 'over' },
          { target: 'judging', actions: assign(({ context, event }) => ({
            seen: event.output!, reason: steps.reasonFor(context.cause, context.session, event.output!),
          })) },
        ],
        onError: { target: 'over', actions: assign({ error: ({ event }) => event.error }) },
      },
    },
    judging: {
      always: [
        // Empty again: the page does not want it, or it is not there yet.
        { guard: ({ context }) => context.reason === 'emptied' && context.repeated, target: 'over',
          actions: { type: 'stop', params: 'pageErases' } },
        { guard: ({ context }) => context.reason !== undefined, target: 'asking' },
        // Nothing to do, but from now on this is what the page says.
        { guard: ({ context }) => context.session !== undefined && context.session.origin === context.seen!.page.origin
            && context.session.operation === context.seen!.form.operation
            && context.session.documentId === context.seen!.page.documentId, target: 'keeping',
          actions: assign({ session: ({ context }) => ({ ...context.session!, said: context.seen!.said }) }) },
        { target: 'over' },
      ],
    },
    // KryptoPass answers at once, or shows its panel for as long as it takes.
    asking: {
      entry: 'open',
      exit: 'shut',
      on: { interrupted: { target: 'over', actions: 'interrupt' } },
      invoke: {
        src: 'ask', input: ({ context }) => context,
        onDone: [
          { guard: ({ context, event }) => event.output === 'expired' && context.reason === 'gesture', target: 'asking', reenter: true,
            actions: assign({ reason: 'new', session: undefined }) },
          { guard: ({ event }) => typeof event.output === 'string', target: 'over',
            actions: ({ context, event }) => context.ports.tell(context.tabId, {
              what: 'stopped', why: event.output === 'fieldsChanged' ? 'fieldsChanged' : 'cancelled',
            }) },
          { target: 'writing', actions: assign({ given: ({ event }) => event.output as steps.Given }) },
        ],
        onError: { target: 'over', actions: assign({ error: ({ event }) => event.error }) },
      },
    },
    writing: {
      invoke: {
        src: 'write', input: ({ context }) => context,
        onDone: [
          { guard: ({ event }) => event.output === 'fieldsChanged', target: 'over', actions: { type: 'stop', params: 'fieldsChanged' } },
          // The last one still does.
          { guard: ({ event }) => event.output === undefined, target: 'keeping', actions: assign({
            session: ({ context }) => ({ ...context.session!, said: context.seen!.said }), cause: 'settled',
          }) },
          { target: 'written', actions: [
            assign(({ context, event }) => {
              const { page, form, said } = event.output as steps.Seen;
              return {
                seen: event.output as steps.Seen,
                repeated: context.repeated || context.reason === 'emptied',
                session: {
                  origin: page.origin, documentId: page.documentId, operation: form.operation, said,
                  ticket: context.given!.ticket, until: context.ports.now() + steps.LIFETIME,
                },
              };
            }),
            ({ context: { ports, tabId, seen, reason } }) => ports.tell(tabId, {
              what: 'written', operation: seen!.form.operation, reason: reason!, count: seen!.form.fresh.length,
            }),
          ] },
        ],
        onError: { target: 'over', actions: assign({ error: ({ event }) => event.error }) },
      },
    },
    written: {
      entry: assign({ cause: 'settled', given: undefined }),
      invoke: {
        src: 'keep', input: ({ context }) => context,
        onDone: [{ guard: 'interrupted', target: 'over' }, { target: 'settling' }],
        onError: { target: 'over', actions: assign({ error: ({ event }) => event.error }) },
      },
    },
    settling: {
      on: { interrupted: { target: 'over', actions: 'interrupt' } },
      invoke: { src: 'settle', input: ({ context }) => context, onDone: 'looking', onError: 'over' },
    },
    keeping: {
      invoke: {
        src: 'keep', input: ({ context }) => context, onDone: 'over',
        onError: { target: 'over', actions: assign({ error: ({ event }) => event.error }) },
      },
    },
    over: { type: 'final', entry: 'wipe' },
  },
  output: ({ context }) => context.interrupted ? {} : { error: context.error },
});
