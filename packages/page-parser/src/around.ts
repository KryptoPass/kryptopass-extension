import { limits, type Around } from '@kryptopass/page-messages';

// What the model reads was gathered for its training by `rules/pieces.js`
// (kryptopass-form-model): the same texts, in the same order.
const LENGTH = 300;
const CLIMBS = 7;
const NEIGHBOURS = 14;
const BLOCK = 'p,li,div,label,td,th,dt,dd,h1,h2,h3,h4,h5,h6,small,legend,figcaption,form,fieldset,section,ul,ol,tr,table,button,a';
const SKIP = 'script,style,noscript,select,textarea,svg,template,nav,footer,header';
const ENTRY = 'input:not([type=hidden],[type=checkbox],[type=radio],[type=submit],[type=button],[type=image],[type=reset])';

const clean = (text: string | null) => (text ?? '').replace(/\s+/g, ' ').trim();
const up = (node: Element): Element | null => {
  const tree = Node.prototype.getRootNode.call(node);
  return node.parentElement ?? (tree instanceof ShadowRoot ? tree.host : null);
};

/** The part of the page that speaks of a field: its form, or less if it is big. */
function areaOf(field: Element): Element {
  let area = field;
  for (let step = 0; step < CLIMBS; step++) {
    const next = up(area);
    if (!next || next.matches('body,html')
      || next.querySelectorAll('input:not([type=hidden])').length > NEIGHBOURS) break;
    area = next;
    if (area.matches('form,dialog,[role="dialog"]')) break;
  }
  return area;
}

/** Whether a text belongs to a field that is not one of these: what a site asks
 * of a user name reads the same as what it asks of a password. */
function ofAnother(block: Element, fields: ReadonlySet<Element>): boolean {
  const control = block.closest('label')?.control;
  if (control) return !fields.has(control);
  const id = block.closest('[id]')?.id;
  for (let area: Element | null = block; area; area = area.parentElement) {
    const near = [...area.querySelectorAll(ENTRY)];
    if (!near.length) continue;
    const named = id ? near.filter((node) => `${node.getAttribute('aria-describedby') ?? ''} ${node.getAttribute('aria-errormessage') ?? ''}`
      .split(/\s+/).includes(id)) : [];
    return !(named.length ? named : near).some((node) => fields.has(node));
  }
  return false;
}

/** The texts around a new password and what its field declares. Never what a
 * field holds. */
export function around(fields: readonly HTMLInputElement[]): Around {
  const own = new Set<Element>(fields);
  const found = new Map<string, { other: boolean; after: boolean }>();
  const add = (raw: string | null, other = false, after = false) => {
    const text = clean(raw);
    if (text.length < 3 || text.length > LENGTH || !/\p{L}/u.test(text)) return;
    const known = found.get(text);
    if (known) known.other &&= other;
    else if (found.size < 80) found.set(text, { other, after });
  };
  for (const field of fields) {
    for (const label of field.labels ?? []) add(label.textContent);
    for (const { name, value } of field.attributes) {
      if (/^(placeholder|title|aria-label|data-)/.test(name) && /\s/.test(clean(value)) && !/[{}<>]/.test(value)) add(value);
    }
    const tree = field.getRootNode() as Document | ShadowRoot;
    for (const name of ['aria-describedby', 'aria-errormessage', 'aria-labelledby']) {
      for (const id of (field.getAttribute(name) ?? '').split(/\s+/).filter(Boolean)) {
        const node = tree.getElementById(id);
        if (node) add(node.innerText || node.textContent);
      }
    }
    const blocks = new Map<Element, string>();
    const walker = document.createTreeWalker(areaOf(field), NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(), seen = 0; node && seen < 4000; node = walker.nextNode(), seen++) {
      const parent = node.parentElement;
      if (!parent || !clean(node.nodeValue) || parent.closest(SKIP)) continue;
      const block = parent.closest(BLOCK) ?? parent;
      blocks.set(block, `${blocks.get(block) ?? ''} ${node.nodeValue}`);
    }
    for (const [block, text] of blocks) {
      add(text, ofAnother(block, own), Boolean(field.compareDocumentPosition(block) & Node.DOCUMENT_POSITION_FOLLOWING));
    }
  }
  // If they do not all fit, those closest to the field: rules are usually below.
  const all = [...found].map(([text, { other, after }]) => ({ text, other, after }));
  const first = all.findIndex(({ after }) => after);
  const start = Math.max(0, Math.min((first < 0 ? all.length : first) - limits.around / 3, all.length - limits.around));
  const declared = (name: 'minLength' | 'maxLength') => {
    const values = fields.map((field) => field[name]).filter((value) => value > 0);
    return values.length ? (name === 'minLength' ? Math.max : Math.min)(...values) : null;
  };
  return {
    title: clean(document.title).slice(0, limits.title),
    texts: all.slice(start, start + limits.around).map(({ text, other }) => ({ text, other })),
    minLength: declared('minLength'), maxLength: declared('maxLength'),
    passwordRules: fields.map((field) => field.getAttribute('passwordrules')?.trim() ?? '')
      .find((rules) => rules && rules.length <= limits.passwordRules) ?? '',
    // The confirmation may still be compared with an earlier value.
    invalid: fields[0]!.value !== '' ? fields[0]!.getAttribute('aria-invalid') === 'true' || !fields[0]!.validity.valid
      : fields[0]!.getAttribute('aria-invalid') === 'true',
  };
}
