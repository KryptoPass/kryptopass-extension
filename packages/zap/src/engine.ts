import * as ort from 'onnxruntime-web/wasm';

/** Runs the network and gives the outputs at a position. */
export type Run = (ids: readonly number[]) => Promise<(position: number) => ArrayLike<number>>;

/** `wasm`: address of the ONNX Runtime binary. */
export async function start(network: ArrayBuffer, wasm: string): Promise<Run> {
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmPaths = { wasm };
  const session = await ort.InferenceSession.create(network, { executionProviders: ['wasm'] });
  return async (ids) => {
    const tensor = (value: (id: number) => bigint) =>
      new ort.Tensor('int64', BigInt64Array.from(ids, value), [1, ids.length]);
    const { logits } = await session.run({ input_ids: tensor(BigInt), attention_mask: tensor(() => 1n) });
    const width = logits!.dims[2]!;
    return (position) => (logits!.data as Float32Array).subarray(position * width, (position + 1) * width);
  };
}
