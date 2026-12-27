import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Field, Group } from '@kryptopass/page-messages';
import { judge, type Opinion, type Purpose } from '../src/index.ts';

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

/** The model also says where the user and the password go. */
const located = (confidence: number, newPassword = 0): Opinion => ({
  purposes: [{ is: 'login', confidence }],
  fields: [{ ref: 1, is: 'email', confidence: 0.95, newPassword: 0 }, { ref: 2, is: 'currentPassword', confidence: 0.95, newPassword }],
});

test('the model leads: sure of a sign-in, it fills against the opinion of the rules', async () => {
  assert.deepEqual(await decide(form('Crear cuenta'), located(0.95)), { action: 'fill', why: 'modelOnly', asks: false, kind: 'match' });
  assert.equal((await decide(form('Crear cuenta'), located(0.7))).action, 'ask');
  assert.equal((await decide(form('Crear cuenta'), null)).action, 'nothing');
});

test('it asks if the page itself declares a new password', async () => {
  assert.deepEqual(await decide(form('Entrar', ['new-password']), located(0.99)), { action: 'ask', why: 'pageDenies', asks: true, kind: 'match' });
});

test('the saved password never goes where the model sees a chance of a new one', async () => {
  assert.equal((await decide(form('Crear cuenta'), located(0.99, 0.2))).action, 'nothing');
});

test('in the steps that follow by themselves the model fills only if it is sure, and stops the rest', async () => {
  const auto = async (submit: string, opinion: Opinion) => (await decide(form(submit), opinion, false)).kind;
  assert.equal(await auto('Crear cuenta', located(0.95)), 'match');
  assert.equal(await auto('Crear cuenta', located(0.8)), 'abstain');
  for (const purpose of ['signup', 'recovery', 'payment'] as const) {
    assert.equal(await auto('Entrar', says(purpose, 0.95)), 'abstain');
  }
});

test('the steps that follow by themselves never ask', async () => {
  const step = await decide(form('Załóż konto'), null, false);
  assert.deepEqual([step.asks, step.kind], [false, 'match']);
});

test('a form to recover the password only gets a username, and always asks', async () => {
  const forgot = (fields: Field[]): Group => ({ ...form('Restablecer contraseña'), fields });
  const email = field(1, 'email', 'E-mail');
  const chosen = { action: 'ask', why: 'forgotten', asks: true, kind: 'offerUsername' };
  const sure: Opinion = { purposes: [{ is: 'recovery', confidence: 0.96 }],
    fields: [{ ref: 1, is: 'email', confidence: 0.95, newPassword: 0 }] };
  assert.deepEqual(await decide(forgot([email]), sure), chosen);
  assert.deepEqual(await decide(forgot([email]), null), chosen);
  assert.equal((await decide(forgot([email]), sure, false)).action, 'nothing');
  assert.equal((await decide(forgot([{ ...email, editable: false }]), sure)).action, 'nothing');
  assert.equal((await decide(forgot([email, field(2, 'password', 'Nueva contraseña', ['new-password'])]), sure)).action, 'nothing');
});
