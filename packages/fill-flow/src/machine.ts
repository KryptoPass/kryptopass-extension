import { complete, type Session } from '@kryptopass/session';
import type { Judgement } from '@kryptopass/decision';
import { assign, fromPromise, setup } from 'xstate';
import type { Address, Page, Ports } from './ports.ts';
import * as steps from './steps.ts';

/** The page says that it has new fields. */
export type Change = Address & { origin: string; step: number };
export type Input = Readonly<{
  tabId: number;
  ports: Ports;
  /** The user asked for it, or it continues a login that waits. */
  gesture: boolean;
  change?: Change;
  /** Until KryptoPass has withdrawn the question before this one. */
  withdrawn(): Promise<void>;
  /** The question of this fill is open, or no longer. */
  asking(open: boolean): void;
}>;
type Notice = 'noFields' | 'filledFields' | 'blockedPage';
type Context = Input & {
  /** Another gesture, a navigation or a new login: finish the step and stop. */
  interrupted: boolean;
  /** The document to release at the end. */
  address?: Address;
  previous?: Session;
  page?: Page;
  judgement?: Judgement;
  plan?: steps.Plan;
  /** The form that the user is asked about, because it is not clear. */
  doubt?: string;
  question?: steps.Question;
  delivery?: steps.Delivery;
  checked?: steps.Checked;
  written?: steps.Written;
  notice?: Notice;
  /** It is for a new password, not for this flow. */
  isNew?: boolean;
  error?: unknown;
};
type Step = { input: Context };

const before = ({ page, judgement, question, previous }: Context) =>
  ({ page: page!, judgement: judgement!, question: question!, previous });

/** Where the page comes from. `known` is a document that was already seen. */
async function open({ input: { tabId, ports, gesture, change, previous } }: Step): Promise<Page | Address | 'known' | undefined> {
  if (gesture) return ports.scan(await ports.inject(tabId), true);
  if (change) return ports.scan({ tabId, documentId: previous!.documentId }, false);
  // Navigation can withdraw activeTab. End that login quietly.
  const address = await ports.inject(tabId).catch(() => undefined);
  return address?.documentId === previous!.documentId ? 'known' : address;
}

/** One fill, from the gesture or the new step to the last write. The steps
 * that wait for the page or the storage always finish before another fill of
 * the tab begins; only a question is left halfway. */
export const fillMachine = setup({
  types: {
    context: {} as Context,
    input: {} as Input,
    events: {} as { type: 'interrupted' },
    output: {} as { error?: unknown; isNew?: boolean },
  },
  actors: {
    find: fromPromise(({ input }: Step) => input.ports.find(input.tabId)),
    release: fromPromise(async ({ input: { ports, tabId, address } }: Step) => {
      await ports.close(tabId);
      // A previous document may be suspended in the back/forward cache.
      if (address) void ports.watch(address, 1).catch(() => {});
    }),
    open: fromPromise(open),
    scan: fromPromise(({ input }: Step) => input.ports.scan(input.address!, false)),
    read: fromPromise(({ input }: Step) => steps.read(input.ports, input.page!, input.previous)),
    wait: fromPromise(async ({ input: { ports, tabId, page, plan } }: Step) => {
      if (plan?.type !== 'wait') return;
      await ports.save(tabId, plan.session);
      await ports.watch(page!, plan.session.until);
    }),
    prepare: fromPromise(async ({ input: { ports, page, plan, doubt, previous } }: Step) =>
      plan?.type === 'request' ? steps.prepare(ports, page!, plan, doubt !== undefined, previous) : undefined),
    // Remove the prior state while Continue is outstanding. If the worker dies
    // mid-request, it cannot retry fields whose delivery is unknown.
    claim: fromPromise(({ input }: Step) => input.previous ? input.ports.close(input.tabId) : input.withdrawn()),
    ask: fromPromise(({ input, signal }: Step & { signal: AbortSignal }) => steps.ask(input.ports, input.question!, signal)),
    check: fromPromise(({ input }: Step) => steps.check(input.ports, before(input), input.delivery!)),
    keep: fromPromise(async ({ input: { ports, tabId, checked } }: Step) => {
      const { session } = checked!;
      if (!complete(session)) await ports.save(tabId, session);
    }),
    write: fromPromise(async ({ input }: Step) => {
      const { received } = input.delivery!;
      const written = await steps.write(input.ports, before(input), input.checked!, received);
      if (written.whole) await steps.finish(input.ports, before(input), received, input.doubt);
      return written;
    }),
    mend: fromPromise(async ({ input, signal }: Step & { signal: AbortSignal }) => {
      const { received } = input.delivery!;
      const end = await steps.mend(input.ports, before(input), input.checked!, input.written!, received, signal);
      if (!signal.aborted && !input.written!.whole) await steps.finish(input.ports, before(input), received, input.doubt);
      return end;
    }),
    watch: fromPromise(({ input }: Step) => input.ports.watch(input.page!, input.checked!.session.until)),
    notify: fromPromise(async ({ input, signal }: Step & { signal: AbortSignal }) => {
      await input.withdrawn();
      if (!signal.aborted) await input.ports.ask({ type: 'notice', reason: input.notice! }, signal);
    }),
  },
  guards: {
    interrupted: ({ context }) => context.interrupted,
    /** Interrupted, or too late to use what was given. */
    late: ({ context: { interrupted, previous, checked, ports } }) => {
      const session = checked?.session ?? previous;
      return interrupted || (session !== undefined && ports.now() >= session.until);
    },
    finished: ({ context }) => complete(context.checked!.session),
  },
  actions: {
    interrupt: assign({ interrupted: true }),
    open: ({ context }) => { if (context.gesture) context.asking(true); },
    shut: ({ context }) => { if (context.gesture) context.asking(false); },
    unclear: ({ context }) => context.ports.tell(context.tabId, { what: 'userUnclear' }),
    // A value that was not used must not wait for the garbage collector.
    wipe: ({ context }) => {
      context.delivery?.values.take();
      context.checked?.values.take();
      context.written?.values.take();
    },
  },
}).createMachine({
  id: 'fill',
  context: ({ input }) => ({ ...input, interrupted: false }),
  initial: 'finding',
  on: { interrupted: { actions: 'interrupt' } },
  states: {
    finding: {
      invoke: {
        src: 'find', input: ({ context }) => context,
        onDone: [
          { guard: ({ context, event }) => context.gesture && event.output !== undefined, target: 'clearing',
            actions: assign({ address: ({ context, event }) => ({ tabId: context.tabId, documentId: event.output!.documentId }) }) },
          { guard: 'interrupted', target: 'over' },
          { guard: ({ context }) => context.gesture, target: 'opening' },
          // Nothing waits, or the page speaks of something already seen.
          { guard: ({ context: { change }, event: { output: session } }) => !session || (change !== undefined
              && (change.documentId !== session.documentId || change.origin !== session.origin
                || change.step <= session.step)), target: 'over' },
          { target: 'opening', actions: assign({
            previous: ({ event }) => event.output,
            address: ({ context, event }) => ({ tabId: context.tabId, documentId: event.output!.documentId }),
          }) },
        ],
        onError: { target: 'over', actions: assign({ error: ({ event }) => event.error }) },
      },
    },
    // A new gesture ends the login that was waiting.
    clearing: {
      invoke: {
        src: 'release', input: ({ context }) => context,
        onDone: [{ guard: 'interrupted', target: 'over' }, { target: 'opening' }],
        onError: { target: 'over', actions: assign({ error: ({ event }) => event.error }) },
      },
    },
    opening: {
      invoke: {
        src: 'open', input: ({ context }) => context,
        onDone: [
          { guard: ({ event }) => event.output === 'known', target: 'over' },
          { guard: ({ event }) => event.output === undefined, target: 'stopping' },
          { guard: ({ event }) => typeof event.output === 'object' && 'snapshot' in event.output, target: 'opened',
            actions: assign({ page: ({ event }) => event.output as Page, address: ({ event }) => event.output as Page }) },
          { target: 'scanning', actions: assign({ address: ({ event }) => event.output as Address }) },
        ],
        onError: [
          { guard: ({ context }) => context.gesture, target: 'notifying', actions: [
            assign({ notice: 'blockedPage' }),
            ({ context, event }) => context.ports.tell(context.tabId, { what: 'unreadable', error: event.error }),
          ] },
          { target: 'stopping', actions: assign({ error: ({ event }) => event.error }) },
        ],
      },
    },
    scanning: {
      invoke: {
        src: 'scan', input: ({ context }) => context,
        onDone: { target: 'opened', actions: assign({ page: ({ event }) => event.output, address: ({ event }) => event.output }) },
        onError: { target: 'stopping', actions: assign({ error: ({ event }) => event.error }) },
      },
    },
    opened: {
      always: [
        { guard: 'interrupted', target: 'stopping' },
        { guard: ({ context: { change, page, previous } }) => change !== undefined
            && page!.snapshot.step <= previous!.step, target: 'over' },
        { target: 'reading' },
      ],
    },
    reading: {
      invoke: {
        src: 'read', input: ({ context }) => context,
        onDone: { target: 'decided', actions: assign(({ event }) => event.output) },
        onError: { target: 'stopping', actions: assign({ error: ({ event }) => event.error }) },
      },
    },
    decided: {
      always: [
        { guard: 'interrupted', target: 'stopping' },
        { guard: ({ context: { gesture, ports, page, judgement } }) => gesture && ports.isNew(page!, judgement!),
          target: 'stopping', actions: assign({ isNew: true }) },
        { guard: ({ context }) => context.plan!.type === 'wait', target: 'waiting' },
        { guard: ({ context }) => context.plan!.type === 'request', target: 'preparing' },
        { guard: ({ context }) => context.plan!.type === 'stop', target: 'stopping' },
        { target: 'stopping', actions: assign({ notice: ({ context }) => context.plan!.type as Notice }) },
      ],
    },
    // This step asks for nothing: the next one may.
    waiting: {
      invoke: {
        src: 'wait', input: ({ context }) => context,
        onDone: [{ guard: 'interrupted', target: 'stopping' }, { target: 'over' }],
        onError: { target: 'stopping', actions: assign({ error: ({ event }) => event.error }) },
      },
    },
    preparing: {
      invoke: {
        src: 'prepare', input: ({ context }) => context,
        onDone: [
          { guard: 'interrupted', target: 'stopping' },
          { guard: ({ event }) => event.output === undefined, target: 'stopping', actions: 'unclear' },
          { target: 'claiming', actions: assign({ question: ({ event }) => event.output }) },
        ],
        onError: { target: 'stopping', actions: assign({ error: ({ event }) => event.error }) },
      },
    },
    claiming: {
      invoke: {
        src: 'claim', input: ({ context }) => context,
        onDone: [{ guard: 'late', target: 'stopping' }, { target: 'asking' }],
        onError: { target: 'stopping', actions: assign({ error: ({ event }) => event.error }) },
      },
    },
    // It can take minutes: the user unlocks, chooses or walks away.
    asking: {
      entry: 'open',
      exit: 'shut',
      on: { interrupted: { target: 'stopping', actions: 'interrupt' } },
      invoke: {
        src: 'ask', input: ({ context }) => context,
        onDone: [
          { guard: ({ event }) => event.output === undefined, target: 'stopping' },
          { target: 'checking', actions: assign({ delivery: ({ event }) => event.output }) },
        ],
        onError: { target: 'stopping', actions: assign({ error: ({ event }) => event.error }) },
      },
    },
    checking: {
      invoke: {
        src: 'check', input: ({ context }) => context,
        onDone: { target: 'checked', actions: assign({ checked: ({ event }) => event.output }) },
        onError: { target: 'stopping', actions: assign({ error: ({ event }) => event.error }) },
      },
    },
    checked: { always: [{ guard: 'late', target: 'stopping' }, { target: 'keeping' }] },
    // Before giving any value: a login that dies here cannot ask twice.
    keeping: {
      invoke: {
        src: 'keep', input: ({ context }) => context,
        onDone: [{ guard: 'late', target: 'stopping' }, { target: 'writing' }],
        onError: { target: 'stopping', actions: assign({ error: ({ event }) => event.error }) },
      },
    },
    writing: {
      invoke: {
        src: 'write', input: ({ context }) => context,
        onDone: [
          { guard: 'interrupted', target: 'stopping' },
          { target: 'mending', actions: assign({ written: ({ event }) => event.output }) },
        ],
        onError: { target: 'stopping', actions: assign({ error: ({ event }) => event.error }) },
      },
    },
    // The page may undo what was written. Whoever comes next does not wait.
    mending: {
      on: { interrupted: { target: 'stopping', actions: 'interrupt' } },
      invoke: {
        src: 'mend', input: ({ context }) => context,
        onDone: [
          { guard: 'finished', target: 'stopping' },
          { guard: ({ event }) => event.output === 'left', target: 'over' },
          // Looking at the page took note of its new fields: nobody else will
          // speak of them, so the login goes on from here.
          { guard: ({ event }) => event.output === 'next', target: 'scanning', actions: assign(({ context }) => ({
            previous: context.checked!.session, address: context.page!, change: undefined, question: undefined,
            doubt: undefined, delivery: undefined, checked: undefined, written: undefined,
          })) },
          { target: 'watching' },
        ],
        onError: { target: 'stopping', actions: assign({ error: ({ event }) => event.error }) },
      },
    },
    watching: {
      invoke: {
        src: 'watch', input: ({ context }) => context,
        onDone: [{ guard: 'interrupted', target: 'stopping' }, { target: 'over' }],
        onError: { target: 'stopping', actions: assign({ error: ({ event }) => event.error }) },
      },
    },
    stopping: {
      entry: 'wipe',
      invoke: {
        src: 'release', input: ({ context }) => context,
        onDone: [
          { guard: ({ context }) => context.notice !== undefined && !context.interrupted, target: 'notifying' },
          { target: 'over' },
        ],
        onError: { target: 'over', actions: assign({ error: ({ event }) => event.error }) },
      },
    },
    notifying: {
      always: { guard: 'interrupted', target: 'over' },
      on: { interrupted: { target: 'over', actions: 'interrupt' } },
      invoke: {
        src: 'notify', input: ({ context }) => context,
        onDone: 'over',
        onError: { target: 'over', actions: assign({ error: ({ event }) => event.error }) },
      },
    },
    over: { type: 'final', entry: 'wipe' },
  },
  // Whoever interrupted it does not care how it ended.
  output: ({ context }) => context.interrupted ? {} : { error: context.error, isNew: context.isNew },
});
