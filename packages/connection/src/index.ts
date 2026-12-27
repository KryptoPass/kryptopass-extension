import { decode, messageId, type Expected, type Reply, type Request } from './contract';
export type { Field, NewValues, Operation, PageRules, Wanted, Place, Reply, Request, Values } from './contract';

export const HOST = 'org.kryptopass.fill';
export interface Port {
  postMessage(message: Request & { id: number }): void;
  onMessage: { addListener(fn: (message: unknown) => void): void };
  onDisconnect: { addListener(fn: () => void): void };
  disconnect(): void;
}
type Timer = (ms: number, callback: () => void) => () => void;
type Pending = { request: Expected; finish: (result: Reply) => void };
const unavailable = { type: 'error', error: 'unavailable' } as const;

export class Connection {
  private port?: Port;
  private next = 0;
  private readonly pending = new Map<number, Pending>();

  constructor(private readonly connect: () => Port, private readonly timer: Timer) {}

  private lost(port: Port): void {
    if (port !== this.port) return;
    this.port = undefined;
    for (const job of this.pending.values()) job.finish(unavailable);
  }

  private open(): Port {
    const port = this.connect();
    this.port = port;
    port.onDisconnect.addListener(() => this.lost(port));
    port.onMessage.addListener((raw) => {
      if (port !== this.port) return;
      const id = messageId(raw);
      if (!id) {
        this.lost(port);
        port.disconnect();
        return;
      }
      const job = this.pending.get(id);
      if (job) job.finish(decode(job.request, raw) ?? { type: 'error', error: 'invalid' });
    });
    return port;
  }

  request(request: Request, signal: Cancellation): Promise<Reply> {
    if (signal.aborted) return Promise.resolve({ type: 'error', error: 'cancelled' });
    let port: Port;
    try {
      port = this.port ?? this.open();
    } catch {
      return Promise.resolve(unavailable);
    }
    do {
      this.next = this.next === 0xffffffff ? 1 : this.next + 1;
    } while (this.pending.has(this.next));
    const id = this.next;
    return new Promise((resolve) => {
      // Unlocking and choosing precede issuance of the ticket. KryptoPass gives
      // up before this does.
      const patience = { start: 300_000, propose: 480_000, adjust: 480_000 } as Partial<Record<Request['type'], number>>;
      const cancelTimer = this.timer(patience[request.type] ?? 30_000, () => finish(unavailable));
      const abort = () => finish({ type: 'error', error: 'cancelled' });
      const finish = (result: Reply) => {
        this.pending.delete(id);
        cancelTimer();
        signal.removeEventListener('abort', abort);
        resolve(result);
      };
      // Only requests for values need their fields and ticket to decode the
      // reply. Do not retain an offered password while waiting for the ack.
      this.pending.set(id, { request: request.type === 'offer' ? { type: 'offer' } : request, finish });
      signal.addEventListener('abort', abort);
      try {
        port.postMessage({ id, ...request });
      } catch {
        this.lost(port);
      }
    });
  }
}

interface Cancellation {
  readonly aborted: boolean;
  addEventListener(type: 'abort', callback: () => void): void;
  removeEventListener(type: 'abort', callback: () => void): void;
}
