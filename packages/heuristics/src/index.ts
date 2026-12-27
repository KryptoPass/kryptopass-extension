import type { Group, HeuristicsInput } from '@kryptopass/page-messages';
import { splitCode } from './code.ts';
import { abstain, gather } from './evidence.ts';
import { choose } from './targets.ts';
import type { Verdict } from './verdict.ts';
import { veto } from './vetoes.ts';
export { wantsEmail } from './fields.ts';
export { asksPassword } from './secret.ts';
export { accountFields, usernameStep } from './saving.ts';
export type { Intent, Reason, Role, Target, Verdict } from './verdict.ts';

function interpret(group: Group, manual: boolean): Verdict {
  const evidence = gather(group, manual);
  return veto(evidence)
    ?? (evidence.visible.some((s) => s.field.maxLength === 1) ? splitCode(evidence) : choose(evidence));
}

/** `manual` is for the user's gesture: it may also target fields with text. */
export function classify(input: HeuristicsInput, manual: boolean): Verdict {
  if (input.incomplete) return abstain(null, 'incompleteScan');
  const results = input.groups.map((group) => interpret(group, manual));
  const candidates = results.filter((result) => result.kind !== 'abstain');
  if (!candidates.length) {
    return results.length === 1 ? results[0]! : abstain(null, 'insufficientEvidence');
  }
  if (candidates.length === 1) return candidates[0]!;
  const focused = input.groups.find((group) => group.fields.some((field) => field.focused));
  const winner = candidates.find((result) => result.group === focused?.id);
  return winner ? { ...winner, reasons: [...winner.reasons, 'focusTieBreak'] }
    : abstain(null, 'ambiguousGroup');
}
