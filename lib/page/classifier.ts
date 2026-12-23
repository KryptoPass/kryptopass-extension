import type { Hint } from '../protocol';

const AUTOCOMPLETE: Record<string, Hint> = {
  username: 'username',
  'current-password': 'password',
  'new-password': 'newPassword',
  'one-time-code': 'oneTimeCode',
};
const USERNAME = /user|login|account|usuario|cuenta/i;
const EMAIL = /e-?mail|correo/i;
const CODE = /otp|2fa|mfa|verification|c[oó]digo|one.?time/i;

export interface Kind {
  hint: Hint;
  /** False when only an email was recognised: it may be a newsletter. */
  sure: boolean;
}

export function classify(input: HTMLInputElement): Kind | null {
  for (const token of input.autocomplete.toLowerCase().split(/\s+/)) {
    const hint = AUTOCOMPLETE[token];
    if (hint) return { hint, sure: true };
  }
  if (input.type === 'password') return { hint: 'password', sure: true };
  if (input.type === 'search') return null;
  const text = [input.name, input.id, input.placeholder, input.ariaLabel].join(' ');
  if (input.type !== 'email' && CODE.test(text)) return { hint: 'oneTimeCode', sure: true };
  if (USERNAME.test(text)) return { hint: 'username', sure: true };
  if (input.type === 'email' || EMAIL.test(text)) return { hint: 'username', sure: false };
  return null;
}
