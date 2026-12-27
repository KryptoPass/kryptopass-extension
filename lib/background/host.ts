import { browser } from 'wxt/browser';
import { Connection, HOST, type Request } from '@kryptopass/connection';
import { logger } from '@kryptopass/log';
import { Fault, reasonOf, type Reason } from './fault';

const log = logger('host');
/** Why the last connection was lost, which the pending requests cannot say. */
let lost: Reason | undefined;

const connection = new Connection(() => {
  const port = browser.runtime.connectNative(HOST);
  log.debug('connecting');
  lost = undefined;
  port.onDisconnect.addListener(() => {
    lost = reasonOf(browser.runtime.lastError?.message);
    log.warn('lost', { reason: lost });
  });
  return port;
}, (ms, callback) => {
  const timer = setTimeout(callback, ms);
  return () => clearTimeout(timer);
});

export class HostUnavailable extends Fault {}

/** Throws only if KryptoPass could not answer. */
export async function reply(request: Request, signal: AbortSignal) {
  const started = performance.now();
  log.debug('asked', { request: request.type });
  const result = await connection.request(request, signal);
  const facts = { request: request.type, ms: performance.now() - started };
  if (result.type !== 'error') {
    log.info('answered', { ...facts, answer: result.type });
    return result;
  }
  log.warn('answered', { ...facts, answer: result.error });
  if (result.error === 'unavailable') throw new HostUnavailable(lost ?? 'hostUnavailable');
  if (result.error === 'denied') throw new Fault('hostRefused');
  if (result.error === 'invalid') throw new Fault('hostInvalid');
  return result;
}

export async function ask(request: Request, signal: AbortSignal) {
  const result = await reply(request, signal);
  // Cancellation and expiry are final. KryptoPass already reports noAccounts.
  return result.type === 'error' ? undefined : result;
}
