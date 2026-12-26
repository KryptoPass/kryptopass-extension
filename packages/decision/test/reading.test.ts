import assert from 'node:assert/strict';
import { test } from 'node:test';
import { classify } from '@kryptopass/heuristics';
import type { Field, Group } from '@kryptopass/page-messages';
import { understand, type FieldRole, type Opinion, type Purpose } from '../src/index.ts';

type Own = [type: Field['type'], label: string, is: FieldRole, more?: Partial<Field>];
function read(submit: string, purpose: Purpose | null, fields: Own[], confidence = 0.96) {
  const group: Group = {
    id: 1, source: 'form', heading: '', containerId: '', submit, actions: [submit], truncated: false,
    fields: fields.map(([type, label, , more], index) => ({
      ref: index + 1, type, label, autocomplete: [], name: '', id: '', placeholder: '', maxLength: null, inputMode: '',
      visible: true, editable: true, empty: true, focused: false, written: false, ...more,
    })),
  };
  const opinion: Opinion | null = purpose && {
    purposes: [{ is: purpose, confidence }],
    fields: fields.map(([, , is], index) => ({ ref: index + 1, is, confidence: 0.95, newPassword: is === 'newPassword' ? 0.95 : 0 })),
  };
  const { operation, flow, sure, fields: held } =
    understand(group, classify({ groups: [group], incomplete: false }, true), opinion);
  return { operation, flow, sure, holds: held.map(({ holds }) => holds) };
}
const email: Own = ['email', 'Correo', 'email'];
const old: Own = ['password', 'Contraseña actual', 'currentPassword'];
const fresh: Own = ['password', 'Contraseña nueva', 'newPassword'];

test('each form has its flow', () => {
  assert.deepEqual(read('Entrar', 'login', [email, ['password', 'Contraseña', 'currentPassword']]),
    { operation: 'signIn', flow: 'signIn', sure: true, holds: ['identity', 'currentPassword'] });
  assert.deepEqual(read('Crear cuenta', 'signup', [['text', 'Nombre', 'givenName'], email, fresh, fresh]),
    { operation: 'create', flow: 'create', sure: true, holds: ['profile', 'identity', 'newPassword', 'newPassword'] });
  assert.deepEqual(read('Cambiar contraseña', 'passwordChange', [old, fresh, fresh]),
    { operation: 'update', flow: 'changePassword', sure: true, holds: ['currentPassword', 'newPassword', 'newPassword'] });
  assert.deepEqual(read('Restablecer', 'recovery', [email]),
    { operation: 'update', flow: 'recover', sure: true, holds: ['identity'] });
  assert.deepEqual(read('Enviar', 'oneTimeCode', [['text', 'Código', 'oneTimeCode']]),
    { operation: null, flow: 'code', sure: true, holds: ['code'] });
  assert.equal(read('Guardar', 'address', [['text', 'Calle', 'street']]).flow, 'profile');
});

test('the proof is optional in a change', () => {
  assert.equal(read('Cambiar contraseña', 'passwordChange', [fresh, fresh]).flow, 'setPassword');
  assert.equal(read('Restablecer', 'recovery', [fresh]).flow, 'setPassword');
});

test('a password is new if an account is being created, whatever the field says', () => {
  const wrong: Own = ['password', 'Contraseña', 'currentPassword', { autocomplete: ['current-password'] }];
  assert.deepEqual(read('Crear cuenta', 'signup', [email, wrong]).holds, ['identity', 'newPassword']);
});

test('it is not sure if the rules and the model see different operations', () => {
  assert.deepEqual([read('Crear cuenta', 'login', [email, old]).sure, read('Crear cuenta', 'signup', [email, old], 0.5).sure], [false, true]);
});

test('without the model the rules are never sure', () => {
  const { flow, sure } = read('Crear cuenta', null, [email, ['password', 'Contraseña', 'other']]);
  assert.deepEqual({ flow, sure }, { flow: 'create', sure: false });
});

test('a contact form, a search or a newsletter have no flow', () => {
  for (const purpose of ['contact', 'search', 'newsletter'] as const) {
    assert.equal(read('Enviar', purpose, [email]).flow, null);
  }
});
