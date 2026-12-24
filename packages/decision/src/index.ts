import type { Opinion, Purpose } from '@kryptopass/form-model';
import type { Intent, Reason as RuleReason, Target, Verdict } from '@kryptopass/heuristics';
import type { Group } from '@kryptopass/page-messages';

/** How sure the model must be to stop the rules, and to propose on its own. */
const BRAKE = 0.9;
const PROPOSE = 0.95;
const FIELD = 0.8;
/** Even a small chance of a new password is enough not to give the saved one. */
const NEW_PASSWORD = 0.2;

type Targets = readonly [Target, ...Target[]];
export type Why =
  | 'agreed' | 'rulesOnly'
  | 'modelDisagrees' | 'modelProposes'
  | 'ruledOut' | 'notEligible' | 'unclear';
/** `ask` always shows the user what will be filled before anything is given. */
export type Decision = Readonly<{ purpose: Intent; why: Why }> & (
  | Readonly<{ action: 'fill' | 'ask'; targets: Targets }>
  | Readonly<{ action: 'nothing' }>
);

const intents: Record<Purpose, Intent> = {
  login: 'login', signup: 'signup', passwordChange: 'passwordChange', recovery: 'recovery',
  oneTimeCode: 'verification', payment: 'other', address: 'other', newsletter: 'other',
  contact: 'other', search: 'other', other: 'other',
};

/** The rules did not recognize the form, but found nothing firm against it. */
const open: ReadonlySet<RuleReason> = new Set([
  'insufficientEvidence', 'ambiguousField', 'emailOnly', 'secondaryAction', 'doubtfulDeclaration',
]);

/** Where the model would put a user and a password. Nothing if it is not clear. */
function proposed(group: Group, opinion: Opinion): Targets | undefined {
  const fields = new Map(group.fields.map((field) => [field.ref, field]));
  if (opinion.fields.some(({ newPassword }) => newPassword >= NEW_PASSWORD)) return;
  const sure = opinion.fields.filter(({ confidence }) => confidence >= FIELD);
  const users = sure.filter(({ is }) => is === 'username' || is === 'email');
  const secrets = sure.filter(({ is }) => is === 'currentPassword');
  if (users.length > 1 || secrets.length > 1) return;
  // A field for a password that the model does not take for one is suspicious.
  if (group.fields.some(({ ref, type, visible }) => visible && type === 'password'
    && ref !== secrets[0]?.ref)) return;
  const usable = (ref: number) => {
    const field = fields.get(ref);
    return field?.visible && field.editable && field.maxLength !== 0 && field.type !== 'search';
  };
  const targets = [
    ...users.map(({ ref }): Target => ({ role: 'username', refs: [ref] })),
    ...secrets.filter(({ ref }) => fields.get(ref)?.type === 'password')
      .map(({ ref }): Target => ({ role: 'password', refs: [ref] })),
  ].filter(({ refs }) => usable(refs[0]));
  const [first, ...rest] = targets;
  return first && [first, ...rest];
}

/** The only place where the rules and the model meet. The model can stop a fill
 * or propose one, but it never fills by itself nor against what the rules rule
 * out. Without the model, the rules decide as always. */
export function resolve(group: Group, verdict: Verdict, opinion: Opinion | null): Decision {
  const best = opinion?.purposes[0];
  const seen = best && intents[best.is];
  if (verdict.kind !== 'abstain') {
    const { intent: purpose } = verdict;
    const targets: Targets = verdict.kind === 'match' ? verdict.targets : [verdict.candidate];
    // The rules only saw a user: a sign-in confirms their doubt, not a conflict.
    if (verdict.kind === 'offerUsername' && best && seen === 'login' && best.confidence >= PROPOSE) {
      return { action: 'ask', purpose: 'login', why: 'modelProposes', targets };
    }
    if (best && seen && seen !== verdict.intent && best.confidence >= BRAKE) {
      return { action: 'ask', purpose: seen, why: 'modelDisagrees', targets };
    }
    if (verdict.kind === 'offerUsername') return { action: 'ask', purpose, why: 'unclear', targets };
    return { action: 'fill', purpose, why: seen === purpose ? 'agreed' : 'rulesOnly', targets };
  }
  const { intent, reasons } = verdict;
  if (!reasons.every((reason) => open.has(reason))) {
    return { action: 'nothing', purpose: intent, why: intent === 'uncertain' ? 'notEligible' : 'ruledOut' };
  }
  if (opinion && best && seen === 'login' && best.confidence >= PROPOSE) {
    const targets = proposed(group, opinion);
    if (targets) return { action: 'ask', purpose: 'login', why: 'modelProposes', targets };
  }
  return { action: 'nothing', purpose: best && seen && best.confidence >= BRAKE ? seen : intent, why: 'unclear' };
}
