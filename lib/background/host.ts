import { browser } from 'wxt/browser';
import { Connection, HOST, type Request } from '@kryptopass/connection';

const connection = new Connection(() => {
  const port = browser.runtime.connectNative(HOST);
  port.onDisconnect.addListener(() => { void browser.runtime.lastError; });
  return port;
}, (ms, callback) => {
  const timer = setTimeout(callback, ms);
  return () => clearTimeout(timer);
});

export class HostUnavailable extends Error {}

export async function ask(request: Request, signal: AbortSignal) {
  const result = await connection.request(request, signal);
  if (result.type !== 'error') return result;
  if (result.error === 'unavailable') throw new HostUnavailable();
  if (result.error === 'invalid' || result.error === 'denied') throw new Error('fill refused');
  // Cancellation and expiry are final. KryptoPass already reports noAccounts.
  return undefined;
}
