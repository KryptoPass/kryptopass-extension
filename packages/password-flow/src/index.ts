import type { Turns } from '@kryptopass/fill-flow';
import { createActor, toPromise, type Actor } from 'xstate';
import { passwordMachine } from './machine.ts';
import type { Ports } from './ports.ts';
import type { Cause } from './steps.ts';
export { asksForNew } from './steps.ts';
export type { Answer, Ports, Said, Session, Told } from './ports.ts';

type Run = { interrupted: boolean; actor?: Actor<typeof passwordMachine>; document?: string };

/** New passwords in all the tabs. `turns` is shared with the fills: only one of
 * them reads and writes in a tab at a time. */
export class PasswordFlows {
  private readonly active = new Map<number, Run>();
  private readonly ports: Ports;
  private readonly turns: Turns;
  private withdrawn: Promise<void> = Promise.resolve();

  constructor(ports: Ports, turns: Turns) {
    this.ports = ports;
    this.turns = turns;
  }

  begin(tabId: number): Promise<void> {
    return this.run(tabId, 'gesture');
  }

  spoke(tabId: number): Promise<void> {
    return this.run(tabId, 'spoke');
  }

  arrived(tabId: number): Promise<void> {
    return this.run(tabId, 'arrived');
  }

  /** Another gesture: whatever is being asked, in any tab, makes no sense. */
  interrupt(): void {
    for (const run of this.active.values()) this.end(run);
  }

  /** The page took the password, the user typed another or the tab is gone. */
  async forget(tabId: number): Promise<void> {
    const run = this.active.get(tabId);
    if (run) this.end(run);
    await this.turns.next(tabId, () => this.ports.close(tabId));
  }

  async navigating(tabId: number): Promise<void> {
    const run = this.active.get(tabId);
    if (!run?.document) return;
    const current = await this.ports.currentDocument(tabId).catch(() => undefined);
    if (this.active.get(tabId) === run && run.document && current !== run.document) this.end(run);
  }

  private end(run: Run): void {
    if (run.document) this.withdrawn = this.ports.cancel().catch(() => {});
    run.document = undefined;
    run.interrupted = true;
    run.actor?.send({ type: 'interrupted' });
  }

  private run(tabId: number, cause: Cause): Promise<void> {
    return this.turns.next(tabId, async () => {
      const run: Run = { interrupted: false };
      const actor = createActor(passwordMachine, { input: {
        tabId, cause, ports: this.ports,
        withdrawn: () => this.withdrawn,
        asking: (document) => { run.document = document; },
      } });
      run.actor = actor;
      this.active.set(tabId, run);
      const end = toPromise(actor);
      actor.start();
      try {
        const { error } = await end;
        if (error !== undefined) throw error;
      } finally {
        this.active.delete(tabId);
      }
    });
  }
}
