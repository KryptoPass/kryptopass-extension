import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Opinion, Purpose } from '@kryptopass/form-model';
import type { Field, Group } from '@kryptopass/page-messages';
import { judge } from '../src/index.ts';

const field = (ref: number, type: Field['type'], label: string, autocomplete: string[] = []): Field => ({
  ref, type, label, autocomplete, name: '', id: '', placeholder: '', maxLength: null, inputMode: '',
  visible: true, editable: true, empty: true, focused: false, written: false,
});

/** A user and a password under a button. */
const form = (submit: string, declared: string[] = []): Group => ({
  id: 1, source: 'form', heading: '', containerId: '', submit, actions: [submit], truncated: false,
  fields: [field(1, 'email', 'E-mail'), field(2, 'password', '', declared)],
});

const says = (is: Purpose, confidence: number): Opinion => ({ purposes: [{ is, confidence }], fields: [] });

async function decide(group: Group, opinion: Opinion | null, manual = true) {
  const { decision: { action, why }, asks, verdict } =
    await judge({ groups: [group], incomplete: false }, manual, async () => opinion);
  return { action, why, asks, kind: verdict.kind };
}

test('a form that says it is a sign-in is filled, with or without the model', async () => {
  for (const opinion of [says('login', 0.96), says('login', 0.4), null]) {
    assert.equal((await decide(form('Iniciar sesión'), opinion)).action, 'fill');
  }
});

test('a declared current password is a cue too', async () => {
  assert.equal((await decide(form('Zaloguj się', ['current-password']), null)).action, 'fill');
});

test('in an unknown language it is filled if the model is sure of a sign-in', async () => {
  assert.deepEqual(await decide(form('Zaloguj się'), says('login', 0.96)),
    { action: 'fill', why: 'agreed', asks: false, kind: 'match' });
});

test('in an unknown language it asks if the model doubts, sees something else or is missing', async () => {
  for (const opinion of [says('login', 0.89), says('signup', 0.6), says('oneTimeCode', 0.95), null]) {
    assert.deepEqual(await decide(form('Załóż konto'), opinion),
      { action: 'ask', why: 'noCue', asks: true, kind: 'match' });
  }
});

test('the model still stops a form that says it is a sign-in', async () => {
  assert.equal((await decide(form('Iniciar sesión'), says('payment', 0.95))).why, 'modelDisagrees');
});

test('the steps that follow by themselves never ask', async () => {
  const step = await decide(form('Załóż konto'), null, false);
  assert.deepEqual([step.asks, step.kind], [false, 'match']);
});
