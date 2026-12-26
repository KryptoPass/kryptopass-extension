import { browser } from 'wxt/browser';
import type { Opinion } from '@kryptopass/decision';
import { logger } from '@kryptopass/log';
import type { Group } from '@kryptopass/page-messages';
import { Zap } from '@kryptopass/zap';
import { Fault, reasonOf } from './fault';

const log = logger('zap');
const FORMS = 4;
const PATIENCE_MS = 1500;
let loading: Promise<Zap> | undefined;

async function load(): Promise<Zap> {
  const started = performance.now();
  const file = (path: '/zap/tokenizer.json' | '/zap/model.onnx') => fetch(browser.runtime.getURL(path));
  const [tokenizer, network] = await Promise.all([
    file('/zap/tokenizer.json').then((reply) => reply.json()),
    file('/zap/model.onnx').then((reply) => reply.arrayBuffer()),
  ]);
  const zap = await Zap.load({ tokenizer, network, wasm: browser.runtime.getURL('/zap/ort.wasm') });
  log.info('loaded', { ms: performance.now() - started });
  return zap;
}

export async function read(group: Group, path: string): Promise<Opinion> {
  try {
    return await (await (loading ??= load())).read(group, path);
  } catch (error) {
    loading = undefined;
    throw error;
  }
}

/** The same form is asked about again just before writing on it. */
const recent = new Map<string, Opinion>();

/** `null` if the model is missing, broken or slow: then the rules decide. */
export async function consult(group: Group, path: string): Promise<Opinion | null> {
  const key = path + JSON.stringify(group, (name, value) =>
    ['focused', 'empty', 'written'].includes(name) ? undefined : value);
  const known = recent.get(key);
  if (known) return known;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const opinion = await Promise.race([read(group, path), new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Fault('slow')), PATIENCE_MS);
    })]);
    recent.set(key, opinion);
    if (recent.size > FORMS * 2) recent.delete(recent.keys().next().value!);
    return opinion;
  } catch (error) {
    log.warn('unavailable', { reason: reasonOf(error) });
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Loads it before the gesture. The browser stops the worker when idle. */
export function warm(): void {
  loading ??= load();
  loading.catch(() => { loading = undefined; });
}
