import data from './words.json' with { type: 'json' };

type Cue = { [L in keyof typeof data]: keyof typeof data[L] }[keyof typeof data];
const languages: Partial<Record<Cue, readonly string[]>>[] = Object.values(data);

export function words(...parts: string[]): string {
  return parts.join(' ').normalize('NFD').replace(/\p{M}/gu, '')
    .replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2').toLowerCase()
    // Mixed-script text need not put spaces around a label like "E-mail".
    .replace(/((?:(?!\p{Script=Latin})\p{L})+)/gu, ' $1 ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

// Only letters, digits and spaces reach the pattern. Join words for field
// identifiers like "firstname", but allow gaps only where the rule says so.
function alternatives(cue: Cue, separator = ' '): string {
  const phrases = languages.flatMap((language) => language[cue] ?? []);
  const normalized = new Set(phrases.map((phrase) => words(phrase)).filter(Boolean));
  if (!normalized.size) return '(?!)';
  return `(?:${[...normalized].map((phrase) => phrase.replaceAll(' ', separator)).join('|')})`;
}

function contains(...patterns: string[]): RegExp {
  return new RegExp(`(?<!\\S)(?:${patterns.join('|')})(?!\\S)`, 'u');
}

function exact(cue: Cue): RegExp {
  return new RegExp(`^${alternatives(cue)}$`, 'u');
}

const modifiers = ` (?:${alternatives('accountModifier')} ){0,3}`;
export const signup = contains(alternatives('signup', ' ?'), alternatives('createAccount', modifiers));
export const change = contains(alternatives('change'));
export const forgot = new RegExp(contains(alternatives('forgot')), 'gu');
export const recover = contains(alternatives('forgot'), alternatives('recovery'));
export const newsletter = contains(alternatives('newsletter'));
export const login = contains(alternatives('login', ' ?'));
export const loginOnly = exact('loginOnly');
export const loginButton = exact('loginButton');
export const profile = contains(alternatives('profile', ' ?'));
export const newPassword = contains(alternatives('newPassword', ' ?'));
export const confirmation = contains(alternatives('confirmation'));
export const code = contains(alternatives('verification'));
export const codeWord = contains(alternatives('code'));
export const otpLabel = contains(alternatives('otp'));
export const user = contains(alternatives('user', ' ?'));
/** Anywhere in a word: `txtNewPassword1`, 新しいパスワード. */
export const secretPart = new RegExp(alternatives('secretPart'), 'u');
/** About a password, but not one. */
export const notSecret = contains(alternatives('notSecret'));
export const secretWord = contains(alternatives('secret'));
export const email = contains(alternatives('email', ' ?'));
export const notCode = contains(alternatives('notCode'));
export const notAccount = contains(alternatives('notCode'), alternatives('identification'));
export const replaces = contains(alternatives('modify') + ' (?:[^ ]+ ){0,3}' + alternatives('account'));
export const aside = contains(alternatives('secondary'));
export const phone = contains(alternatives('phone'));
