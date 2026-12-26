import { isFieldType, limits, type Field, type Group } from '@kryptopass/page-messages';

const boundary = 'form, [role="form"], dialog, [role="dialog"]';
const button = 'button, [role="button"], input[type="submit"], input[type="button"]';
const heading = 'h1,h2,h3,h4,h5,h6,[role="heading"]';
type Input = { node: HTMLInputElement; type: Field['type'] };
export type Block = {
  root: Element;
  source: Group['source'];
  inputs: Input[];
  heading?: Element;
  actions: Element[];
};

/** Tree-scoped selectors do not see hidden or inert hosts. */
export function acrossHosts(node: Element, selector: string): boolean {
  for (;;) {
    if (Element.prototype.closest.call(node, selector)) return true;
    const root = Node.prototype.getRootNode.call(node);
    if (!(root instanceof ShadowRoot)) return false;
    node = root.host;
  }
}

export function visible(node: Element): boolean {
  const box = node.getBoundingClientRect();
  return node.isConnected && !acrossHosts(node, '[aria-hidden="true" i]') && box.width > 1 && box.height > 1
    && box.right + window.scrollX > 0 && box.bottom + window.scrollY > 0
    && node.checkVisibility({ opacityProperty: true, visibilityProperty: true });
}

function owner(node: Element): Element | null {
  if (node instanceof HTMLInputElement || node instanceof HTMLButtonElement) {
    if (node.form) return node.form;
    return node.closest('[role="form"], dialog, [role="dialog"]');
  }
  return node.closest(boundary);
}

/** The component that draws a button is outside of the form for the browser,
 * even when the component itself is inside: <form><my-button>. */
export function buttonOwner(node: Element): Element | null {
  for (;;) {
    const root = owner(node);
    if (root) return root;
    const tree = Node.prototype.getRootNode.call(node);
    if (!(tree instanceof ShadowRoot)) return null;
    node = tree.host;
  }
}

function source(root: Element): Group['source'] {
  if (root instanceof HTMLFormElement) return 'form';
  if (root.matches('[role="form"]')) return 'role-form';
  if (root.matches('dialog,[role="dialog"]')) return 'dialog';
  return root instanceof HTMLInputElement ? 'single' : 'container';
}

// Some first steps put the title just outside the form, or have no form at
// all, like Google's. Don't extend that context to a password or a form with
// several visible fields.
function firstStep(block: Block): boolean {
  const fields = block.inputs.filter(({ node }) => visible(node));
  return fields.length === 1 && ['text', 'email', 'tel'].includes(fields[0]!.type);
}

function precedingHeading(block: Block, headings: Element[]): Element | undefined {
  const region = 'main, [role="main"], section, article, nav, aside, footer, body, ' + boundary;
  const titled = headings.filter(visible);
  const inside = (area: Element) => titled.filter((node) => node.closest(region) === area);
  let section = block.root.parentElement?.closest(region);
  // A section without a title of its own is under the one of its container.
  while (section?.matches('section, article') && !inside(section).length) {
    section = section.parentElement?.closest(region);
  }
  if (!section || section.matches(boundary)) return;
  const titles = inside(section);
  const title = titles[0];
  if (titles.length !== 1 || !title) return;
  if (title.compareDocumentPosition(block.root) & Node.DOCUMENT_POSITION_FOLLOWING) return title;
}

/** Only unowned fields can form an implicit group. Never span an existing group. */
function containers(free: Input[], buttons: Element[]): Map<Element, Element> | null {
  const candidates = new Map<Element, Input[]>();
  let visited = 0;
  for (const input of free) {
    let root = input.node.parentElement;
    while (root && !root.matches('body,html')) {
      if (++visited > 12000) return null;
      const members = candidates.get(root) ?? [];
      members.push(input);
      candidates.set(root, members);
      root = root.parentElement;
    }
  }
  const assigned = new Map<Element, Element>();
  const unowned = buttons.filter((node) => !owner(node) && visible(node));
  // A parent may have been seen first via a field in another branch.
  const ordered = [...candidates].filter(([, members]) => members.length >= 2);
  ordered.sort(([a], [b]) => {
    if (a.contains(b)) return 1;
    if (b.contains(a)) return -1;
    return a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
  });
  for (const [root, members] of ordered) {
    if (members.some(({ node }) => assigned.has(node)) || root.querySelector(boundary)
      || root.querySelector('input[form]') || !unowned.some((b) => root.contains(b))) continue;
    for (const { node } of members) assigned.set(node, root);
  }
  return assigned;
}

/** Sites made of web components have one for each icon: Battle.net, 142. */
const MAX_ROOTS = 2048;

// There is no selector for hosts with an open root. Bound discovery across
// the whole page and never return a partial set of candidate groups.
export function openRoots(doc: Document): ShadowRoot[] | null {
  const roots: ShadowRoot[] = [];
  let visited = 0;
  for (let i = 0; i <= roots.length; i++) {
    const walker = doc.createTreeWalker(i === 0 ? doc : roots[i - 1]!, NodeFilter.SHOW_ELEMENT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (++visited > 60000) return null;
      const root = (node as Element).shadowRoot;
      if (root instanceof ShadowRoot) {
        if (roots.length >= MAX_ROOTS) return null;
        roots.push(root);
      }
    }
  }
  return roots;
}

/** `submitted`: the user has just sent it, so its title counts whatever it has. */
export function blocks(doc: Document, roots: readonly ShadowRoot[], submitted = false): Block[] | null {
  const inputs: Input[] = [];
  const buttons: Element[] = [];
  const headings: Element[] = [];
  let total = 0;
  for (const tree of [doc, ...roots]) {
    const controls = tree.querySelectorAll(`input,${button},${heading}`);
    total += controls.length;
    if (total > 12000) return null;
    for (const node of controls) {
      // A reset button clears the form; its label can describe a different
      // action, such as creating an account instead of signing in.
      if ((node instanceof HTMLButtonElement || node instanceof HTMLInputElement) && node.type === 'reset') continue;
      if (node instanceof HTMLInputElement && isFieldType(node.type)) {
        inputs.push({ node, type: node.type });
      } else if (Element.prototype.matches.call(node, button)) buttons.push(node);
      else if (Element.prototype.matches.call(node, heading)) headings.push(node);
      if (inputs.length > 512 || buttons.length + headings.length > 512) return null;
    }
  }
  const free = inputs.filter(({ node }) => !owner(node));
  const implicit = containers(free, buttons);
  if (!implicit) return null;
  const byRoot = new Map<Element, Block>();
  for (const input of inputs) {
    const root = owner(input.node) ?? implicit.get(input.node) ?? input.node;
    let block = byRoot.get(root);
    if (!block) {
      block = { root, source: source(root), inputs: [], actions: [] };
      byRoot.set(root, block);
      if (byRoot.size > limits.groups) return null;
    }
    block.inputs.push(input);
  }
  function find(node: Element): Block | undefined {
    const root = owner(node);
    if (root) return byRoot.get(root);
    for (let parent = node.parentElement; parent; parent = parent.parentElement) {
      if (byRoot.has(parent)) return byRoot.get(parent);
    }
    return undefined;
  }
  for (const node of headings) {
    const block = find(node);
    if (block && !block.heading && visible(node)) block.heading = node;
  }
  for (const node of buttons) {
    const block = find(node) ?? byRoot.get(buttonOwner(node)!);
    if (block && visible(node)) block.actions.push(node);
  }
  const groups = [...byRoot.values()];
  // The next step may already be there, hidden.
  const shown = groups.filter((block) => block.inputs.some(({ node }) => visible(node)));
  const only = shown[0];
  if (shown.length === 1 && only && !only.heading && (submitted || firstStep(only))
    && ['form', 'role-form', 'container'].includes(only.source)) {
    const title = precedingHeading(only, headings);
    if (title) only.heading = title;
  }
  return groups;
}
