import type { Value } from '@kryptopass/operation';

export type Intent = 'login' | 'signup' | 'passwordChange' | 'recovery'
  | 'verification' | 'other' | 'uncertain';
/** What a field takes. */
export type Role = Value;
/** Several cells can share one code, requested once from the vault. */
export type Target<R extends Role = Role> = Readonly<{ refs: readonly [number, ...number[]]; role: R }>;
export type Reason = 'autocomplete' | 'fieldLabel' | 'heading' | 'action'
  | 'fieldLayout' | 'focusTieBreak' | 'emailOnly' | 'newsletter'
  | 'newPassword' | 'multiplePasswords' | 'hiddenPassword' | 'conflictingSignals'
  | 'ambiguousGroup' | 'ambiguousField' | 'ineligibleField' | 'filledFields'
  | 'secondaryAction' | 'doubtfulDeclaration' | 'truncatedGroup' | 'incompleteScan' | 'insufficientEvidence';

export type Verdict = Readonly<{
  reasons: readonly [Reason, ...Reason[]];
} & (
  | { kind: 'abstain'; intent: Intent; group: number | null }
  | { kind: 'offerUsername'; intent: 'uncertain'; group: number;
      candidate: Target<'username'> }
  /** `cue`: something says that it is a sign-in, not just that it looks like one. */
  | { kind: 'match'; intent: 'login'; group: number; cue: boolean;
      targets: readonly [Target, ...Target[]] }
  | { kind: 'match'; intent: 'verification'; group: number;
      targets: readonly [Target<'oneTimeCode'>] }
)>;
