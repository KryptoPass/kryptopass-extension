import type { Write } from '@kryptopass/page-messages';
import type { PageParser } from '@kryptopass/page-parser';
import { markFresh } from './fresh';

const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;

// Isolated world, never serialized. An edit (even if undone) or the original
// deadline ends permission to replace the value in this exact node.
type Mark = { value: string; group: number; until: number; clear: () => void };
const marks = new WeakMap<HTMLInputElement, Mark>();

export function written(input: HTMLInputElement, group: number): boolean {
  const mark = marks.get(input);
  if (!mark) return false;
  if (mark.group === group && Date.now() < mark.until && input.value === mark.value) return true;
  mark.clear();
  return false;
}

function remember(input: HTMLInputElement, group: number, value: string, until: number): void {
  marks.get(input)?.clear();
  const mark = { group, value, until, clear };
  marks.set(input, mark);
  function clear() {
    if (marks.get(input) === mark) marks.delete(input);
    mark.value = '';
    input.removeEventListener('input', clear, true);
    input.removeEventListener('change', clear, true);
    window.removeEventListener('pagehide', clear);
    window.clearTimeout(timer);
  }
  const timer = window.setTimeout(clear, Math.max(0, until - Date.now()));
  input.addEventListener('input', clear, true);
  input.addEventListener('change', clear, true);
  window.addEventListener('pagehide', clear, { once: true });
}

/** Events from each write can replace the remaining inputs. Never submit. */
export function fill(parser: PageParser, capture: number, writes: readonly Write[], until: number,
  fresh: readonly number[]): number[] {
  const refs: number[] = [];
  const split = writes.length > 3;
  let last: HTMLInputElement | undefined;
  for (const { ref, value } of writes) {
    const input = parser.resolve(capture, ref, refs.length > 0);
    if (!input || !setValue || Date.now() >= until) break;
    markFresh(input, fresh.includes(ref));
    setValue.call(input, value);
    if (input.value !== value) break;
    input.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    if (split && input.value !== value) break;
    refs.push(ref);
    if (!split && input.value === value) remember(input, parser.groupOf(ref), value, until);
    last = input;
  }
  last?.focus();
  return refs;
}
