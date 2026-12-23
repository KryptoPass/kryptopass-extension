import { limits, type Field, type Group, type Snapshot } from '@kryptopass/page-messages';
import { blocks, visible, type Block } from './groups';

type Binding = { node: HTMLInputElement; root: Element; field: Field; group: Group };
type Reading = { input: Snapshot['input']; bindings: Map<number, Binding> };

function describe(block: Block, count: number, first: number): Group {
  let truncated = count < block.inputs.length || block.actions.length > limits.actions;
  function text(raw: string): string {
    if (raw.length > limits.text) truncated = true;
    return raw.slice(0, limits.text).trim();
  }
  function caption(node: Element): string {
    if (node.getAttribute('aria-label')) return text(node.getAttribute('aria-label')!);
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
      raw += child.nodeValue?.slice(0, limits.text + 1) ?? '';
      if (raw.length > limits.text) break;
    }
    return text(raw);
  }
  function label(node: HTMLInputElement): string {
    const ids = text(node.getAttribute('aria-labelledby') ?? '');
    const names = ids ? ids.split(/\s+/).map((id) => node.ownerDocument.getElementById(id)) : [];
    const named = names.flatMap((item) => item ? [caption(item)] : []).join(' ');
    if (named) return text(named);
    if (node.ariaLabel) return text(node.ariaLabel);
    return text(Array.from(node.labels ?? [], caption).join(' '));
  }
  const fields = block.inputs.slice(0, count).map(({ node, type }, i): Field => {
    const tokens = (node.getAttribute('autocomplete') ?? '').trim().toLowerCase()
      .split(/\s+/, limits.tokens + 1).filter(Boolean);
    if (tokens.length > limits.tokens) truncated = true;
    return {
      ref: first + i, type, autocomplete: tokens.slice(0, limits.tokens).map(text),
      name: text(node.name), id: text(node.id), label: label(node), placeholder: text(node.placeholder),
      maxLength: node.maxLength < 0 ? null : node.maxLength, inputMode: text(node.inputMode),
      visible: visible(node), editable: !node.matches(':disabled') && !node.readOnly && !node.closest('[inert]'),
      empty: node.value === '', focused: node === node.ownerDocument.activeElement,
    };
  });
  return {
    id: first, source: block.source, heading: block.heading ? caption(block.heading) : '',
    actions: block.actions.slice(0, limits.actions).map(caption), fields, truncated,
  };
}

function read(doc: Document): Reading {
  const list = blocks(doc);
  const bindings = new Map<number, Binding>();
  const groups: Group[] = [];
  if (!list) return { input: { groups, incomplete: true }, bindings };
  for (const [i, block] of list.entries()) {
    // Keep at least one field per remaining group, even on a very large form.
    const budget = limits.fields - bindings.size - (list.length - i - 1);
    const group = describe(block, Math.min(block.inputs.length, budget), bindings.size + 1);
    groups.push(group);
    group.fields.forEach((field, index) => {
      bindings.set(field.ref, { node: block.inputs[index]!.node, root: block.root, group, field });
    });
  }
  return { input: { groups, incomplete: false }, bindings };
}

function available({ field, group }: Binding): boolean {
  return !group.truncated && field.visible && field.editable && field.empty;
}

/** Focus and emptiness can change when an earlier field is filled. */
function description(group: Group): string {
  return JSON.stringify(group, (key, value) => key === 'focused' || key === 'empty' ? undefined : value);
}

export class PageParser {
  private capture = 0;
  private step = 1;
  private bindings = new Map<number, Binding>();

  constructor(private readonly doc: Document) {}

  private hasNewFields(next: Reading): boolean {
    const old = new Map([...this.bindings.values()].map((b) => [b.node, b]));
    for (const binding of next.bindings.values()) {
      if (!available(binding)) continue;
      const prev = old.get(binding.node);
      if (!prev || !available(prev) || binding.root !== prev.root
        || binding.field.type !== prev.field.type
        || binding.field.autocomplete.join(' ') !== prev.field.autocomplete.join(' ')) return true;
    }
    return false;
  }

  changed(): number | null {
    return this.hasNewFields(read(this.doc)) ? this.step + 1 : null;
  }

  scan(): Snapshot {
    const next = read(this.doc);
    if (this.hasNewFields(next)) this.step++;
    this.bindings = next.bindings;
    const snapshot: Snapshot = {
      v: 1, type: 'snapshot', capture: ++this.capture, step: this.step, input: next.input,
    };
    if (new TextEncoder().encode(JSON.stringify(snapshot)).length <= limits.bytes) return snapshot;
    this.release();
    return { ...snapshot, input: { groups: [], incomplete: true } };
  }

  resolve(capture: number, ref: number): HTMLInputElement | null {
    const before = this.bindings.get(ref);
    if (this.capture !== capture || !before || !available(before)) return null;
    const now = read(this.doc).bindings.get(ref);
    if (!now || !available(now) || now.node !== before.node || now.root !== before.root
      || description(now.group) !== description(before.group)) return null;
    return now.node;
  }

  release(): void {
    this.bindings.clear();
  }
}
