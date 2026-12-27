import { browser } from 'wxt/browser';
import type { Opinion } from '@kryptopass/decision';
import { logger } from '@kryptopass/log';
import type { Group } from '@kryptopass/page-messages';
import { MODEL, type Answer, type Question } from '../model/messages';
import { Fault } from './fault';

const log = logger('zap');
const PAGE = '/offscreen.html';

type Port = ReturnType<typeof browser.runtime.connect>;
type Waiting = { resolve(opinion: Opinion): void; reject(error: Error): void };
const waiting = new Map<number, Waiting>();
let line: Promise<Port> | undefined;

/** The hidden page where the model lives. It outlives this worker, so that the
 * model is not loaded again every time the browser puts it to sleep. */
async function place(): Promise<void> {
  const open = async () => (await browser.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] })).length > 0;
  if (await open()) return;
  await browser.offscreen.createDocument({
    url: PAGE, reasons: ['WORKERS'], justification: 'Reads what a form is for in a worker of its own',
  });
}

async function connect(): Promise<Port> {
  await place();
  const port = browser.runtime.connect({ name: MODEL });
  port.onMessage.addListener((answer: Answer) => {
    if (answer.type === 'loaded') return log.info('loaded', { ms: answer.ms });
    const one = waiting.get(answer.id);
    waiting.delete(answer.id);
    if (answer.type === 'opinion') one?.resolve(answer.opinion);
    else one?.reject(new Fault('noModel'));
  });
  port.onDisconnect.addListener(() => {
    void browser.runtime.lastError;
    line = undefined;
    for (const { reject } of waiting.values()) reject(new Fault('noModel'));
    waiting.clear();
  });
  return port;
}

/** Starts it, or keeps it from going away. */
export function open(): Promise<Port> {
  line ??= connect().catch((error: unknown) => {
    line = undefined;
    throw error;
  });
  return line;
}

export async function read(group: Group, path: string): Promise<Opinion> {
  const port = await open();
  // The page may still hold answers for an earlier life of this worker.
  const id = crypto.getRandomValues(new Uint32Array(1))[0]!;
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    port.postMessage({ id, group, path } satisfies Question);
  });
}
