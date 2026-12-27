import { browser } from 'wxt/browser';
import { readCommand, type PageMessage, type PageReply } from '@kryptopass/page-messages';
import { aroundOf, PageParser } from '@kryptopass/page-parser';
import { fill, written } from './filler';
import { Speech } from './speech';

const size = (text: string) => new TextEncoder().encode(text).length;
const SETTLE_MS = 150;

export class Agent {
  private readonly parser = new PageParser(document, written);
  private readonly observer = new MutationObserver(() => this.schedule());
  private readonly speech = new Speech((message) =>
    void browser.runtime.sendMessage(message).catch(() => this.speech.stop()));
  private timer?: number;
  private expiry?: number;
  private discovery?: number;
  private until = 0;
  private prepared?: { capture: number; refs: readonly number[] };

  constructor() {
    browser.runtime.onMessage.addListener((raw: unknown, sender, respond) => {
      if (sender.id !== browser.runtime.id || sender.tab) return;
      const result = readCommand(raw, size);
      if (!result.ok) return;
      const command = result.message;
      switch (command.type) {
        case 'scan': {
          this.prepared = undefined;
          // Send separately so that the worker sees the browser's MessageSender.
          browser.runtime.sendMessage(this.parser.scan(command.manual)).then(
            (accepted) => respond(accepted === true), () => respond(false),
          );
          return true;
        }
        case 'watch':
          this.watch(command.until);
          respond(true);
          return;
        case 'prepare': {
          const { capture, refs } = command;
          const ready = this.parser.prepare(capture, refs);
          this.prepared = ready ? { capture, refs } : undefined;
          const area = ready ? this.parser.area(refs) : null;
          const { who } = command;
          const shown = !ready || who === null ? null
            : who === 'page' ? this.parser.shown(refs) : this.parser.typed(who);
          respond({ v: 1, type: 'prepared', capture, ready, area, shown } satisfies PageReply);
          return;
        }
        case 'around': {
          const { capture, refs } = command;
          respond({ v: 1, type: 'around', capture, around: this.parser.around(capture, refs) } satisfies PageReply);
          return;
        }
        case 'observe': {
          const { capture, refs, until } = command;
          const nodes = this.parser.nodes(capture, refs);
          this.speech.start(nodes, aroundOf, until);
          respond(nodes.length > 0);
          return;
        }
        case 'fill': {
          const { capture, writes, until, fresh } = command;
          const plan = this.prepared;
          this.prepared = undefined;
          const matches = plan?.capture === capture && writes.length === plan.refs.length
            && writes.every(({ ref }, i) => ref === plan.refs[i]);
          const refs = matches ? fill(this.parser, capture, writes, until, fresh) : [];
          respond({ v: 1, type: 'filled', capture, refs } satisfies PageReply);
        }
      }
    });
  }

  private watch(until: number): void {
    this.until = until;
    this.observer.disconnect();
    window.clearTimeout(this.expiry);
    window.clearInterval(this.discovery);
    window.clearTimeout(this.timer);
    this.timer = undefined;
    const remaining = until - Date.now();
    if (remaining <= 0) {
      this.prepared = undefined;
      this.parser.release();
      return;
    }
    this.expiry = window.setTimeout(() => this.watch(0), remaining);
    this.observe();
    this.discovery = window.setInterval(() => {
      if (Date.now() >= this.until) return this.watch(0);
      if (this.timer === undefined && this.parser.rootsChanged()) this.schedule();
    }, 2000);
    // The next step may already have appeared during the last input event.
    this.schedule();
  }

  private observe(): void {
    this.observer.disconnect();
    const options = {
      subtree: true, childList: true,
      attributeFilter: [
        'class', 'style', 'hidden', 'type', 'disabled', 'readonly', 'inert', 'open',
        'aria-hidden', 'autocomplete', 'form', 'role', 'slot', 'maxlength',
      ],
    };
    this.observer.observe(document, options);
    for (const root of this.parser.shadowRoots) this.observer.observe(root, options);
  }

  private schedule(): void {
    if (this.timer !== undefined) return;
    this.timer = window.setTimeout(() => {
      this.timer = undefined;
      if (Date.now() >= this.until) return this.watch(0);
      const step = this.parser.changed();
      this.observe();
      if (!step) return;
      const event: PageMessage = { v: 1, type: 'changed', step };
      void browser.runtime.sendMessage(event).catch(() => this.watch(0));
    }, SETTLE_MS);
  }
}
