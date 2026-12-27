import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { Group } from '@kryptopass/page-messages';
import { windows } from '../src/format.ts';
import { Zap } from '../src/index.ts';
import { page } from '../src/rules.ts';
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

type Page = { title: string; texts: string[]; ids: number[]; marks: [number, string, string, number][] };
const networks = '../../../public/zap/';
const file = (name: string) => readFileSync(new URL(networks + name, import.meta.url));
const bytes = (name: string) => new Uint8Array(file(name)).buffer;

test('reads the rules of a password like when it was trained', { skip }, async () => {
  const zap = await Zap.load({
    tokenizer: read(vocabulary), wasm: `data:application/wasm;base64,${file('ort.wasm').toString('base64')}`,
    trunk: bytes('trunk.onnx'), forms: bytes('forms.onnx'), rules: async () => bytes('rules.onnx'),
  });
  // Another file, to compare with many real pages: those are not kept in Git.
  const pages: Page[] = process.env.RULES_REFERENCE
    ? JSON.parse(readFileSync(process.env.RULES_REFERENCE, 'utf8')) : read('./rules-reference.json');
  for (const { title, texts, ids, marks } of pages) {
    assert.deepEqual(page(open(), title, texts).ids, ids, title);
    const numeric = ['min', 'above', 'max', 'below', 'some'];
    const said = new Map<string, number>();
    for (const { text, kind, quote, confidence } of await zap.marks(title, texts)) {
      const key = [text, kind, numeric.includes(kind) ? quote : ''].join(' ');
      said.set(key, Math.max(said.get(key) ?? 0, confidence));
    }
    const expected = new Map(marks.map(([text, kind, value, confidence]) => [[text, kind, value].join(' '), confidence]));
    // Two processors may round a doubt to each side.
    const wrong = [...new Set([...said.keys(), ...expected.keys()])]
      .filter((key) => Math.abs((said.get(key) ?? 0.5) - (expected.get(key) ?? 0.5)) > 0.05);
    assert.deepEqual(wrong, [], texts.join(' | '));
  }
});
