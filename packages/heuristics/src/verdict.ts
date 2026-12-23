export type Intent = 'login' | 'signup' | 'passwordChange' | 'recovery'
  | 'verification' | 'other' | 'uncertain';
export type Role = 'username' | 'password' | 'oneTimeCode';
export type Target<R extends Role = Role> = Readonly<{ ref: number; role: R }>;
export type Reason = 'autocomplete' | 'fieldLabel' | 'heading' | 'action'
  | 'fieldLayout' | 'focusTieBreak' | 'emailOnly' | 'newsletter'
  | 'newPassword' | 'multiplePasswords' | 'conflictingSignals'
  | 'ambiguousGroup' | 'ambiguousField' | 'ineligibleField' | 'filledFields'
  | 'truncatedGroup' | 'incompleteScan' | 'insufficientEvidence';

export type Verdict = Readonly<{
  reasons: readonly [Reason, ...Reason[]];
} & (
  | { kind: 'abstain'; intent: Intent; group: number | null }
  | { kind: 'offerUsername'; intent: 'uncertain'; group: number;
      candidate: Target<'username'> }
  | { kind: 'match'; intent: 'login'; group: number;
      targets: readonly [Target, ...Target[]] }
  | { kind: 'match'; intent: 'verification'; group: number;
      targets: readonly [Target<'oneTimeCode'>] }
)>;
