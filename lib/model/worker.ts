/// <reference lib="webworker" />
import { Zap } from '@kryptopass/zap';
import type { Answer, Question } from './messages';

declare const self: DedicatedWorkerGlobalScope;

const answer = (message: Answer) => self.postMessage(message);
let loading: Promise<Zap> | undefined;

async function load(): Promise<Zap> {
  const started = performance.now();
  const file = async (path: string) => {
    const reply = await fetch(path);
    if (!reply.ok) throw new Error('missing file');
    return reply;
  };
  const [tokenizer, network] = await Promise.all([
    file('/zap/tokenizer.json').then((reply) => reply.json()),
    file('/zap/model.onnx').then((reply) => reply.arrayBuffer()),
  ]);
  const zap = await Zap.load({ tokenizer, network, wasm: new URL('/zap/ort.wasm', location.origin).href });
  answer({ type: 'loaded', ms: performance.now() - started });
  return zap;
}

function ready(): Promise<Zap> {
  loading ??= load().catch((error: unknown) => {
    loading = undefined;
    throw error;
  });
  return loading;
}

self.addEventListener('message', async ({ data: { id, group, path } }: MessageEvent<Question>) => {
  try {
    answer({ type: 'opinion', id, opinion: await (await ready()).read(group, path) });
  } catch {
    answer({ type: 'failed', id });
  }
});
void ready().catch(() => {});
