import * as ort from 'onnxruntime-web/wasm';

/** The first layers, which both heads share, and each head with its own. */
export type Networks = Readonly<{
  trunk: ArrayBuffer;
  forms: ArrayBuffer;
  /** Only opened if someone asks: most pages have no new password. */
  rules: () => Promise<ArrayBuffer>;
}>;
/** The outputs at a position. */
export type Outputs = (position: number) => ArrayLike<number>;

const open = (network: ArrayBuffer) => ort.InferenceSession.create(network, { executionProviders: ['wasm'] });

function rows(output: ort.Tensor): Outputs {
  const width = output.dims[2]!;
  return (position) => (output.data as Float32Array).subarray(position * width, (position + 1) * width);
}

/** Runs the networks. */
export class Engine {
  private readonly trunk: ort.InferenceSession;
  private readonly first: ort.InferenceSession;
  private readonly fetchRules: Networks['rules'];
  private second?: Promise<ort.InferenceSession>;

  private constructor(trunk: ort.InferenceSession, first: ort.InferenceSession, fetchRules: Networks['rules']) {
    this.trunk = trunk;
    this.first = first;
    this.fetchRules = fetchRules;
  }

  /** `wasm`: address of the ONNX Runtime binary. */
  static async start({ trunk, forms, rules }: Networks, wasm: string): Promise<Engine> {
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.wasmPaths = { wasm };
    return new Engine(await open(trunk), await open(forms), rules);
  }

  private async shared(ids: readonly number[]) {
    const tensor = (value: (id: number) => bigint) =>
      new ort.Tensor('int64', BigInt64Array.from(ids, value), [1, ids.length]);
    const attention_mask = tensor(() => 1n);
    const { hidden } = await this.trunk.run({ input_ids: tensor(BigInt), attention_mask });
    return { hidden: hidden!, attention_mask };
  }

  async forms(ids: readonly number[]): Promise<Outputs> {
    return rows((await this.first.run(await this.shared(ids))).logits!);
  }

  async rules(ids: readonly number[]): Promise<Outputs> {
    this.second ??= this.fetchRules().then(open).catch((error: unknown) => {
      this.second = undefined;
      throw error;
    });
    const second = await this.second;
    const { hidden } = await this.shared(ids);
    const attention_mask = new ort.Tensor('float32', new Float32Array(ids.length).fill(1), [1, ids.length]);
    return rows((await second.run({ hidden, attention_mask })).rules!);
  }
}
