import * as ort from 'onnxruntime-web/wasm';
import { browser } from 'wxt/browser';
import { FormModel, type Opinion } from '@kryptopass/form-model';
import type { Verdict } from '@kryptopass/heuristics';
import type { Group, HeuristicsInput } from '@kryptopass/page-messages';

const KEY = 'model:seen';
const KEPT = 200;
const FORMS = 4;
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

/** Notes what the model would have said, next to the rules. Nothing else reads
 * it: it cannot fill. Neither the site nor the text of the page is kept. */
export async function observe(input: HeuristicsInput, verdict: Verdict, path: string): Promise<void> {
  try {
    const chosen = input.groups.filter(({ id }) => id === verdict.group);
    // Without a choice, the rules hesitated between several or found none.
    const groups = chosen.length ? chosen : input.groups.slice(0, FORMS);
    if (!groups.length) return;
    const started = performance.now();
    const forms: { purpose: string; confidence: number }[] = [];
    for (const group of groups) {
      const { is, confidence } = (await read(group, path)).purposes[0]!;
      forms.push({ purpose: is, confidence: Math.round(confidence * 100) });
    }
    const seen = {
      rules: verdict.kind, intent: verdict.intent, forms, ms: Math.round(performance.now() - started),
    };
    console.info('KryptoPass model', JSON.stringify(seen));
    writing = writing.catch(() => {}).then(async () => {
      const old: unknown = (await browser.storage.local.get(KEY))[KEY];
      await browser.storage.local.set({ [KEY]: [...(Array.isArray(old) ? old : []), seen].slice(-KEPT) });
    });
    await writing;
  } catch (error) {
    console.warn('KryptoPass model unavailable', error instanceof Error ? error.name : 'unknown');
  }
}
