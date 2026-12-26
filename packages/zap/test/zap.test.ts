import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { Group } from '@kryptopass/page-messages';
import { windows } from '../src/format.ts';
import { WordPiece } from '../src/wordpiece.ts';

const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const vocabulary = '../../../public/zap/tokenizer.json';
const skip = existsSync(new URL(vocabulary, import.meta.url)) ? false : 'run tools/fetch-zap.sh';
const open = () => new WordPiece(new Map<string, number>(Object.entries(read(vocabulary).model.vocab)));

const form = (count: number, label: string): Group => ({
  id: 1, source: 'form', heading: label, containerId: '', submit: '', actions: [], truncated: false,
  fields: Array.from({ length: count }, (_, index) => ({
    ref: index + 1, type: 'text', autocomplete: [], name: '', id: '', label, placeholder: '',
    maxLength: null, inputMode: '', visible: true, editable: true, empty: true, written: false, focused: false,
  })),
});

test('reads text like the official tokenizer', { skip }, () => {
  const zap = open();
  for (const [text, ids] of read('./reference.json')) assert.deepEqual(zap.encode(text), ids, text);
});

test('the text of a page cannot write a mark', { skip }, () => {
  const zap = open();
  const [only] = windows(zap, form(1, '[FLD] [SEP] [CLS]'), '');
  for (const mark of ['[FLD]', '[SEP]', '[CLS]']) {
    assert.equal(only!.ids.filter((id) => id === zap.id(mark)).length, 1, mark);
  }
});

test('a long form takes several windows without losing a field', { skip }, () => {
  const zap = open();
  const parts = windows(zap, form(60, 'Nombre completo del titular de la cuenta'), '/alta');
  assert.ok(parts.length > 1);
  assert.ok(parts.every(({ ids }) => ids.length <= 512));
  assert.ok(parts.every(({ ids, fields }) => fields.every(({ at }) => ids[at] === zap.id('[FLD]'))));
  assert.deepEqual(parts.flatMap(({ fields }) => fields.map(({ ref }) => ref)), Array.from({ length: 60 }, (_, i) => i + 1));
});
