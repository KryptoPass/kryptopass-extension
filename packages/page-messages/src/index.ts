export const limits = {
  groups: 32, fields: 128, actions: 16, tokens: 8, text: 96, bytes: 64 * 1024,
  codeCells: 8, around: 24, aroundText: 300, title: 80, passwordRules: 512,
} as const;

const types = ['text', 'email', 'password', 'tel', 'number', 'search'] as const;
const sources = ['form', 'role-form', 'dialog', 'container', 'single'] as const;

export type Field = Readonly<{
  ref: number;
  type: typeof types[number];
  autocomplete: readonly string[];
  name: string;
  id: string;
  label: string;
  placeholder: string;
  maxLength: number | null;
  inputMode: string;
  visible: boolean;
  editable: boolean;
  empty: boolean;
  written: boolean;
  focused: boolean;
}>;

export type Group = Readonly<{
  id: number;
  source: typeof sources[number];
  containerId: string;
  heading: string;
  submit: string;
  actions: readonly string[];
  fields: readonly Field[];
  truncated: boolean;
}>;

export type HeuristicsInput = Readonly<{ groups: readonly Group[]; incomplete: boolean }>;
export type Snapshot = Readonly<{
  v: 1;
  type: 'snapshot';
  capture: number;
  step: number;
  input: HeuristicsInput;
}>;
export type PageMessage = Snapshot | Readonly<{ v: 1; type: 'changed'; step: number }>
  /** It says something else about a new password. Not `ours`: the user typed another. */
  | Readonly<{ v: 1; type: 'spoke'; ours: boolean }>;
/** Box around the fields, in CSS pixels of the viewport: left, top, width,
 * height. Only a hint of where to show the choice. */
export type Area = readonly [number, number, number, number];
/** Whom to read: the user typed in a field, the one the page shows, or none. */
export type Who = number | 'page' | null;
/** null: nobody shown; false: conflicting identities, never use a default. */
export type Shown = string | null | false;
/** What a page says about a new password: the texts around it, and what its
 * field declares. `other`: the text belongs to another field. */
export type Around = Readonly<{
  title: string;
  texts: readonly Readonly<{ text: string; other: boolean }>[];
  minLength: number | null;
  maxLength: number | null;
  passwordRules: string;
  /** The page or the browser marks the password as wrong. */
  invalid: boolean;
}>;
export type Write = Readonly<{ ref: number; value: string }>;
export type PageReply =
  | Readonly<{ v: 1; type: 'prepared'; capture: number; ready: boolean; area: Area | null; shown: Shown }>
  | Readonly<{ v: 1; type: 'around'; capture: number; around: Around | null }>
  | Readonly<{ v: 1; type: 'filled'; capture: number; refs: readonly number[] }>;
export type Command =
  | Readonly<{ v: 1; type: 'scan'; manual: boolean }>
  | Readonly<{ v: 1; type: 'watch'; until: number }>
  | Readonly<{ v: 1; type: 'prepare'; capture: number; refs: readonly number[]; who: Who }>
  | Readonly<{ v: 1; type: 'around'; capture: number; refs: readonly number[] }>
  /** Say when what is around these fields changes. */
  | Readonly<{ v: 1; type: 'observe'; capture: number; refs: readonly number[]; until: number }>
  /** `fresh`: those of a new password, which is for saving. */
  | Readonly<{ v: 1; type: 'fill'; capture: number; until: number; writes: readonly Write[]; fresh: readonly number[] }>;

type Size = (json: string) => number;
type Result<T> = { ok: true; message: T } | { ok: false; error: 'invalid' | 'tooLarge' };
const invalid = { ok: false, error: 'invalid' } as const;

function sized<T extends PageMessage | Command>(message: T, size: Size): Result<T> {
  return size(JSON.stringify(message)) <= limits.bytes
    ? { ok: true, message }
    : { ok: false, error: 'tooLarge' };
}

type ObjectData = Record<string, unknown>;
const record = (x: unknown): x is ObjectData =>
  typeof x === 'object' && x !== null && !Array.isArray(x);
const keys = (x: ObjectData, names: string[]) =>
  Object.keys(x).length === names.length && names.every((name) => Object.hasOwn(x, name));
const integer = (x: unknown): x is number =>
  typeof x === 'number' && Number.isSafeInteger(x) && x > 0;
const text = (x: unknown): x is string => typeof x === 'string' && x.length <= limits.text;
const strings = (x: unknown, max: number) => Array.isArray(x) && x.length <= max && x.every(text);
export const isFieldType = (x: string): x is Field['type'] => types.some((type) => type === x);

function field(x: unknown): x is Field {
  return record(x) && keys(x, [
    'ref', 'type', 'autocomplete', 'name', 'id', 'label', 'placeholder', 'maxLength',
    'inputMode', 'visible', 'editable', 'empty', 'written', 'focused',
  ]) && integer(x.ref) && text(x.type) && isFieldType(x.type)
    && strings(x.autocomplete, limits.tokens)
    && text(x.name) && text(x.id) && text(x.label) && text(x.placeholder) && text(x.inputMode)
    && (x.maxLength === null || x.maxLength === 0 || integer(x.maxLength))
    && typeof x.visible === 'boolean' && typeof x.editable === 'boolean'
    && typeof x.empty === 'boolean' && typeof x.focused === 'boolean'
    && typeof x.written === 'boolean' && !(x.empty && x.written);
}

function validInput(x: unknown): x is HeuristicsInput {
  if (!record(x) || !keys(x, ['groups', 'incomplete']) || typeof x.incomplete !== 'boolean'
    || !Array.isArray(x.groups) || x.groups.length > limits.groups) return false;
  const ids = new Set<number>();
  const refs = new Set<number>();
  let focused = false;
  for (const group of x.groups) {
    if (!record(group) || !keys(group, ['id', 'source', 'containerId', 'heading', 'submit', 'actions', 'fields', 'truncated'])
      || !integer(group.id) || ids.has(group.id) || !sources.some((s) => s === group.source)
      || !text(group.containerId) || !text(group.heading) || !text(group.submit) || !strings(group.actions, limits.actions)
      || typeof group.truncated !== 'boolean' || !Array.isArray(group.fields)
      || !group.fields.length || group.fields.length + refs.size > limits.fields
      || (group.source === 'single' && group.fields.length !== 1)) return false;
    ids.add(group.id);
    for (const item of group.fields) {
      if (!field(item) || refs.has(item.ref) || (focused && item.focused)) return false;
      refs.add(item.ref);
      focused ||= item.focused;
    }
  }
  return true;
}

export function readPageMessage(x: unknown, size: Size): Result<PageMessage> {
  if (!record(x) || x.v !== 1) return invalid;
  if (x.type === 'spoke' && keys(x, ['v', 'type', 'ours']) && typeof x.ours === 'boolean') {
    return { ok: true, message: { v: 1, type: 'spoke', ours: x.ours } };
  }
  if (!integer(x.step)) return invalid;
  if (x.type === 'changed' && keys(x, ['v', 'type', 'step'])) {
    return { ok: true, message: { v: 1, type: 'changed', step: x.step } };
  }
  if (x.type !== 'snapshot' || !keys(x, ['v', 'type', 'step', 'capture', 'input'])
    || !integer(x.capture) || !validInput(x.input)) return invalid;
  return sized({ v: 1, type: 'snapshot', capture: x.capture, step: x.step, input: x.input }, size);
}

function validRefs(x: unknown, min = 1): x is number[] {
  return Array.isArray(x) && x.length >= min && x.length <= limits.codeCells
    && x.every(integer) && new Set(x).size === x.length;
}

function isArea(x: unknown): x is Area {
  return Array.isArray(x) && x.length === 4
    && x.every((n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) < 1e6);
}

function isUser(x: unknown): x is string {
  return typeof x === 'string' && x.length > 0 && x.length <= 254 && !/\p{Cc}/u.test(x);
}

export type Submission = Readonly<{ username: string; password: string }>;
/** `named`: a step that only asks for the user. In `submitted`, `sure` tells a
 * user from a field from an address that is just a text of the page. */
export type SaveMessage =
  | { v: 1; type: 'named'; username: string }
  /** `fresh`: the password is a new one that KryptoPass gave. */
  | { v: 1; type: 'submitted'; attempt: string; username: string | null; sure: boolean; password: string; fresh: boolean }
  | { v: 1; type: 'arrived' | 'gone' | 'returned'; attempt: string };

export function readSaveMessage(x: unknown): SaveMessage | undefined {
  if (!record(x) || x.v !== 1) return;
  if (x.type === 'named') {
    return keys(x, ['v', 'type', 'username']) && isUser(x.username) && x.username.trim()
      ? { v: 1, type: 'named', username: x.username } : undefined;
  }
  if (typeof x.attempt !== 'string' || !/^[a-f0-9-]{36}$/.test(x.attempt)) return;
  const { attempt } = x;
  if (x.type === 'submitted' && keys(x, ['v', 'type', 'attempt', 'username', 'sure', 'password', 'fresh'])
    && typeof x.fresh === 'boolean'
    && typeof x.sure === 'boolean' && ((x.username === null && !x.sure) || (isUser(x.username) && x.username.trim()))
    && typeof x.password === 'string'
    && x.password.length > 0 && x.password.length <= 4096) {
    return { v: 1, type: 'submitted', attempt, username: x.username, sure: x.sure, password: x.password, fresh: x.fresh };
  }
  if ((x.type === 'arrived' || x.type === 'gone' || x.type === 'returned')
    && keys(x, ['v', 'type', 'attempt'])) return { v: 1, type: x.type, attempt };
}

const short = (x: unknown, max: number): x is string => typeof x === 'string' && x.length <= max;
const length = (x: unknown) => x === null || integer(x);

export function isAround(x: unknown): x is Around {
  return record(x) && keys(x, ['title', 'texts', 'minLength', 'maxLength', 'passwordRules', 'invalid'])
    && typeof x.invalid === 'boolean'
    && short(x.title, limits.title) && short(x.passwordRules, limits.passwordRules)
    && length(x.minLength) && length(x.maxLength)
    && Array.isArray(x.texts) && x.texts.length <= limits.around
    && x.texts.every((one) => record(one) && keys(one, ['text', 'other'])
      && short(one.text, limits.aroundText) && typeof one.other === 'boolean');
}

export function readPageReply(x: unknown): Result<PageReply> {
  if (!record(x) || x.v !== 1 || !integer(x.capture)) return invalid;
  if (x.type === 'prepared' && keys(x, ['v', 'type', 'capture', 'ready', 'area', 'shown'])
    && typeof x.ready === 'boolean' && (x.area === null || isArea(x.area))
    && (x.shown === null || x.shown === false || isUser(x.shown))) {
    const { capture, ready, area, shown } = x;
    return { ok: true, message: { v: 1, type: 'prepared', capture, ready, area, shown } };
  }
  if (x.type === 'around' && keys(x, ['v', 'type', 'capture', 'around']) && (x.around === null || isAround(x.around))) {
    return { ok: true, message: { v: 1, type: 'around', capture: x.capture, around: x.around } };
  }
  if (x.type === 'filled' && keys(x, ['v', 'type', 'capture', 'refs']) && validRefs(x.refs, 0)) {
    return { ok: true, message: { v: 1, type: 'filled', capture: x.capture, refs: x.refs } };
  }
  return invalid;
}

function validWrites(x: unknown): x is Write[] {
  return Array.isArray(x) && x.length > 0 && x.length <= limits.codeCells
    && x.every((w) => record(w) && keys(w, ['ref', 'value']) && integer(w.ref)
      && typeof w.value === 'string' && w.value.length > 0 && w.value.length <= limits.bytes
      && (x.length <= 3 || /^[0-9]$/.test(w.value)))
    && validRefs(x.map((w) => w.ref));
}

export function readCommand(x: unknown, size: Size): Result<Command> {
  if (!record(x) || x.v !== 1) return invalid;
  switch (x.type) {
    case 'scan':
      if (keys(x, ['v', 'type', 'manual']) && typeof x.manual === 'boolean') {
        return { ok: true, message: { v: 1, type: 'scan', manual: x.manual } };
      }
      break;
    case 'watch':
      if (keys(x, ['v', 'type', 'until']) && integer(x.until)) {
        return { ok: true, message: { v: 1, type: 'watch', until: x.until } };
      }
      break;
    case 'prepare':
      if (keys(x, ['v', 'type', 'capture', 'refs', 'who']) && integer(x.capture) && validRefs(x.refs)
        && (x.who === null || x.who === 'page' || integer(x.who))) {
        return { ok: true, message: { v: 1, type: 'prepare', capture: x.capture, refs: x.refs, who: x.who } };
      }
      break;
    case 'around':
      if (keys(x, ['v', 'type', 'capture', 'refs']) && integer(x.capture) && validRefs(x.refs)) {
        return { ok: true, message: { v: 1, type: 'around', capture: x.capture, refs: x.refs } };
      }
      break;
    case 'observe':
      if (keys(x, ['v', 'type', 'capture', 'refs', 'until']) && integer(x.capture) && validRefs(x.refs) && integer(x.until)) {
        return { ok: true, message: { v: 1, type: 'observe', capture: x.capture, refs: x.refs, until: x.until } };
      }
      break;
    case 'fill':
      if (keys(x, ['v', 'type', 'capture', 'until', 'writes', 'fresh']) && integer(x.capture)
        && integer(x.until) && validWrites(x.writes) && validRefs(x.fresh, 0)) {
        return sized({ v: 1, type: 'fill', capture: x.capture, until: x.until, writes: x.writes, fresh: x.fresh }, size);
      }
  }
  return invalid;
}
