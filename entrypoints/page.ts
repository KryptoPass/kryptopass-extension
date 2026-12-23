import { Agent } from '../lib/page/agent';

// Injected on demand, so it can run twice in one page: keep a single agent.
const scope = globalThis as typeof globalThis & { kryptopassAgent?: Agent };

export default defineUnlistedScript(() => {
  scope.kryptopassAgent ??= new Agent();
});
