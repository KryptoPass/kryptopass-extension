import type { Values } from '../protocol';
import { isUsable, type Login } from './scanner';

const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;

/** Fills empty fields and leaves the focus on the last one. Never submits. */
export function fill(login: Login, values: Values): void {
  let last: HTMLInputElement | undefined;
  for (const [hint, input] of login) {
    const value = values[hint];
    if (value === undefined || input.value !== '' || !isUsable(input)) continue;
    // The native setter plus events: frameworks such as React ignore `value = x`.
    setValue?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    last = input;
  }
  last?.focus();
}
