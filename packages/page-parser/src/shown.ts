import type { Shown } from '@kryptopass/page-messages';
import { acrossHosts, visible } from './groups';

const address = /^[^\s@<>()"',;:]+@[^\s@<>()"',;:]+\.[^\s@<>()"',;:]{2,}$/;
const identifier = /^(user|username|user_?name|login|loginfmt|login_?id|email|identifier|account)$/i;
const region = 'form, [role="form"], dialog, [role="dialog"], main, [role="main"]';
// Addresses to write to, not to sign in with.
const aside = 'footer, nav, aside, a[href^="mailto:" i], [role="contentinfo"], script, style, noscript, template';

/** Never widen the search after finding more than one identity. */
function only(names: string[]): Shown {
  const found = new Map(names.map((name) => [name.toLowerCase(), name]));
  return found.size > 1 ? false : names[0] ?? null;
}

function inFields(root: Element, except: ReadonlySet<Element>): Shown {
  const names: string[] = [];
  for (const node of root.querySelectorAll('input')) {
    const name = node.value.trim();
    if (except.has(node) || !name || name.length > 254 || node.type === 'password') continue;
    const tokens = node.autocomplete.split(/\s+/);
    const named = tokens.includes('username') || tokens.includes('email')
      || identifier.test(node.name) || identifier.test(node.id);
    // A hidden field may hold anything: only an address is recognizable.
    if (node.type === 'hidden' ? named && address.test(name)
      : ['text', 'email', 'tel'].includes(node.type) && (named || node.type === 'email')) names.push(name);
  }
  return only(names);
}

/** An address that is a whole text of its own, not part of a sentence. */
function inText(root: Element): Shown {
  const names: string[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(), visited = 0; node; node = walker.nextNode()) {
    if (++visited > 4000) return false;
    const text = node.textContent?.trim() ?? '';
    if (text.length > 254 || !address.test(text)) continue;
    const parent = node.parentElement;
    if (parent && !acrossHosts(parent, aside) && visible(parent)) names.push(text);
  }
  return only(names);
}

/** `sure`: it comes from a field, not from a text that may be anybody's. */
export type Found = Readonly<{ name: string; sure: boolean }> | false | null;
const found = (name: Shown, sure: boolean): Found => typeof name === 'string' ? { name, sure } : name;

/** The user the page says is signing in, when it already knows: a username
 * field that is filled or hidden, or else the only address shown nearby. */
export function shownUser(root: Element, except: ReadonlySet<Element>): Found {
  const first = root instanceof HTMLInputElement ? root.parentElement?.closest(region) : root;
  if (!first) return null;
  const field = inFields(first, except);
  if (field !== null) return found(field, true);
  for (let area: Element | null | undefined = first; area; area = area.parentElement?.closest(region)) {
    const text = inText(area);
    if (text !== null) return found(text, false);
  }
  return found(inText(document.body), false);
}
