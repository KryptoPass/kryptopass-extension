import { browser } from 'wxt/browser';
import { MODEL, type Answer, type Question } from '../../lib/model/messages';

// A service worker cannot start another worker, and the model would stop it
// while it loads. This hidden page only starts one and passes the messages on.
/** The model takes memory: let it go when nobody signs in for a while. */
const IDLE_MS = 5 * 60_000;

const worker = new Worker(new URL('../../lib/model/worker.ts', import.meta.url), { type: 'module' });
const ports = new Set<ReturnType<typeof browser.runtime.connect>>();
let timer: number | undefined;

function used(): void {
  window.clearTimeout(timer);
  timer = window.setTimeout(() => window.close(), IDLE_MS);
}

worker.addEventListener('message', ({ data }: MessageEvent<Answer>) => {
  for (const port of ports) port.postMessage(data);
});
// Without it there is nothing to do here. The next question starts again.
worker.addEventListener('error', () => window.close());

browser.runtime.onConnect.addListener((port) => {
  // Not from a page: only the extension itself has no tab.
  if (port.name !== MODEL || port.sender?.id !== browser.runtime.id || port.sender.tab) return;
  used();
  ports.add(port);
  port.onDisconnect.addListener(() => ports.delete(port));
  port.onMessage.addListener((question: Question) => {
    used();
    worker.postMessage(question);
  });
});
used();
