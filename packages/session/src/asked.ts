import type { Intent, Target, Verdict } from '@kryptopass/heuristics';
import type { Operation } from '@kryptopass/operation';

/** What the page asks for now. Nothing here comes from an earlier step. */
export type Asked = Readonly<{
  /** `null` if the page does not say what it is for. */
  operation: Operation | null;
  targets: readonly Target[];
}>;

const operations: Readonly<Record<Intent, Operation | null>> = {
  login: 'signIn', signup: 'create', passwordChange: 'update', recovery: 'update',
  verification: null, other: null, uncertain: null,
};

export function asked(verdict: Verdict): Asked {
  return {
    operation: operations[verdict.intent],
    targets: verdict.kind === 'match' ? verdict.targets
      : verdict.kind === 'offerUsername' ? [verdict.candidate] : [],
  };
}
