import type { Around, PageMessage } from '@kryptopass/page-messages';
import { visible } from '@kryptopass/page-parser';

const SETTLE_MS = 400;

/** Notices when a page says something else about a new password: a rule that
 * appears, or that it does not want the one it has. What it says stays here. */
export class Speech {
  private readonly observer = new MutationObserver(() => this.schedule());
  private readonly schedule = () => { this.timer ??= window.setTimeout(() => this.compare(), SETTLE_MS); };
  private readonly typed = (event: Event) => {
    if (event.isTrusted && this.nodes.includes(event.composedPath()[0] as HTMLInputElement)) this.say(false);
  };
  private nodes: readonly HTMLInputElement[] = [];
  private read: () => Around | null = () => null;
  private said = '';
  private timer?: number;
  private expiry?: number;

  constructor(private readonly send: (message: PageMessage) => void) {}

  start(nodes: readonly HTMLInputElement[], read: (nodes: readonly HTMLInputElement[]) => Around | null, until: number): void {
    this.stop();
    if (!nodes.length || until <= Date.now()) return;
    this.nodes = nodes;
    this.read = () => read(nodes);
    this.said = this.current();
    this.expiry = window.setTimeout(() => this.stop(), until - Date.now());
    const root = nodes[0]!.getRootNode();
    const options = {
      subtree: true, childList: true, characterData: true,
      attributeFilter: ['aria-invalid', 'class', 'hidden', 'style', 'aria-describedby', 'aria-errormessage'],
    };
    this.observer.observe(document, options);
    if (root !== document) this.observer.observe(root, options);
    window.addEventListener('invalid', this.schedule, true);
    window.addEventListener('input', this.typed, true);
  }

  stop(): void {
    this.observer.disconnect();
    window.clearTimeout(this.timer);
    window.clearTimeout(this.expiry);
    this.timer = undefined;
    this.nodes = [];
    window.removeEventListener('invalid', this.schedule, true);
    window.removeEventListener('input', this.typed, true);
  }

  private current(): string {
    return this.nodes.every((node) => node.isConnected && visible(node))
      ? JSON.stringify([this.read(), this.nodes.map(({ value }) => value === '')]) : '';
  }

  private compare(): void {
    this.timer = undefined;
    const now = this.current();
    if (now === this.said) return;
    this.said = now;
    this.say(true);
  }

  private say(ours: boolean): void {
    // Whoever types another has taken over.
    if (!ours) this.stop();
    this.send({ v: 1, type: 'spoke', ours });
  }
}
