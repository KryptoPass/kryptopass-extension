import type { Field, Group } from '@kryptopass/page-messages';
import type { Tokenizer } from './tokenizer';

const LENGTH = 512;
const FORM_LENGTH = 160;
const FIELD_LENGTH = 120;

type Part = readonly [mark: string, text: string, limit: number];

const clean = (text: string) => text.normalize('NFKC').replace(/\s+/gu, ' ').trim();

/** `loginForm_Email2` → `login form email 2`. */
function words(name: string): string {
  return clean(name.normalize('NFKC')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/([A-Za-z])([0-9])/g, '$1 $2')
    .replace(/([0-9])([A-Za-z])/g, '$1 $2')
    .replace(/[^\p{L}\p{N}\p{M}]/gu, ' ')).toLowerCase();
}

function shorten(parts: readonly Part[]): { mark: string; text: string }[] {
  return parts.map(([mark, text, limit]) => ({ mark, text: [...text].slice(0, limit).join('').trimEnd() }))
    .filter(({ text }) => text);
}

function write(tokenizer: Tokenizer, parts: readonly Part[]): number[] {
  return shorten(parts).flatMap(({ mark, text }) => [tokenizer.id(mark), ...tokenizer.encode(text)]);
}

const formParts = (group: Group, path: string): Part[] => [
  ['[URL]', words(path), 60],
  ['[FORM]', words(group.containerId), 60],
  ['[HEAD]', clean(group.heading), 60],
  ['[BTN]', [...new Set([group.submit, ...group.actions].map(clean).filter(Boolean))].join(' | '), 60],
];

const fieldParts = (field: Field): Part[] => [
  ['[TYPE]', `input ${field.type}`, 40],
  ['[NAME]', words(field.name), 40],
  ['[ID]', words(field.id), 40],
  ['[AC]', field.autocomplete.join(' '), 30],
  ['[PH]', clean(field.placeholder), 50],
  ['[LBL]', clean(field.label), 60],
  ['[MODE]', field.inputMode, 12],
  ['[MAX]', field.maxLength === null ? '' : String(field.maxLength), 6],
];

const seen = (group: Group) => group.fields.filter(({ visible }) => visible);

/** `fields` says at which position of `ids` each field starts. */
export type Window = { ids: number[]; fields: { ref: number; at: number }[] };

/** The visible part of a form as the model reads it. A long one takes several
 * windows and each repeats what is known about the form. */
export function windows(tokenizer: Tokenizer, group: Group, path: string): Window[] {
  const form = [tokenizer.id('[CLS]'), ...write(tokenizer, formParts(group, path)).slice(0, FORM_LENGTH)];
  const list: Window[] = [{ ids: [...form], fields: [] }];
  for (const field of seen(group)) {
    const ids = [tokenizer.id('[FLD]'), ...write(tokenizer, fieldParts(field))].slice(0, FIELD_LENGTH);
    let last = list.at(-1)!;
    if (last.fields.length && last.ids.length + ids.length > LENGTH - 1) {
      last = { ids: [...form], fields: [] };
      list.push(last);
    }
    last.fields.push({ ref: field.ref, at: last.ids.length });
    last.ids.push(...ids);
  }
  for (const { ids } of list) ids.push(tokenizer.id('[SEP]'));
  return list;
}

/** The same in words, to look at it: a line for the form and one per field. */
export function explain(group: Group, path: string): string[] {
  const line = (parts: readonly Part[]) => shorten(parts).map(({ mark, text }) => `${mark} ${text}`).join(' ');
  return [line(formParts(group, path)), ...seen(group).map((field) => `[FLD] ${line(fieldParts(field))}`)];
}
