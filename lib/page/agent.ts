import { browser } from 'wxt/browser';
import type { Hint, Offer, PageState, Start, Values } from '../protocol';
import { fill } from './filler';
import { findLogin } from './scanner';

const SETTLE_MS = 100;

/** Lives in a page only after a gesture, and follows its login until it expires. */
export class Agent {
  private until = 0;
  private busy = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private readonly refused = new Set<Hint>();
  private readonly observer = new MutationObserver(() => this.schedule());

  constructor() {
    browser.runtime.onMessage.addListener((message: Start) => {
      if (message.type === 'start') this.start(message.until);
    });
  }

  describe(): PageState {
    return { origin: location.origin, hints: [...findLogin().keys()] };
  }

  private start(until: number): void {
    this.until = until;
    this.refused.clear();
    this.observer.observe(document, { subtree: true, childList: true, attributes: true });
    setTimeout(() => this.stopIfExpired(), until - Date.now());
    void this.offer();
  }

  private stopIfExpired(): boolean {
    if (Date.now() < this.until) return false;
    this.observer.disconnect();
    return true;
  }

  private schedule(): void {
    if (this.timer !== undefined) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.offer();
    }, SETTLE_MS);
  }

  private async offer(): Promise<void> {
    if (this.busy || this.stopIfExpired()) return;
    const login = findLogin();
    const hints = [...login]
      .filter(([hint, input]) => input.value === '' && !this.refused.has(hint))
      .map(([hint]) => hint);
    if (hints.length === 0) return;

    this.busy = true;
    try {
      const message: Offer = { type: 'offer', hints };
      const values: Values = (await browser.runtime.sendMessage(message)) ?? {};
      for (const hint of hints) this.refused.add(hint);
      fill(login, values);
    } finally {
      this.busy = false;
    }
  }
}
