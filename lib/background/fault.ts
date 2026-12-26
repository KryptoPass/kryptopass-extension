/** Why something could not be done. Unlike the message of an error of the
 * browser, which may carry an address, it can be noted. */
export type Reason =
  | 'noTopDocument' | 'noSnapshot' | 'watchRefused' | 'pageSilent' | 'fieldsNotReady' | 'documentChanged'
  | 'decisionChanged' | 'fieldsChanged' | 'userChanged' | 'incompleteReplacement' | 'codeDoesNotFit' | 'writeFailed'
  | 'hostUnavailable' | 'hostNotInstalled' | 'hostForbidden' | 'hostExited' | 'hostRefused' | 'hostInvalid'
  | 'notAllowed' | 'noReceiver' | 'tabGone' | 'slow' | 'unexpected';

export class Fault extends Error {
  readonly reason: Reason;

  constructor(reason: Reason) {
    super(reason);
    this.reason = reason;
  }
}

/** What the browser says, in its own words. */
const said: readonly (readonly [RegExp, Reason])[] = [
  [/native messaging host not found/i, 'hostNotInstalled'],
  [/native messaging host is forbidden/i, 'hostForbidden'],
  [/native host has exited|communicating with the native/i, 'hostExited'],
  [/cannot access|cannot be scripted|must request permission/i, 'notAllowed'],
  [/receiving end does not exist|message (port|channel) closed/i, 'noReceiver'],
  [/no tab with id|no document with id|frame .*removed|tab was closed/i, 'tabGone'],
];

export function reasonOf(error: unknown): Reason {
  if (error instanceof Fault) return error.reason;
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  return said.find(([pattern]) => pattern.test(message))?.[1] ?? 'unexpected';
}
