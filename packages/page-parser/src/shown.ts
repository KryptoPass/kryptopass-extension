import { acrossHosts, visible } from './groups';

const address = /^[^\s@<>()"',;:]+@[^\s@<>()"',;:]+\.[^\s@<>()"',;:]{2,}$/;
const identifier = /^(user|username|user_?name|login|loginfmt|login_?id|email|identifier|account)$/i;
const region = 'form, [role="form"], dialog, [role="dialog"], main, [role="main"]';
// Addresses to write to, not to sign in with.
const aside = 'footer, nav, aside, a[href^="mailto:" i], [role="contentinfo"], script, style, noscript, template';

/** Different spellings of one user count once; two users count as none. */
function only(names: string[]): string | null {
  const found = new Map(names.map((name) => [name.toLowerCase(), name]));
  return found.size === 1 ? [...found.values()][0]! : null;
}

function inFields(root: Element, except: ReadonlySet<Element>): string | null {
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
function inText(root: Element): string | null {
  const names: string[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(), visited = 0; node; node = walker.nextNode()) {
    if (++visited > 4000) return null;
    const text = node.textContent?.trim() ?? '';
    if (text.length > 254 || !address.test(text)) continue;
    const parent = node.parentElement;
    if (parent && !acrossHosts(parent, aside) && visible(parent)) names.push(text);
  }
  return only(names);
}

/** The user the page says is signing in, when it already knows: a username
 * field that is filled or hidden, or else the only address shown nearby. */
export function shownUser(root: Element, except: ReadonlySet<Element>): string | null {
  const first = root instanceof HTMLInputElement ? root.parentElement?.closest(region) : root;
  if (!first) return null;
  const field = inFields(first, except);
  if (field) return field;
  for (let area: Element | null | undefined = first; area; area = area.parentElement?.closest(region)) {
    const text = inText(area);
    if (text) return text;
  }
  return inText(document.body);
}
