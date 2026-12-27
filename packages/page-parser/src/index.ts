import { asksPassword } from '@kryptopass/heuristics';
import { limits, type Around, type Area, type Field, type Group, type Shown, type Snapshot } from '@kryptopass/page-messages';
import { around } from './around';
import { acrossHosts, blocks, buttonOwner, openRoots, visible, type Block } from './groups';
import { shownUser } from './shown';
export { around as aroundOf } from './around';
export { visible } from './groups';

type Binding = { node: HTMLInputElement; root: Element; field: Field; group: Group };
type Reading = { input: Snapshot['input']; bindings: Map<number, Binding> };

function describe(block: Block, id: number, count: number, first: number): Group {
  let truncated = count < block.inputs.length || block.actions.length > limits.actions;
  function text(raw: string, critical = true): string {
    const clean = raw.replace(/\s+/g, ' ').trim();
    if (critical && clean.length > limits.text) truncated = true;
    return clean.slice(0, limits.text);
  }
  function caption(node: Element): string {
    if (node.getAttribute('aria-label')) return text(node.getAttribute('aria-label')!);
    if (node instanceof HTMLInputElement && (node.type === 'submit' || node.type === 'button')) {
      return text(node.getAttribute('value') ?? '');
    }
    const excluded = 'input,textarea,select,script,style,[contenteditable]';
    if (node.closest(excluded)) return '';
    const walker = node.ownerDocument.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    let raw = '';
    let seen = 0;
    for (let child = walker.nextNode(); child; child = walker.nextNode()) {
      if (++seen > 64) {
        truncated = true;
        break;
      }
      if (child.parentElement?.closest(excluded)) continue;
      raw = (raw + (child.nodeValue ?? '')).replace(/\s+/g, ' ');
      if (raw.trim().length > limits.text) break;
    }
    // The text of <my-button>Sign up</my-button> stays outside of its button.
    const tree = Node.prototype.getRootNode.call(node);
    if (!raw.trim() && tree instanceof ShadowRoot && node.querySelector('slot')) return caption(tree.host);
    return text(raw);
  }
  function label(node: HTMLInputElement): string {
    const ids = text(node.getAttribute('aria-labelledby') ?? '');
    const tree = node.getRootNode() as Document | ShadowRoot;
    const names = ids ? ids.split(/\s+/).map((id) => tree.getElementById(id)) : [];
    const named = names.flatMap((item) => item ? [caption(item)] : []).join(' ');
    if (named) return text(named);
    if (node.ariaLabel) return text(node.ariaLabel);
    return text(Array.from(node.labels ?? [], caption).join(' '));
  }
  const fields = block.inputs.slice(0, count).map(({ node, type }, i): Field => {
    const tokens = (node.getAttribute('autocomplete') ?? '').trim().toLowerCase()
      .split(/\s+/, limits.tokens + 1).filter(Boolean);
    if (tokens.length > limits.tokens) truncated = true;
    const field: Field = {
      ref: first + i, type, autocomplete: tokens.slice(0, limits.tokens).map((token) => text(token)),
      name: text(node.name, false), id: text(node.id, false), label: label(node),
      placeholder: text(node.placeholder, false),
      maxLength: node.maxLength < 0 ? null : node.maxLength, inputMode: text(node.inputMode),
      visible: visible(node), editable: !node.matches(':disabled') && !node.readOnly && !acrossHosts(node, '[inert]'),
      empty: node.value === '', focused: node === (node.getRootNode() as Document | ShadowRoot).activeElement,
      written: false,
    };
    // Whoever reads it needs what it asks for, not how it is drawn now.
    return asksPassword(field) ? { ...field, type: 'password' } : field;
  });
  const submit = block.actions.find((el) =>
    (el instanceof HTMLButtonElement || el instanceof HTMLInputElement)
    && el.type === 'submit');
  return {
    id, source: block.source, heading: block.heading ? caption(block.heading) : '',
    containerId: block.source === 'single' ? text(block.root.parentElement?.id ?? '') : '',
    submit: submit ? caption(submit) : '',
    actions: block.actions.slice(0, limits.actions).map(caption), fields, truncated,
  };
}

/** Without a form, the button may be anywhere after the fields, like Google's.
 * Only if a single group without a form has something to send. */
function looseGroup(list: readonly Block[], button: Element): Block | undefined {
  if (buttonOwner(button) || !visible(button) || acrossHosts(button, 'header, nav, aside, footer')) return;
  const [only, ...others] = list.filter(({ source, inputs }) => (source === 'single' || source === 'container')
    && inputs.some(({ node }) => node.value && visible(node)));
  if (only && !others.length
    && only.root.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING) return only;
}

/** Describe just the activated group, synchronously, before the site can
 * replace the form. Keep its nodes local to this event. */
export function submittedGroup(target: Element, button: Element | null) {
  const tree = target.getRootNode();
  const list = blocks(document, tree instanceof ShadowRoot ? [tree] : [], true);
  const own = list?.find((item) => item.root === target
    || item.inputs.some(({ node }) => node === target) || item.actions.includes(target));
  const block = own ?? (list && button ? looseGroup(list, button) : undefined);
  if (!block || block.inputs.length > limits.fields || (own && button && !own.actions.includes(button))) return;
  const group = describe(block, 1, block.inputs.length, 1);
  const pressed = button ? describe({ ...block, inputs: [], actions: [button] }, 1, 0, 1).actions[0]! : group.submit;
  return {
    group,
    /** What the user pressed, or what Enter presses. Empty if unknown. */
    pressed,
    /** Never unknown if there is any button: for Enter, a guess. */
    action: pressed || (button ? '' : group.actions[0] ?? ''),
    node: (ref: number) => block.inputs[ref - 1]!.node,
    shown: (except: readonly Element[]) => shownUser(block.root, new Set(except)),
  };
}

function read(doc: Document, roots: readonly ShadowRoot[] | null, groupId: (node: Element) => number,
  written: (node: HTMLInputElement, group: number) => boolean): Reading {
  const list = roots && blocks(doc, roots);
  const bindings = new Map<number, Binding>();
  const groups: Group[] = [];
  if (!list) return { input: { groups, incomplete: true }, bindings };
  for (const [i, block] of list.entries()) {
    // Keep at least one field per remaining group, even on a very large form.
    const budget = limits.fields - bindings.size - (list.length - i - 1);
    const id = groupId(block.root);
    const description = describe(block, id, Math.min(block.inputs.length, budget), bindings.size + 1);
    const fields = description.fields.map((field, i) =>
      !field.empty && written(block.inputs[i]!.node, id) ? { ...field, written: true } : field);
    const group = { ...description, fields };
    groups.push(group);
    group.fields.forEach((field, index) => {
      bindings.set(field.ref, { node: block.inputs[index]!.node, root: block.root, group, field });
    });
  }
  return { input: { groups, incomplete: false }, bindings };
}

function available({ field, group }: Binding, manual: boolean): boolean {
  return !group.truncated && field.visible && field.editable && (field.empty || manual);
}

/** Ignore numbering and focus changes while a notification is open. */
function description(group: Group): string {
  return JSON.stringify({ ...group, id: 0 }, (key, value) =>
    key === 'focused' || key === 'ref' ? undefined : value);
}

export class PageParser {
  private capture = 0;
  private step = 1;
  private bindings = new Map<number, Binding>();
  private readonly roots = new WeakMap<Element, { tree: Node; id: number }>();
  private shadows: readonly ShadowRoot[] = [];
  private lastRoot = 0;
  private manual = false;

  constructor(private readonly doc: Document,
    private readonly isWritten: (node: HTMLInputElement, group: number) => boolean) {}

  get shadowRoots(): readonly ShadowRoot[] {
    return this.shadows;
  }

  // attachShadow on an existing host produces no light DOM mutation.
  rootsChanged(): boolean {
    const roots = openRoots(this.doc);
    return roots !== null && (roots.length !== this.shadows.length
      || roots.some((root, i) => root !== this.shadows[i]));
  }

  // Re-rendered fields can be rebound within the same form after a long wait.
  // An identically shaped replacement form still gets a different id.
  private read(): Reading {
    const roots = openRoots(this.doc);
    this.shadows = roots ?? [];
    return read(this.doc, roots, (node) => {
      const tree = Node.prototype.getRootNode.call(node);
      const known = this.roots.get(node);
      if (known?.tree === tree) return known.id;
      const id = ++this.lastRoot;
      this.roots.set(node, { tree, id });
      return id;
    }, (node, group) => this.manual && this.isWritten(node, group));
  }

  private hasNewFields(next: Reading): boolean {
    const old = new Map([...this.bindings.values()].map((b) => [b.node, b]));
    for (const binding of next.bindings.values()) {
      if (!available(binding, false) || !binding.field.empty) continue;
      const prev = old.get(binding.node);
      if (!prev || !available(prev, false) || binding.root !== prev.root || binding.group.id !== prev.group.id
        || binding.field.type !== prev.field.type
        || binding.field.autocomplete.join(' ') !== prev.field.autocomplete.join(' ')) return true;
    }
    return false;
  }

  changed(): number | null {
    return this.hasNewFields(this.read()) ? this.step + 1 : null;
  }

  scan(manual: boolean): Snapshot {
    this.manual = manual;
    const next = this.read();
    if (this.hasNewFields(next)) this.step++;
    this.bindings = next.bindings;
    const snapshot: Snapshot = {
      v: 1, type: 'snapshot', capture: ++this.capture, step: this.step, input: next.input,
    };
    if (new TextEncoder().encode(JSON.stringify(snapshot)).length <= limits.bytes) return snapshot;
    this.release();
    return { ...snapshot, input: { groups: [], incomplete: true } };
  }

  // All refs are checked synchronously. Only the writes between resolutions
  // can run page code and require a new traversal for each one.
  prepare(capture: number, refs: readonly number[]): boolean {
    if (capture !== this.capture) return false;
    const { bindings } = this.read();
    return refs.every((ref) => this.resolveIn(bindings, ref, false) !== null);
  }

  resolve(capture: number, ref: number, afterWrite = false): HTMLInputElement | null {
    if (capture !== this.capture) return null;
    return this.resolveIn(this.read().bindings, ref, afterWrite);
  }

  private resolveIn(bindings: Map<number, Binding>, ref: number, afterWrite: boolean): HTMLInputElement | null {
    const before = this.bindings.get(ref);
    if (!before || !available(before, this.manual)) return null;
    const now = [...bindings.values()].find((b) => b.node === before.node);
    if (!now || !available(now, this.manual) || now.root !== before.root || now.group.id !== before.group.id
      || now.field.written !== before.field.written
      || now.group.fields.length !== before.group.fields.length) return null;
    for (const [i, field] of now.group.fields.entries()) {
      const prev = before.group.fields[i]!;
      if (bindings.get(field.ref)?.node !== this.bindings.get(prev.ref)?.node
        || field.maxLength !== prev.maxLength || field.name !== prev.name
        || field.type !== prev.type || field.autocomplete.join(' ') !== prev.autocomplete.join(' ')) return null;
    }
    if (afterWrite && before.field.maxLength === 1) {
      // Only the earlier cells may have changed content since preparation.
      const fields = before.group.fields.map((field) => ({ ...field, empty: field.ref >= ref }));
      if (description(now.group) !== description({ ...before.group, fields })) return null;
    } else if (!afterWrite && description(now.group) !== description(before.group)) return null;
    return now.node;
  }

  /** Box around the visible part of some fields. */
  area(refs: readonly number[]): Area | null {
    const boxes = refs.flatMap((ref) => {
      const box = this.bindings.get(ref)?.node.getBoundingClientRect();
      return box ? [box] : [];
    });
    const left = Math.max(0, Math.min(...boxes.map((box) => box.left)));
    const top = Math.max(0, Math.min(...boxes.map((box) => box.top)));
    const right = Math.min(window.innerWidth, Math.max(...boxes.map((box) => box.right)));
    const bottom = Math.min(window.innerHeight, Math.max(...boxes.map((box) => box.bottom)));
    return right > left && bottom > top ? [left, top, right - left, bottom - top] : null;
  }

  /** What the user already typed in a field, as one name. */
  typed(ref: number): string | null {
    const text = this.bindings.get(ref)?.node.value.trim() ?? '';
    return text && text.length <= 254 && !/\p{Cc}/u.test(text) ? text : null;
  }

  /** The user the page shows around some fields, if it shows exactly one. */
  shown(refs: readonly number[]): Shown {
    const targets = refs.flatMap((ref) => this.bindings.get(ref) ?? []);
    const root = targets[0]?.root;
    const user = root && shownUser(root, new Set(targets.map(({ node }) => node)));
    return user ? user.name : user === false ? false : null;
  }

  /** What the page says around new passwords. Nothing if any of them is gone. */
  around(capture: number, refs: readonly number[]): Around | null {
    const nodes = this.nodes(capture, refs);
    return nodes.length ? around(nodes) : null;
  }

  /** Those fields for a password. None if any of them is gone. */
  nodes(capture: number, refs: readonly number[]): readonly HTMLInputElement[] {
    if (capture !== this.capture) return [];
    const found = refs.flatMap((ref) => this.bindings.get(ref) ?? []);
    return found.length === refs.length && found.every(({ node, field }) => node.isConnected && field.type === 'password')
      ? found.map(({ node }) => node) : [];
  }

  /** The node of the last scan, to point at it. Use `resolve` to write. */
  node(ref: number): HTMLInputElement | null {
    return this.bindings.get(ref)?.node ?? null;
  }

  groupOf(ref: number): number {
    return this.bindings.get(ref)!.group.id;
  }

  release(): void {
    this.manual = false;
    this.shadows = [];
    this.bindings.clear();
  }
}
