/** One thing at a time for each tab, in order. */
export class Turns {
  private readonly last = new Map<number, Promise<void>>();

  next(tabId: number, action: () => Promise<void>): Promise<void> {
    const turn = (this.last.get(tabId) ?? Promise.resolve()).catch(() => {}).then(action);
    this.last.set(tabId, turn);
    const forget = () => { if (this.last.get(tabId) === turn) this.last.delete(tabId); };
    turn.then(forget, forget);
    return turn;
  }
}
