import type { Write } from '@kryptopass/page-messages';
import type { PageParser } from '@kryptopass/page-parser';

const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;

/** Events from each write can replace the remaining inputs. Never submit. */
export function fill(parser: PageParser, capture: number, writes: readonly Write[], until: number): number[] {
  const refs: number[] = [];
  let last: HTMLInputElement | undefined;
  for (const { ref, value } of writes) {
    const input = parser.resolve(capture, ref, refs.length > 0);
    if (!input || !setValue || Date.now() >= until) break;
    setValue.call(input, value);
    if (input.value !== value) break;
    refs.push(ref);
    input.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    last = input;
  }
  last?.focus();
  return refs;
}
