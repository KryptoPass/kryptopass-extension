import { classify, type Intent, type Reason as RuleReason, type Target, type Verdict } from '@kryptopass/heuristics';
import type { Group, HeuristicsInput } from '@kryptopass/page-messages';
import type { Opinion, Purpose } from './opinion.ts';
export type { FieldRole, Guess, Opinion, Purpose } from './opinion.ts';

/** How sure the model must be to stop the rules or to back a form without any
 * cue, and to propose on its own. */
const BRAKE = 0.9;
const PROPOSE = 0.95;
const FIELD = 0.8;
/** Even a small chance of a new password is enough not to give the saved one. */
const NEW_PASSWORD = 0.2;
/** Forms read when the rules recognize none of them. */
const FORMS = 4;

type Targets = readonly [Target, ...Target[]];
export type Why =
  | 'agreed' | 'rulesOnly'
  | 'modelDisagrees' | 'modelProposes' | 'noCue'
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
  'insufficientEvidence', 'ambiguousField', 'emailOnly', 'secondaryAction', 'doubtfulDeclaration', 'hiddenPassword',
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
 * out. Without the model, the rules decide, and ask if no cue supports them. */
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
    // A code is part of signing in: taking one for the other is no conflict.
    if (best && seen && seen !== 'login' && seen !== 'verification' && best.confidence >= BRAKE) {
      return { action: 'ask', purpose: seen, why: 'modelDisagrees', targets };
    }
    if (verdict.kind === 'offerUsername') return { action: 'ask', purpose, why: 'unclear', targets };
    // It only looks like a sign-in, maybe in a language that the rules cannot
    // read: without somebody else to back it, ask.
    if (verdict.intent === 'login' && !verdict.cue && !(best && seen === 'login' && best.confidence >= BRAKE)) {
      return { action: 'ask', purpose, why: 'noCue', targets };
    }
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

/** `null` if the model is not available. */
export type Read = (group: Group) => Promise<Opinion | null>;
export type Judgement = Readonly<{
  decision: Decision;
  opinions: readonly Opinion[];
  /** What to carry out. Abstains whenever nothing can be filled. */
  verdict: Verdict;
  /** The user has to choose the account, even one allowed to go in alone. */
  asks: boolean;
}>;

/** The form of the page to act on. `manual` is for the user's gesture; in the
 * steps that follow by themselves nobody can be asked, so the model can only
 * stop them. */
export async function judge(input: HeuristicsInput, manual: boolean, read: Read): Promise<Judgement> {
  const verdict = classify(input, manual);
  const chosen = input.groups.find(({ id }) => id === verdict.group);
  if (chosen) {
    const opinion = await read(chosen);
    return carry(chosen.id, verdict, resolve(chosen, verdict, opinion), opinion ? [opinion] : [], manual);
  }
  const opinions: Opinion[] = [];
  const proposals: { group: Group; decision: Decision }[] = [];
  if (manual && verdict.reasons[0] === 'insufficientEvidence') {
    const shown = input.groups.filter(({ fields }) => fields.some(({ visible }) => visible));
    shown.sort((a, b) => Number(focused(b)) - Number(focused(a)));
    for (const group of shown.slice(0, FORMS)) {
      const opinion = await read(group);
      if (!opinion) break;
      opinions.push(opinion);
      const decision = resolve(group, classify({ groups: [group], incomplete: false }, manual), opinion);
      if (decision.action === 'ask') proposals.push({ group, decision });
    }
  }
  const only = proposals.length === 1 ? proposals[0] : proposals.find(({ group }) => focused(group));
  if (only) return carry(only.group.id, verdict, only.decision, opinions, manual);
  return { verdict, asks: false, opinions, decision: { action: 'nothing', purpose: verdict.intent, why: 'unclear' } };
}

const focused = (group: Group) => group.fields.some((field) => field.focused);

function carry(group: number, verdict: Verdict, decision: Decision, opinions: readonly Opinion[],
  manual: boolean): Judgement {
  if (!manual) {
    const stops = decision.why === 'modelDisagrees'
      && (decision.purpose === 'signup' || decision.purpose === 'passwordChange');
    return { decision, opinions, asks: false, verdict: stops
      ? { kind: 'abstain', intent: decision.purpose, group, reasons: ['conflictingSignals'] } : verdict };
  }
  if (decision.action !== 'ask') return { decision, opinions, verdict, asks: false };
  if (verdict.kind !== 'abstain') return { decision, opinions, verdict, asks: true };
  const { targets } = decision;
  const [first] = targets;
  const reasons = ['insufficientEvidence'] as const;
  return { decision, opinions, asks: true, verdict: targets.length === 1 && first.role === 'username'
    ? { kind: 'offerUsername', intent: 'uncertain', group, reasons, candidate: { role: 'username', refs: first.refs } }
    : { kind: 'match', intent: 'login', group, cue: false, reasons, targets } };
}
