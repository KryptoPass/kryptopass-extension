import { createActor, type Actor, type ActorOptions } from 'xstate';
import { saveMachine, type Evidence, type Ports, type Submitted } from './machine.ts';
export { Secret, type Account, type Evidence, type Ports, type Submitted } from './machine.ts';

type Flow = Actor<typeof saveMachine>;
type Clock = ActorOptions<typeof saveMachine>['clock'];

/** The logins being saved: one per tab, and a single question for all of them. */
export class SaveFlows {
  private readonly tabs = new Map<number, Flow>();
  private readonly ports: Ports;
  private readonly clock: Clock;
  private asking?: Flow;

  constructor(ports: Ports, clock?: Clock) {
    this.ports = ports;
    this.clock = clock;
  }

  submit(login: Submitted): void {
    this.tabs.get(login.tabId)?.send({ type: 'replaced' });
    // It may fail long before the machine asks for it, which it does handle.
    login.username.catch(() => {});
    const flow: Flow = createActor(saveMachine, {
      ...(this.clock && { clock: this.clock }),
      input: {
        ...login,
        ports: {
          ...this.ports,
          // KryptoPass asks one thing at a time: the latest.
          offer: (account) => {
            const previous = this.asking;
            this.asking = flow;
            previous?.send({ type: 'replaced' });
            this.ports.offer(account);
          },
        },
      },
    });
    this.tabs.set(login.tabId, flow);
    flow.subscribe({ complete: () => {
      if (this.asking === flow) this.asking = undefined;
      if (this.tabs.get(login.tabId) === flow) this.tabs.delete(login.tabId);
    } });
    flow.start();
  }

  /** Whether the login has moved on and could still turn out to be wrong. */
  report(tabId: number, attempt: string, evidence: Exclude<Evidence, { type: 'closed' | 'replaced' }>): boolean {
    const flow = this.tabs.get(tabId);
    if (flow?.getSnapshot().context.attempt !== attempt) return false;
    flow.send(evidence);
    const now = flow.getSnapshot();
    return now.status === 'active' && !now.matches('submitted') && evidence.origin === now.context.origin;
  }

  /** Ask the page now, without waiting for the next turn. */
  probe(tabId: number): void {
    const login = this.tabs.get(tabId)?.getSnapshot().context;
    if (login) this.ports.probe(tabId, login.attempt, login.fresh);
  }

  /** A login that had already moved on outlives its tab. */
  close(tabId: number): void {
    this.tabs.get(tabId)?.send({ type: 'closed' });
    this.tabs.delete(tabId);
  }
}
