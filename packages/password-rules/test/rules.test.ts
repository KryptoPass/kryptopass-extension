import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rulesOf, type Declared, type Kind, type Mark } from '../src/index.ts';

const nothing: Declared = { minLength: null, maxLength: null, passwordRules: '' };
/** Each list is a text. */
const marks = (...texts: [Kind, string, number?][][]): Mark[] => texts.flatMap((list, text) =>
  list.map(([kind, quote, confidence = 0.99]) => ({ text, kind, quote, confidence })));
const text = (...texts: [Kind, string, number?][][]) => rulesOf(marks(...texts), nothing).text;

test('says nothing if nothing was read', () => {
  assert.deepEqual(rulesOf([], nothing), { text: '', excluded: '', accents: 'unknown', confidence: 1 });
});

test('a length alone leaves every letter in', () => {
  assert.equal(text([['min', '8'], ['max', '16']]), 'minlength: 8; maxlength: 16; allowed: unicode;');
  assert.equal(rulesOf([], { ...nothing, minLength: 6 }).text, 'minlength: 6; allowed: unicode;');
});

test('counts what "more than" and "less than" leave out, and reads words', () => {
  assert.equal(text([['above', '7'], ['below', '21']]), 'minlength: 8; maxlength: 20; allowed: unicode;');
  assert.equal(text([['min', 'Eight']]), 'minlength: 8; allowed: unicode;');
  assert.equal(text([['min', 'characters']]), '');
});

test('"no more than" is a maximum, though it says "more than"', () => {
  assert.equal(text([['above', '16', 0.98], ['max', '16', 0.6]]), 'maxlength: 16; allowed: unicode;');
  assert.equal(text([['below', '8', 0.98], ['min', '8', 0.6]]), 'minlength: 8; allowed: unicode;');
  // "Between 10 and 20", when the model doubts.
  assert.equal(text([['min', '10'], ['max', '20', 0.67], ['below', '20', 0.74]]), 'minlength: 10; maxlength: 20; allowed: unicode;');
  // In two texts, each one means what it says.
  assert.equal(text([['above', '7']], [['max', '16']]), 'minlength: 8; maxlength: 16; allowed: unicode;');
});

test('the strictest length wins, and a small number counts something else', () => {
  const read = marks([['min', '8']], [['min', '2'], ['digit', 'digits']]);
  assert.equal(rulesOf(read, { ...nothing, minLength: 10, maxLength: 64 }).text,
    'minlength: 10; maxlength: 64; required: digit; allowed: unicode;');
});

test('of two lengths that cannot be, the surest one stays', () => {
  assert.equal(text([['min', '20', 0.6], ['max', '16', 0.95]]), 'maxlength: 16; allowed: unicode;');
});

test('asks for each kind', () => {
  assert.equal(text([['min', '8']], [['upper', 'uppercase']], [['lower', 'lowercase']], [['digit', 'number']], [['symbol', 'symbol']]),
    'minlength: 8; required: upper; required: lower; required: digit; required: special; allowed: unicode;');
  assert.equal(text([['letter', 'letters'], ['digit', 'numbers']]), 'required: digit; required: lower, upper; allowed: unicode;');
});

test('"only" and "Latin" close the list', () => {
  const only = marks([['only', 'only'], ['letter', 'letters'], ['digit', 'numbers']]);
  assert.equal(rulesOf(only, nothing).text, 'required: digit; required: lower, upper; allowed: lower, upper;');
  assert.equal(rulesOf(only, nothing).accents, 'no');
  assert.equal(text([['only', 'only'], ['digit', 'digits']]), 'required: digit;');
  assert.equal(text([['latin', 'Latin characters']]), 'allowed: ascii-printable;');
});

test('a list of symbols is the only one that goes in', () => {
  assert.equal(text([['symbol', 'symbol'], ['allowed', '! @ - ] _']]), 'required: [-!@_]]; allowed: unicode;');
  assert.equal(text([['allowed', '!@#']]), 'required: [!#@]; allowed: unicode;');
  assert.equal(text([['allowed', 'underscores'], ['digit', 'numbers']]), 'required: digit; allowed: unicode;');
  assert.equal(text([['allowed', '!, @, # or $']]), 'required: [!#$@]; allowed: unicode;');
  const { excluded, accents } = rulesOf(marks([['allowed', '!@#']]), nothing);
  assert.equal(accents, 'unknown');
  assert.ok([...'$<_¿《'].every((symbol) => excluded.includes(symbol)) && ![...'!@#'].some((symbol) => excluded.includes(symbol)));
});

test('of a page that wants no accents, only the list goes in', () => {
  const read = rulesOf(marks([['allowed', '!@#']], [['forbidden', 'accents']]), nothing);
  assert.deepEqual([read.text, read.accents, read.excluded], ['required: [!#@]; allowed: lower, upper, digit;', 'no', ' ']);
});

test('leaves out what is forbidden', () => {
  assert.equal(rulesOf(marks([['forbidden', 'asterisks(*)']]), nothing).excluded, ' *');
  assert.equal(rulesOf(marks([['forbidden', '< >']]), nothing).excluded, ' <>');
  assert.equal(rulesOf(marks([['forbidden', 'your e-mail']]), nothing).excluded, ' ');
  assert.equal(text([['forbidden', 'special characters']]), 'allowed: unicode;');
  assert.ok([...'!$~¿'].every((symbol) => rulesOf(marks([['forbidden', 'special characters']]), nothing).excluded.includes(symbol)));
  assert.equal(rulesOf(marks([['forbidden', 'accents']]), nothing).accents, 'no');
});

test('what the site declares for generators beats its texts', () => {
  const declared = { minLength: null, maxLength: 20, passwordRules: 'required: upper;\n required: digit; allowed: [-_];' };
  assert.equal(rulesOf(marks([['symbol', 'symbol']]), declared).text, 'required: upper; required: digit; allowed: [-_]; maxlength: 20;');
});

test('does not count what is not sure, and says how sure it is', () => {
  assert.equal(text([['digit', 'number', 0.4]]), '');
  assert.equal(rulesOf(marks([['min', '8', 0.9], ['digit', 'number', 0.7]]), nothing).confidence, 0.7);
});
