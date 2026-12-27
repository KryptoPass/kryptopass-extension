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
  const network = (name: string) => file(`/zap/${name}.onnx`).then((reply) => reply.arrayBuffer());
  const [tokenizer, trunk, forms] = await Promise.all([
    file('/zap/tokenizer.json').then((reply) => reply.json()), network('trunk'), network('forms'),
  ]);
  const zap = await Zap.load({ tokenizer, trunk, forms, rules: () => network('rules'), wasm: new URL('/zap/ort.wasm', location.origin).href });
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

self.addEventListener('message', async ({ data }: MessageEvent<Question>) => {
  const { id } = data;
  try {
    const zap = await ready();
    if ('texts' in data) answer({ type: 'marks', id, marks: await zap.marks(data.title, data.texts) });
    else answer({ type: 'opinion', id, opinion: await zap.read(data.group, data.path) });
  } catch {
    answer({ type: 'failed', id });
  }
});
void ready().catch(() => {});
