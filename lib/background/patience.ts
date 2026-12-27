const TURN_MS = 200;

/** Waits for something up to `ms`, without counting the time in which this
 * worker was too busy to listen: loading the model can stop it for seconds,
 * and then the answer is already in line behind the clock. */
export function patient<T>(waited: Promise<T>, ms: number, late: () => Error): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tooLong = new Promise<never>((_, reject) => {
    let left = Math.ceil(ms / TURN_MS);
    const turn = () => {
      if (left-- > 0) timer = setTimeout(turn, TURN_MS);
      else reject(late());
    };
    turn();
  });
  return Promise.race([waited, tooLong]).finally(() => clearTimeout(timer));
}
