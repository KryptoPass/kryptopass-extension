import { createActor, toPromise, type Actor } from 'xstate';
import { fillMachine, type Change } from './machine.ts';
import type { Ports } from './ports.ts';
import { Turns } from './turns.ts';
export type { Change } from './machine.ts';
export { Turns } from './turns.ts';
export { Once, Refusal, type Address, type Page, type Ports, type Ready, type Refused, type Told, type Written } from './ports.ts';

/** A fill that waits for its turn or has already begun. */
class Fill {
  interrupted = false;
  actor?: Actor<typeof fillMachine>;
  readonly tabId: number;

  constructor(tabId: number) {
    this.tabId = tabId;
  }

  interrupt(): void {
    this.interrupted = true;
    this.actor?.send({ type: 'interrupted' });
  }
}

/** The fills of all the tabs: one at a time in each, a single gesture and a
 * single question for all of them. */
export class FillFlows {
  private readonly turns: Turns;
  private readonly active = new Map<number, Fill>();
  private readonly ports: Ports;
  private gesture?: Fill;
  private asking?: Fill;
  private withdrawn: Promise<void> = Promise.resolve();

  /** `turns` may be shared with whatever else works in the tabs. */
  constructor(ports: Ports, turns = new Turns()) {
    this.ports = ports;
    this.turns = turns;
  }

  /** The user asks to fill the tab. Says whether the page asks for a new
   * password instead, which is not for this flow. */
  async begin(tabId: number): Promise<boolean> {
    // The next gesture may end in a notice instead of a Start. In that case
    // there is no new native chooser to dismiss the outstanding question.
    if (this.asking) this.interrupt(this.asking.tabId);
    this.active.get(tabId)?.interrupt();
    this.gesture?.interrupt();
    const fill = new Fill(tabId);
    this.gesture = fill;
    try {
      return await this.run(fill, true);
    } finally {
      if (this.gesture === fill) this.gesture = undefined;
    }
  }

  /** The tab has another document or, with `change`, new fields. */
  async resume(tabId: number, change?: Change): Promise<void> {
    await this.run(new Fill(tabId), false, change);
  }

  /** The login of the tab is over: it was closed, or another one was sent. */
  forget(tabId: number): Promise<void> {
    this.interrupt(tabId);
    return this.turns.next(tabId, () => this.ports.close(tabId));
  }

  /** A question about a document that is no longer there makes no sense. */
  async navigating(tabId: number): Promise<void> {
    const fill = this.active.get(tabId);
    if (!fill || this.asking !== fill) return;
    const asked = fill.actor?.getSnapshot().context.page?.documentId;
    const current = await this.ports.currentDocument(tabId).catch(() => undefined);
    if (this.active.get(tabId) === fill && current !== asked) this.interrupt(tabId);
  }

  private interrupt(tabId: number): void {
    if (this.asking?.tabId === tabId) {
      this.asking = undefined;
      this.withdrawn = this.ports.ask({ type: 'cancel' }, new AbortController().signal).then(() => {}, () => {});
    }
    this.active.get(tabId)?.interrupt();
  }

  private async run(fill: Fill, gesture: boolean, change?: Change): Promise<boolean> {
    const { tabId } = fill;
    let handed = false;
    await this.turns.next(tabId, async () => {
      if (fill.interrupted) return;
      const actor = createActor(fillMachine, { input: {
        tabId, gesture, change, ports: this.ports,
        withdrawn: () => this.withdrawn,
        asking: (open) => {
          if (open) this.asking = fill;
          else if (this.asking === fill) this.asking = undefined;
        },
      } });
      fill.actor = actor;
      this.active.set(tabId, fill);
      const end = toPromise(actor);
      actor.start();
      try {
        const { error, isNew } = await end;
        if (error !== undefined) throw error;
        handed = isNew === true;
      } finally {
        this.active.delete(tabId);
      }
    });
    return handed;
  }
}
