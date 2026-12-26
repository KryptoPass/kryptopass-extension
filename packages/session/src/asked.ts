import type { Target, Verdict } from '@kryptopass/heuristics';

/** What the page asks for now. Nothing here comes from an earlier step. */
export function asked(verdict: Verdict): readonly Target[] {
  return verdict.kind === 'match' ? verdict.targets
    : verdict.kind === 'offerUsername' ? [verdict.candidate] : [];
}
