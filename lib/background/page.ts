import { browser } from 'wxt/browser';
import {
  readCommand, readPageMessage, readPageReply, readSaveMessage,
  type Area, type Around, type Command, type SaveMessage, type Who, type Write,
} from '@kryptopass/page-messages';
import type { Place } from '@kryptopass/connection';
import type { Address, Page, Ready, Written } from '@kryptopass/fill-flow';
import { Fault } from './fault';
import { patient } from './patience';

export type { Address, Page } from '@kryptopass/fill-flow';
const SILENCE_MS = 4000;
const pending = new Map<number, { documentId: string; page?: Page }>();
const size = (text: string) => new TextEncoder().encode(text).length;

/** Only the browser identifies the document and origin. Consume each scan once. */
export function listen(changed: (address: Address, origin: string, step: number) => void,
  spoke: (tabId: number, ours: boolean) => void,
  saving: (address: Address, origin: string, message: SaveMessage) => number | undefined): void {
  browser.runtime.onMessage.addListener((raw: unknown, sender, respond) => {
    const tabId = sender.tab?.id;
    const { documentId, origin } = sender;
    if (sender.id !== browser.runtime.id || sender.frameId !== 0 || tabId === undefined
      || (sender.documentLifecycle && sender.documentLifecycle !== 'active')
      || !documentId || !origin || !/^https?:\/\//.test(origin)) return;
    if (sender.tab?.incognito === false) {
      const save = readSaveMessage(raw);
      if (save) return respond(saving({ tabId, documentId }, origin, save));
    }
    const request = pending.get(tabId);
    const result = readPageMessage(raw, size);
    if (!result.ok) return respond(false);
    const message = result.message;
    if (message.type === 'changed') {
      changed({ tabId, documentId }, origin, message.step);
    } else if (message.type === 'spoke') {
      spoke(tabId, message.ours);
    } else {
      if (request?.documentId !== documentId || request.page) return respond(false);
      request.page = { tabId, documentId, origin, path: sender.url ? new URL(sender.url).pathname : '', snapshot: message };
    }
    respond(true);
  });
}

export async function inject(tabId: number): Promise<Address> {
  const [frame] = await browser.scripting.executeScript({ target: { tabId }, files: ['/page.js'] });
  if (!frame?.documentId || frame.frameId !== 0) throw new Fault('noTopDocument');
  return { tabId, documentId: frame.documentId };
}

export async function currentDocument(tabId: number): Promise<string | undefined> {
  const [frame] = await browser.scripting.executeScript({
    target: { tabId }, injectImmediately: true, func: () => {},
  });
  return frame?.documentId;
}

function send({ tabId, documentId }: Address, command: Command): Promise<unknown> {
  return patient(browser.tabs.sendMessage(tabId, command, { documentId }), SILENCE_MS, () => new Fault('pageSilent'));
}

export async function scan(address: Address, manual = false): Promise<Page> {
  const { tabId, documentId } = address;
  const request: { documentId: string; page?: Page } = { documentId };
  pending.set(tabId, request);
  try {
    const ack = await send(address, { v: 1, type: 'scan', manual });
    if (ack !== true || !request.page) throw new Fault('noSnapshot');
    return request.page;
  } finally {
    pending.delete(tabId);
  }
}

/** `undefined` if the fields changed. `who` says whose name to read. */
export async function prepare(page: Page, refs: number[], who: Who = null): Promise<Ready | undefined> {
  const { capture } = page.snapshot;
  const reply = readPageReply(await send(page, { v: 1, type: 'prepare', capture, refs, who }));
  if (reply.ok && reply.message.type === 'prepared' && reply.message.capture === capture
    && reply.message.ready) return { area: reply.message.area, shown: reply.message.shown };
}

/** What the page says around new passwords. */
export async function around(page: Page, refs: readonly number[]): Promise<Around | null> {
  const { capture } = page.snapshot;
  const reply = readPageReply(await send(page, { v: 1, type: 'around', capture, refs }));
  return reply.ok && reply.message.type === 'around' && reply.message.capture === capture ? reply.message.around : null;
}

/** Where the fields are inside the browser's view, in screen pixels. The page
 * only gives the box: Brave falsifies the window size that pages can read. */
export async function placeOf(tabId: number, area: Area | null): Promise<Place | null> {
  if (!area) return null;
  const [tab, zoom] = await Promise.all([browser.tabs.get(tabId), browser.tabs.getZoom(tabId)]);
  if (!tab.width || !tab.height) return null;
  const [x, y, width, height] = area.map((side) => side * zoom) as [number, number, number, number];
  return { x, y, width, height, viewWidth: tab.width, viewHeight: tab.height };
}

/** `fresh`: those of a new password. */
export async function write(page: Page, writes: Write[], until: number, fresh: readonly number[] = []): Promise<Written> {
  const { capture } = page.snapshot;
  const command = readCommand({ v: 1, type: 'fill', capture, writes, until, fresh }, size);
  if (!command.ok || Date.now() >= until) return 'some';
  const reply = readPageReply(await send(page, command.message));
  if (!reply.ok || reply.message.type !== 'filled' || reply.message.capture !== capture) return 'some';
  const { refs } = reply.message;
  if (!refs.length) return 'none';
  return refs.length === writes.length && refs.every((ref, index) => ref === writes[index]?.ref) ? 'all' : 'some';
}

export async function watch(address: Address, until: number): Promise<void> {
  if (await send(address, { v: 1, type: 'watch', until }) !== true) throw new Fault('watchRefused');
}

export async function observe({ snapshot: { capture }, ...address }: Page, refs: readonly number[], until: number): Promise<void> {
  if (await send(address, { v: 1, type: 'observe', capture, refs, until }) !== true) throw new Fault('watchRefused');
}
