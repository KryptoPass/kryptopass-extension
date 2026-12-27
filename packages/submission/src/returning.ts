import { classify } from '@kryptopass/heuristics';
import { PageParser } from '@kryptopass/page-parser';

/** A new password is asked again by the form that asked for it: a sign-in after
 * creating an account is what comes next. */
function asksAgain(fresh: boolean): boolean {
  const { input } = new PageParser(document, () => false).scan(true);
  return input.groups.some((group) => {
    const verdict = classify({ groups: [group], incomplete: input.incomplete }, true);
    if (!fresh) return verdict.kind === 'match' && verdict.intent === 'login';
    return ['signup', 'passwordChange', 'recovery'].includes(verdict.intent)
      && group.fields.some(({ type, visible, editable }) => type === 'password' && visible && editable);
  });
}

/** Only after a submission advanced, on the same origin, for a bounded time.
 * A failed login can render its form well after the document loads. */
export function watchReturn(until: number, fresh: boolean, returned: () => void): () => void {
  let timer = window.setTimeout(inspect, 150);
  function inspect() {
    if (Date.now() >= until) return;
    if (asksAgain(fresh)) return returned();
    timer = window.setTimeout(inspect, 1500);
  }
  return () => window.clearTimeout(timer);
}
