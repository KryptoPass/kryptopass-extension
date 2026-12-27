import { classify, type Intent, type Reason as RuleReason, type Target, type Verdict } from '@kryptopass/heuristics';
import type { Group, HeuristicsInput } from '@kryptopass/page-messages';
import type { Opinion, Purpose } from './opinion.ts';
import { NEW_PASSWORD, understand, type Reading } from './reading.ts';
export { understand, type Content, type Flow, type Reading } from './reading.ts';
export type { FieldRole, Guess, Opinion, Purpose } from './opinion.ts';

/** How sure the model must be to decide alone, and to propose when it does not. */
const LEAD = 0.9;
const FIELD = 0.8;
/** Forms read when the rules recognize none of them. */
const FORMS = 4;

type Targets = readonly [Target, ...Target[]];
export type Why =
  | 'agreed' | 'modelOnly' | 'rulesOnly'
  | 'modelDisagrees' | 'modelProposes' | 'pageDenies' | 'noCue'
  /** Only says whose password was forgotten. */
  | 'forgotten'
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

/** What the rules read in the page itself, and is no matter of opinion. */
const facts: ReadonlySet<RuleReason> = new Set(['newPassword', 'doubtfulDeclaration', 'multiplePasswords', 'truncatedGroup']);
/** There is nowhere to write, whatever the form is for. */
const closed: ReadonlySet<RuleReason> = new Set(['ineligibleField', 'filledFields']);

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

/** The only place where the rules and the model meet. The model leads: if it is
 * sure, the rules only add what the page states against it, and then the user
 * is asked. They decide where the model doubts or is missing. */
export function resolve(group: Group, verdict: Verdict, opinion: Opinion | null): Decision {
  const best = opinion?.purposes[0];
  const seen = best && intents[best.is];
  const leads = best !== undefined && best.confidence >= LEAD;
  const known: Targets | undefined = verdict.kind === 'match' ? verdict.targets
    : verdict.kind === 'offerUsername' ? [verdict.candidate] : undefined;
  if (opinion && seen === 'login' && !(verdict.kind === 'match' && verdict.intent === 'login')) {
    const targets = known ?? (verdict.reasons.some((reason) => closed.has(reason)) ? undefined : proposed(group, opinion));
    if (targets && !(verdict.kind === 'match' && verdict.intent === 'verification')) {
      if (!leads) return { action: 'ask', purpose: 'login', why: 'modelProposes', targets };
      return verdict.reasons.some((reason) => facts.has(reason))
        ? { action: 'ask', purpose: 'login', why: 'pageDenies', targets }
        : { action: 'fill', purpose: 'login', why: 'modelOnly', targets };
    }
  }
  if (known) {
    const { intent: purpose } = verdict;
    // A code is part of signing in: taking one for the other is no conflict.
    if (leads && seen && seen !== 'login' && seen !== 'verification') {
      return { action: 'ask', purpose: seen, why: 'modelDisagrees', targets: known };
    }
    if (verdict.kind === 'offerUsername') return { action: 'ask', purpose, why: 'unclear', targets: known };
    // It only looks like a sign-in, maybe in a language that the rules cannot
    // read: without somebody else to back it, ask.
    if (verdict.kind === 'match' && verdict.intent === 'login' && !verdict.cue && !(leads && seen === 'login')) {
      return { action: 'ask', purpose, why: 'noCue', targets: known };
    }
    return { action: 'fill', purpose, why: seen === purpose ? 'agreed' : 'rulesOnly', targets: known };
  }
  const { intent, reasons } = verdict;
  if (leads && seen && seen !== 'login') return { action: 'nothing', purpose: seen, why: 'ruledOut' };
  return { action: 'nothing', purpose: intent, why: reasons.some((reason) => closed.has(reason)) ? 'notEligible' : 'unclear' };
}

/** `null` if the model is not available. */
export type Read = (group: Group) => Promise<Opinion | null>;
export type Judgement = Readonly<{
  decision: Decision;
  opinions: readonly Opinion[];
  /** What the page asks for, also when nothing can be filled. */
  reading: Reading | null;
  /** What to carry out. Abstains whenever nothing can be filled. */
  verdict: Verdict;
  /** The user has to choose the account, even one allowed to go in alone. */
  asks: boolean;
}>;

/** The form of the page to act on. `manual` is for the user's gesture. In the
 * steps that follow by themselves nobody can be asked, so the model fills only
 * what it is sure of. */
export async function judge(input: HeuristicsInput, manual: boolean, read: Read): Promise<Judgement> {
  const judgement = await form(input, manual, read);
  return (manual && forgotten(input, judgement)) || judgement;
}

/** A form to recover the password takes a username and nothing else. The user
 * always chooses it: no permission to sign in covers this. */
function forgotten({ groups }: HeuristicsInput, judgement: Judgement): Judgement | undefined {
  const { reading, verdict, decision } = judgement;
  if (reading?.flow !== 'recover' || decision.action !== 'nothing') return;
  const [only, ...others] = reading.fields.filter(({ holds }) => holds === 'identity');
  const group = groups.find(({ fields }) => fields.some(({ ref }) => ref === only?.ref));
  const field = group?.fields.find(({ ref }) => ref === only!.ref);
  if (!group || others.length || group.truncated || !field?.editable) return;
  const candidate = { role: 'username', refs: [field.ref] } as const;
  return {
    ...judgement, asks: true,
    decision: { action: 'ask', purpose: 'recovery', why: 'forgotten', targets: [candidate] },
    verdict: { kind: 'offerUsername', intent: 'uncertain', group: group.id, reasons: verdict.reasons, candidate },
  };
}

async function form(input: HeuristicsInput, manual: boolean, read: Read): Promise<Judgement> {
  const verdict = classify(input, manual);
  const chosen = input.groups.find(({ id }) => id === verdict.group);
  if (chosen) {
    const opinion = await read(chosen);
    return {
      ...carry(chosen.id, verdict, resolve(chosen, verdict, opinion), opinion ? [opinion] : [], manual),
      reading: understand(chosen, verdict, opinion),
    };
  }
  const opinions: Opinion[] = [];
  const proposals: { group: Group; decision: Decision }[] = [];
  const readings: { group: Group; reading: Reading }[] = [];
  if (manual && verdict.reasons[0] === 'insufficientEvidence') {
    const shown = input.groups.filter(({ fields }) => fields.some(({ visible }) => visible));
    shown.sort((a, b) => Number(focused(b)) - Number(focused(a)));
    for (const group of shown.slice(0, FORMS)) {
      const opinion = await read(group);
      if (!opinion) break;
      opinions.push(opinion);
      const own = classify({ groups: [group], incomplete: false }, manual);
      const decision = resolve(group, own, opinion);
      const reading = understand(group, own, opinion);
      if (reading.flow) readings.push({ group, reading });
      if (decision.action !== 'nothing') proposals.push({ group, decision });
    }
  }
  const only = pick(proposals);
  const reading = (only ? readings.find(({ group }) => group === only.group) : pick(readings))?.reading ?? null;
  if (only) return { ...carry(only.group.id, verdict, only.decision, opinions, manual), reading };
  return { reading, verdict, asks: false, opinions, decision: { action: 'nothing', purpose: verdict.intent, why: 'unclear' } };
}

const focused = (group: Group) => group.fields.some((field) => field.focused);
/** The only one, or the one the user is in. */
const pick = <T extends { group: Group }>(all: readonly T[]) =>
  all.length === 1 ? all[0] : all.find(({ group }) => focused(group));

function carry(group: number, verdict: Verdict, decision: Decision, opinions: readonly Opinion[],
  manual: boolean): Omit<Judgement, 'reading'> {
  if (!manual && decision.action === 'ask') {
    return { decision, opinions, asks: false, verdict: decision.why === 'modelDisagrees'
      ? { kind: 'abstain', intent: decision.purpose, group, reasons: ['conflictingSignals'] } : verdict };
  }
  const asks = decision.action === 'ask';
  if (decision.action === 'nothing' || verdict.kind === 'match') return { decision, opinions, verdict, asks };
  const { targets } = decision;
  const [first] = targets;
  const reasons = ['insufficientEvidence'] as const;
  return { decision, opinions, asks, verdict: asks && targets.length === 1 && first.role === 'username'
    ? { kind: 'offerUsername', intent: 'uncertain', group, reasons, candidate: { role: 'username', refs: first.refs } }
    : { kind: 'match', intent: 'login', group, cue: false, reasons, targets } };
}
