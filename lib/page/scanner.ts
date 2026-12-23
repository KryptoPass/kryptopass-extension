import type { Hint } from '../protocol';
import { classify, type Kind } from './classifier';

const TYPES = ['text', 'email', 'password', 'tel', 'number'];

export type Login = Map<Hint, HTMLInputElement>;

export function isUsable(input: HTMLInputElement): boolean {
  if (!input.isConnected || input.disabled || input.readOnly) return false;
  const box = input.getBoundingClientRect();
  return (
    box.width > 1 &&
    box.height > 1 &&
    input.checkVisibility({ opacityProperty: true, visibilityProperty: true })
  );
}

/** The login of the page, or an empty map when there is none or it is unclear. */
export function findLogin(): Login {
  const groups = new Map<HTMLFormElement | null, [HTMLInputElement, Kind][]>();
  for (const input of document.querySelectorAll('input')) {
    if (!TYPES.includes(input.type) || !isUsable(input)) continue;
    const kind = classify(input);
    if (!kind) continue;
    const group = groups.get(input.form) ?? [];
    group.push([input, kind]);
    groups.set(input.form, group);
  }

  let best: Login = new Map();
  let bestScore = 0;
  for (const group of groups.values()) {
    const score = rank(group);
    if (score <= bestScore) continue;
    bestScore = score;
    best = new Map();
    for (const [input, { hint }] of group) if (!best.has(hint)) best.set(hint, input);
  }
  return best;
}

function rank(group: [HTMLInputElement, Kind][]): number {
  // Sign-up and password-change forms: a new password, or more than one.
  if (group.some(([, { hint }]) => hint === 'newPassword')) return 0;
  const passwords = group.filter(([, { hint }]) => hint === 'password').length;
  if (passwords > 1) return 0;

  const focused = group.some(([input]) => input === document.activeElement);
  if (!focused && !group.some(([, { sure }]) => sure)) return 0;
  return (focused ? 4 : 0) + (passwords ? 2 : 0) + 1;
}
