import { Agent } from '../lib/page/agent';
import type { PageState } from '../lib/protocol';

// Injected on demand, so it can run twice in one page: keep a single agent.
const scope = globalThis as typeof globalThis & { kryptopassAgent?: Agent };

export default defineUnlistedScript((): PageState => {
  scope.kryptopassAgent ??= new Agent();
  return scope.kryptopassAgent.describe();
});
