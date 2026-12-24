import { browser } from 'wxt/browser';
import type { SaveMessage, Submission } from '@kryptopass/page-messages';
import { ask } from './host';
import { forget } from './login';
import type { Address } from './page';

type Attempt = {
  tabId?: number; documentId: string; origin: string; attempt: string;
  until: number; pair?: Submission; advanced: boolean;
};
const waitForPage = 15_000;
const waitForReturn = 400;
const promptLifetime = 60_000;
let current: Attempt | undefined;
let expiry: ReturnType<typeof setTimeout> | undefined;
let delay: ReturnType<typeof setTimeout> | undefined;
let polling: ReturnType<typeof setInterval> | undefined;
// The host handles requests concurrently. Wait for receipt before withdrawing
// or replacing, so a slow Offer cannot arrive after its Withdraw.
let delivery = Promise.resolve();

function clear(withdraw: boolean) {
  clearTimeout(expiry);
  clearTimeout(delay);
  clearInterval(polling);
  if (current && !current.pair && withdraw) {
    delivery = delivery.then(async () => {
      await ask({ type: 'withdraw' }, new AbortController().signal);
    }).catch(() => {});
  }
  if (current) delete current.pair;
  current = undefined;
}

async function offer(attempt: Attempt) {
  if (attempt !== current || !attempt.pair || Date.now() >= attempt.until) return;
  const request = { type: 'offer', origin: attempt.origin, ...attempt.pair } as const;
  delete attempt.pair;
  clearTimeout(expiry);
  attempt.until = Date.now() + promptLifetime;
  expiry = setTimeout(() => clear(false), promptLifetime);
  return ask(request, new AbortController().signal).then(() => {});
}

// Target the current top frame. Its reply comes through runtime.onMessage
// so that the browser, not the page, identifies the new document and site.
export function progress(tabId: number): void {
  if (current?.tabId !== tabId) return;
  const { attempt } = current;
  void browser.tabs.sendMessage(tabId, { v: 1, type: 'progress', attempt }, { frameId: 0 }).catch(() => {});
}

export function tabClosed(tabId: number): void {
  if (current?.tabId !== tabId) return;
  if (!current.advanced) return clear(false);
  // The pending timer and the native question both outlive the tab.
  delete current.tabId;
}

export function saving(address: Address, origin: string, message: SaveMessage): number | undefined {
  if (!/^https:\/\//.test(origin) && !/^http:\/\/localhost(:\d+)?$/.test(origin)) return;
  const { tabId, documentId } = address;
  const { attempt } = message;
  if (message.type === 'submitted') {
    clear(true);
    // A different, manually typed login cannot inherit an earlier OTP ticket.
    void forget(tabId).catch(() => {});
    current = {
      ...address, origin, attempt, until: Date.now() + waitForPage, advanced: false,
      pair: { username: message.username, password: message.password },
    };
    expiry = setTimeout(() => clear(false), waitForPage);
    polling = setInterval(() => progress(tabId), 400);
    return;
  }
  if (!current || current.tabId !== tabId || current.attempt !== attempt || Date.now() >= current.until) return;
  if (message.type === 'returned') {
    if (origin === current.origin && (current.advanced || current.documentId === documentId)) clear(true);
    return;
  }
  if (!current.advanced) {
    if (message.type === 'gone' ? documentId !== current.documentId || origin !== current.origin
      : documentId === current.documentId) return;
    clearInterval(polling);
    current.advanced = true;
    // Allow the original site to report a failed login before showing the
    // question. Redirects neither restart the delay nor have to finish.
    const next = current;
    clearTimeout(expiry);
    next.until += waitForReturn;
    delay = setTimeout(() => {
      delivery = delivery.then(() => offer(next)).catch(() => {});
    }, waitForReturn);
    expiry = setTimeout(() => clear(false), next.until - Date.now());
  }
  return origin === current.origin ? Date.now() + promptLifetime : undefined;
}
