import * as ort from 'onnxruntime-web/wasm';
import { browser } from 'wxt/browser';
import { FormModel, type Opinion } from '@kryptopass/form-model';
import type { Judgement } from '@kryptopass/decision';
import type { Group } from '@kryptopass/page-messages';

const KEY = 'model:seen';
const KEPT = 200;
const FORMS = 4;
const PATIENCE_MS = 1500;
let loading: Promise<FormModel> | undefined;
let writing: Promise<void> = Promise.resolve();

async function load(): Promise<FormModel> {
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmPaths = { wasm: browser.runtime.getURL('/model/ort.wasm') };
  const file = (path: '/model/tokenizer.json' | '/model/model.onnx') => fetch(browser.runtime.getURL(path));
  const [tokenizer, session] = await Promise.all([
    file('/model/tokenizer.json').then((reply) => reply.json()),
    file('/model/model.onnx').then((reply) => reply.arrayBuffer())
      .then((bytes) => ort.InferenceSession.create(bytes, { executionProviders: ['wasm'] })),
  ]);
  return new FormModel(tokenizer.model.vocab, async (ids) => {
    const tensor = (value: (id: number) => bigint) =>
      new ort.Tensor('int64', BigInt64Array.from(ids, value), [1, ids.length]);
    const { logits } = await session.run({ input_ids: tensor(BigInt), attention_mask: tensor(() => 1n) });
    const width = logits!.dims[2]!;
    return (position) => (logits!.data as Float32Array).subarray(position * width, (position + 1) * width);
  });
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
      timer = setTimeout(() => reject(new Error('slow')), PATIENCE_MS);
    })]);
    recent.set(key, opinion);
    if (recent.size > FORMS * 2) recent.delete(recent.keys().next().value!);
    return opinion;
  } catch (error) {
    console.warn('KryptoPass model unavailable', error instanceof Error ? error.message : 'unknown');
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

/** Notes each decision, to examine it. Neither the site nor the text of the
 * page is kept. */
export async function note({ verdict, decision, opinions }: Judgement, ms: number): Promise<void> {
  const seen = {
    rules: verdict.reasons, action: decision.action, why: decision.why, purpose: decision.purpose,
    forms: opinions.map(({ purposes: [best] }) => ({ purpose: best!.is, confidence: Math.round(best!.confidence * 100) })),
    ms: Math.round(ms),
  };
  console.info('KryptoPass decision', JSON.stringify(seen));
  writing = writing.catch(() => {}).then(async () => {
    const old: unknown = (await browser.storage.local.get(KEY))[KEY];
    await browser.storage.local.set({ [KEY]: [...(Array.isArray(old) ? old : []), seen].slice(-KEPT) });
  });
  await writing.catch(() => {});
}
