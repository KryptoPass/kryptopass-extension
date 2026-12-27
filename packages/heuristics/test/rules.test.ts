import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Field, Group } from '@kryptopass/page-messages';
import { accountFields, asksPassword, classify, usernameStep } from '../src/index.ts';

const field = (type: Field['type'], label: string, more: Partial<Field> = {}): Partial<Field> => ({ type, label, ...more });
const user = field('text', 'Usuario');
const password = field('password', 'Contraseña');

function form(submit: string, fields: Partial<Field>[], more: Partial<Group> = {}): Group {
  return {
    id: 1, source: 'form', heading: '', containerId: '', submit, actions: [submit], truncated: false, ...more,
    fields: fields.map((own, index) => ({
      ref: index + 1, type: 'text', autocomplete: [], name: '', id: '', label: '', placeholder: '', maxLength: null,
      inputMode: '', visible: true, editable: true, empty: true, written: false, focused: false, ...own,
    })),
  };
}

const says = (group: Group, manual = true) => {
  const { kind, intent, reasons: [reason] } = classify({ groups: [group], incomplete: false }, manual);
  return `${kind} ${intent} ${reason}`;
};

const cases: readonly (readonly [string, Group, string])[] = [
  ['a sign-in', form('Entrar', [user, password]), 'match login fieldLabel'],
  ['a form that did not fit', form('Entrar', [user, password], { truncated: true }), 'abstain uncertain truncatedGroup'],
  ['a payment', form('Pagar', [field('text', 'Tarjeta', { autocomplete: ['cc-number'] }), password]), 'abstain other conflictingSignals'],
  ['a newsletter', form('Suscribirse', [field('email', 'Correo')]), 'abstain other newsletter'],
  ['a recovery', form('Restablecer', [field('email', 'Correo')]), 'abstain recovery conflictingSignals'],
  ['a password change', form('Cambiar contraseña', [password]), 'abstain passwordChange newPassword'],
  ['a sign-up', form('Crear cuenta', [user, password]), 'abstain signup conflictingSignals'],
  ['a sign-up button beside a plain sign-in one', form('', [user, password], { actions: ['Entrar', 'Crear cuenta'] }), 'abstain signup secondaryAction'],
  ['personal data', form('Enviar', [field('text', 'Apellidos'), password]), 'abstain signup conflictingSignals'],
  ['a new password', form('Enviar', [user, field('password', 'Nueva contraseña')]), 'abstain signup newPassword'],
  ['a sign-in that declares a new password', form('Entrar', [user, field('password', 'Contraseña', { autocomplete: ['new-password'] })]), 'abstain signup doubtfulDeclaration'],
  ['two passwords', form('Entrar', [password, password]), 'abstain uncertain multiplePasswords'],
  ['a second password, hidden', form('Enviar', [user, password, { ...password, visible: false }]), 'abstain uncertain hiddenPassword'],
  ['a field that contradicts itself', form('Entrar', [user, field('password', 'Contraseña', { autocomplete: ['email'] })]), 'abstain uncertain conflictingSignals'],
  ['two users', form('Entrar', [user, user, password]), 'abstain uncertain ambiguousField'],
  ['a lone address with the focus', form('Enviar', [field('email', 'Correo', { focused: true })]), 'offerUsername uncertain emailOnly'],
  ['a code', form('Enviar', [field('text', 'Código de verificación')]), 'match verification fieldLabel'],
  ['a code with a field for each digit', form('Enviar', Array.from({ length: 6 }, () => field('tel', '', { maxLength: 1 })), { heading: 'Código de verificación' }), 'match verification fieldLayout'],
];
for (const [name, group, expected] of cases) test(name, () => assert.equal(says(group), expected));

test('only the gesture of the user replaces what the fields hold', () => {
  const full = form('Entrar', [{ ...user, empty: false }, { ...password, empty: false }]);
  assert.equal(says(full, false), 'abstain uncertain filledFields');
  assert.equal(says(full, true), 'match login fieldLabel');
});

test('only the gesture of the user replaces a code with a field for each digit', () => {
  const cells = form('Enviar', Array.from({ length: 6 }, () => field('tel', '', { maxLength: 1, empty: false })), { heading: 'Código de verificación' });
  assert.equal(says(cells, false), 'abstain uncertain filledFields');
  assert.equal(says(cells, true), 'match verification fieldLayout');
});

test('the cue tells a form that says it is a sign-in', () => {
  const cue = (submit: string) => {
    const verdict = classify({ groups: [form(submit, [user, password])], incomplete: false }, true);
    return verdict.kind === 'match' && verdict.intent === 'login' && verdict.cue;
  };
  assert.deepEqual([cue('Entrar'), cue('Zaloguj się')], [true, false]);
});

test('saves the pair of a sign-in or a sign-up, but not of a change', () => {
  const sent = [{ ...user, empty: false }, { ...password, empty: false }];
  assert.deepEqual(accountFields(form('Entrar', sent), 'Entrar'), { usernames: [1], passwords: [2] });
  assert.deepEqual(accountFields(form('Crear cuenta', sent), 'Crear cuenta'), { usernames: [1], passwords: [2] });
  assert.equal(accountFields(form('Cambiar contraseña', sent), 'Cambiar contraseña'), undefined);
});

test('a step that only asks for the user is not a newsletter', () => {
  const address = [field('email', 'Correo', { empty: false })];
  assert.equal(usernameStep(form('Siguiente', address, { heading: 'Iniciar sesión' }), 'Siguiente'), 1);
  assert.equal(usernameStep(form('Suscribirse', address), 'Suscribirse'), undefined);
});

const drawn: readonly (readonly [boolean, Partial<Field>])[] = [
  [true, { type: 'password' }],
  [true, { name: 'password', id: 'i6', label: 'Contraseña nueva' }],
  [true, { name: 'confirmation_password', label: 'Confirma la contraseña nueva' }],
  [true, { name: 'user[password]', label: 'Contraseña de tu cuenta' }],
  [true, { name: 'txtNewPassword1', label: 'Neues Passwort' }],
  [true, { name: 'f7', label: '新しいパスワード', autocomplete: ['new-password'] }],
  [true, { name: 'Passwd', label: '', autocomplete: ['current-password'] }],
  // Only said once: many sites declare new-password to turn the browser off.
  [false, { name: 'city', label: 'Ciudad', autocomplete: ['new-password'] }],
  [false, { name: 'q', label: 'Contraseña' }],
  [false, { name: 'password_hint', label: 'Pista de la contraseña' }],
  [false, { name: 'passwordUser', label: 'Usuario para recuperar la contraseña' }],
  [false, { name: 'password_login', label: 'Usuario o contraseña' }],
  [false, { name: 'reset_password_email', label: 'Correo para la contraseña' }],
  [false, { name: 'password', label: 'Código de verificación', autocomplete: ['one-time-code'] }],
  [false, { type: 'email', name: 'password', label: 'Contraseña' }],
];
for (const [expected, own] of drawn) {
  test(`${own.name || 'a hidden password'}: ${expected ? 'asks' : 'does not ask'} for a password`, () => {
    assert.equal(asksPassword(form('', [own]).fields[0]!), expected);
  });
}
