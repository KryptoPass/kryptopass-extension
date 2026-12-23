import { browser } from 'wxt/browser';
import {
  readCommand, readPageMessage, readPageReply, type Command, type Snapshot, type Write,
} from '@kryptopass/page-messages';

export type Address = { tabId: number; documentId: string };
export type Page = Address & { origin: string; snapshot: Snapshot };
const pending = new Map<number, { documentId: string; page?: Page }>();
const size = (text: string) => new TextEncoder().encode(text).length;

/** Only the browser identifies the document and origin. Consume each scan once. */
export function listen(changed: (address: Address, origin: string, step: number) => void): void {
  browser.runtime.onMessage.addListener((raw: unknown, sender, respond) => {
    const tabId = sender.tab?.id;
    const { documentId, origin } = sender;
    if (sender.id !== browser.runtime.id || sender.frameId !== 0 || tabId === undefined
      || (sender.documentLifecycle && sender.documentLifecycle !== 'active')
      || !documentId || !origin || !/^https?:\/\//.test(origin)) return;
    const request = pending.get(tabId);
    const result = readPageMessage(raw, size);
    if (!result.ok) return respond(false);
    const message = result.message;
    if (message.type === 'changed') {
      changed({ tabId, documentId }, origin, message.step);
    } else {
      if (request?.documentId !== documentId || request.page) return respond(false);
      request.page = { tabId, documentId, origin, snapshot: message };
    }
    respond(true);
  });
}

export async function inject(tabId: number): Promise<Address> {
  const [frame] = await browser.scripting.executeScript({ target: { tabId }, files: ['/page.js'] });
  if (!frame?.documentId || frame.frameId !== 0) throw new Error('missing top document');
  return { tabId, documentId: frame.documentId };
}

export async function currentDocument(tabId: number): Promise<string | undefined> {
  const [frame] = await browser.scripting.executeScript({
    target: { tabId }, injectImmediately: true, func: () => {},
  });
  return frame?.documentId;
}

async function send({ tabId, documentId }: Address, command: Command): Promise<unknown> {
  // A suspended document may never answer. Only the native chooser, never
  // a page command, should keep the tab queue occupied for minutes.
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      browser.tabs.sendMessage(tabId, command, { documentId }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('document unavailable')), 4000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export async function scan(address: Address, manual = false): Promise<Page> {
  const { tabId, documentId } = address;
  const request: { documentId: string; page?: Page } = { documentId };
  pending.set(tabId, request);
  try {
    const ack = await send(address, { v: 1, type: 'scan', manual });
    if (ack !== true || !request.page) throw new Error('missing snapshot');
    return request.page;
  } finally {
    pending.delete(tabId);
  }
}

export async function prepare(page: Page, refs: number[]): Promise<boolean> {
  const { capture } = page.snapshot;
  const reply = readPageReply(await send(page, { v: 1, type: 'prepare', capture, refs }));
  return reply.ok && reply.message.type === 'prepared'
    && reply.message.capture === capture && reply.message.ready;
}

export async function write(page: Page, writes: Write[], until: number): Promise<boolean> {
  const { capture } = page.snapshot;
  const command = readCommand({ v: 1, type: 'fill', capture, writes, until }, size);
  if (!command.ok || Date.now() >= until) return false;
  const reply = readPageReply(await send(page, command.message));
  return reply.ok && reply.message.type === 'filled' && reply.message.capture === capture
    && reply.message.refs.length === writes.length
    && reply.message.refs.every((ref, index) => ref === writes[index]?.ref);
}

export async function watch(address: Address, until: number): Promise<void> {
  if (await send(address, { v: 1, type: 'watch', until }) !== true) throw new Error('watch failed');
}
