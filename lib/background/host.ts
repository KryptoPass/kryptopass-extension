import { browser, type Browser } from 'wxt/browser';

const HOST = 'org.kryptopass.fill';

export interface Choice {
  key: string;
  label: string;
}
interface Reply {
  id: number;
  key: string | null;
}

let port: Browser.runtime.Port | undefined;
let nextId = 1;
const waiting = new Map<number, { resolve(key: string | null): void; reject(error: Error): void }>();

function connect(): Browser.runtime.Port {
  if (port) return port;
  const opened = browser.runtime.connectNative(HOST);
  opened.onMessage.addListener((reply: Reply) => {
    waiting.get(reply.id)?.resolve(reply.key);
    waiting.delete(reply.id);
  });
  opened.onDisconnect.addListener(() => {
    const error = new Error(browser.runtime.lastError?.message ?? 'native host closed');
    port = undefined;
    for (const { reject } of waiting.values()) reject(error);
    waiting.clear();
  });
  return (port = opened);
}

/** Shows a desktop notification; resolves with the pressed button, or null. */
export function notify(title: string, body = '', choices: Choice[] = []): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    const opened = connect();
    waiting.set(id, { resolve, reject });
    opened.postMessage({ id, title, body, choices });
  });
}
