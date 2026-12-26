import { classify } from '@kryptopass/heuristics';
import { PageParser } from '@kryptopass/page-parser';

function asksToSignIn(): boolean {
  const { input } = new PageParser(document, () => false).scan(true);
  return input.groups.some((group) => {
    const verdict = classify({ groups: [group], incomplete: input.incomplete }, true);
    return verdict.kind === 'match' && verdict.intent === 'login';
  });
}

/** Only after a submission advanced, on the same origin, for a bounded time.
 * A failed login can render its form well after the document loads. */
export function watchReturn(until: number, returned: () => void): () => void {
  let timer = window.setTimeout(inspect, 150);
  function inspect() {
    if (Date.now() >= until) return;
    if (asksToSignIn()) return returned();
    timer = window.setTimeout(inspect, 1500);
  }
  return () => window.clearTimeout(timer);
}
