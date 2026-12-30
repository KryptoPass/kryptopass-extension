import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Turns, type Page } from '@kryptopass/fill-flow';
import type { Field } from '@kryptopass/page-messages';
import { PasswordFlows, type Answer, type Ports, type Session } from '../src/index.ts';

const settle = () => new Promise((resolve) => setImmediate(resolve));
const fresh: Partial<Field> = { type: 'password', autocomplete: ['new-password'], label: 'Contraseña nueva' };
const current: Partial<Field> = { type: 'password', autocomplete: ['current-password'], label: 'Contraseña actual' };
const email: Partial<Field> = { type: 'email', label: 'Correo', empty: false };
const forms = {
  create: { heading: 'Crear cuenta', submit: 'Crear cuenta', fields: [email, fresh, fresh] },
  change: { heading: 'Cambiar la contraseña', submit: 'Guardar', fields: [current, fresh, fresh] },
  login: { heading: 'Iniciar sesión', submit: 'Entrar', fields: [{ label: 'Usuario' }, { ...current, label: 'Contraseña' }] },
};

/** A tab with a form, and a KryptoPass that gives what the test puts in line. */
function scene(kind: keyof typeof forms = 'create') {
  const log: string[] = [];
  const answers: Answer[] = [];
  const sessions = new Map<number, Session>();
  const page = {
    beside: undefined as string | undefined,
    documentId: 'first', ...forms[kind], fields: [...forms[kind].fields] as Partial<Field>[], rules: '', invalid: false,
    /** What the page does each time something is written. */
    react: () => {},
  };
  const clock = { now: 1_000 };
  let held = false;
  const ports: Ports = {
    inject: async (tabId) => ({ tabId, documentId: page.documentId }),
    currentDocument: async () => page.documentId,
    scan: async ({ tabId, documentId }) => ({
      tabId, documentId, origin: 'https://example.org', path: '/',
      snapshot: { v: 1, type: 'snapshot', capture: 1, step: 1, input: { incomplete: false, groups: [{
        id: 1, source: 'form', heading: page.heading, containerId: '', submit: page.submit, actions: [page.submit], truncated: false,
        fields: page.fields.map((own, index) => ({
          ref: index + 1, type: 'text', autocomplete: [], name: '', id: '', label: '', placeholder: '', maxLength: null,
          inputMode: '', visible: true, editable: true, empty: true, written: false, focused: false, ...own,
        })),
      }] } },
    }) as unknown as Page,
    prepare: async (_page, refs, who) => ({ area: [refs[0]!, refs.length, 1, 1], shown: who === null ? null : 'ana' }),
    userOf: async (_tab, _origin, seen) => seen ?? undefined,
    placeOf: async (_tab, area) => { page.beside = area?.slice(0, 2).join(); return null; },
    write: async (_page, writes) => {
      log.push(`write ${writes.map(({ value }) => value)}`);
      page.fields = page.fields.map((field, index) =>
        writes.some(({ ref }) => ref === index + 1) ? { ...field, empty: false, written: true } : field);
      page.react();
      return 'all';
    },
    listen: async () => ({ rules: { rules: page.rules, excluded: '' }, invalid: page.invalid }),
    observe: async () => { log.push('observe'); },
    consult: async () => null,
    ask: (request, signal) => {
      if (request.user) log.push(`wants ${request.user}`);
      log.push(request.type === 'propose' ? `propose ${request.operation} ${request.shown}` : `adjust ${request.reason} ${request.page.rules}`.trim());
      if (!held) return Promise.resolve(answers.shift() ?? { type: 'cancelled' });
      return new Promise((resolve) => signal.addEventListener('abort', () => resolve({ type: 'cancelled' })));
    },
    cancel: async () => { log.push('cancel'); },
    find: async (tabId) => sessions.get(tabId),
    save: async (tabId, session) => { sessions.set(tabId, session); },
    close: async (tabId) => { sessions.delete(tabId); },
    pause: async () => {},
    now: () => clock.now,
    tell: (_tab, told) => { if (told.what === 'stopped') log.push(`stopped ${told.why}`); },
  };
  return {
    flows: new PasswordFlows(ports, new Turns()), log, page, sessions,
    hold: () => { held = true; },
    give: (newPassword?: string, password?: string, username?: string) =>
      answers.push({ type: 'given', ticket: 'vale', values: { username, newPassword, password } }),
    answer: (type: 'expired' | 'cancelled') => answers.push({ type }),
  };
}

test('writes a new password in both fields, and keeps no copy of it', async () => {
  const { flows, log, give, sessions } = scene();
  give('uno');
  await flows.begin(1);
  assert.deepEqual(log, ['propose create ana', 'write uno,uno', 'observe', 'observe']);
  assert.equal(sessions.get(1)?.ticket, 'vale');
  assert.doesNotMatch(JSON.stringify(sessions.get(1)), /uno/);
});

test('an empty user is asked for too, beside it if the person is there', async () => {
  for (const [user, wants, beside] of [
    [{ ...email, empty: true }, 'wants email', '2,2'],
    [{ ...email, empty: true, focused: true }, 'wants email', '1,1'],
    [{ label: 'Usuario', autocomplete: ['username'], focused: true }, 'wants name', '1,1'],
  ] as const) {
    const { flows, log, page, give } = scene();
    page.fields = [user as Partial<Field>, fresh, fresh];
    give('uno', undefined, 'eva');
    await flows.begin(1);
    assert.deepEqual([log.slice(0, 3), page.beside], [[wants, 'propose create null', 'write eva,uno,uno'], beside]);
  }
});

test('the panel goes beside the field the person is in', async () => {
  for (const [focused, beside] of [[0, '1,1'], [1, '2,1'], [2, '3,1'], [undefined, '2,2']] as const) {
    const { flows, page, give } = scene();
    page.fields = page.fields.map((field, index) => ({ ...field, focused: index === focused }));
    give('uno');
    await flows.begin(1);
    assert.equal(page.beside, beside);
  }
});

test('the gesture in the user that was written changes it', async () => {
  const { flows, log, page, give } = scene();
  page.fields = [{ ...email, empty: true, focused: true }, fresh, fresh];
  give('uno', undefined, 'eva');
  await flows.begin(1);
  give('dos', undefined, 'ana');
  await flows.begin(1);
  assert.deepEqual([log.filter((line) => line !== 'observe').slice(3), page.beside],
    [['wants email', 'adjust gesture', 'write ana,dos,dos'], '1,1']);
  // In the password, it is about the password.
  page.fields = page.fields.map((field) => ({ ...field, focused: false }));
  give('tres');
  await flows.begin(1);
  assert.equal(log.filter((line) => line.startsWith('wants')).length, 2);
});

test('a user that the page already has is not asked for', async () => {
  const { flows, log, give } = scene();
  give('uno');
  await flows.begin(1);
  assert.equal(log.some((line) => line.startsWith('wants')), false);
});

test('changes a password with the current one', async () => {
  const { flows, log, give } = scene('change');
  give('nueva', 'vieja');
  await flows.begin(1);
  assert.deepEqual(log.slice(0, 2), ['propose change ana', 'write vieja,nueva,nueva']);
});

test('has nothing to do with a sign-in', async () => {
  const { flows, log } = scene('login');
  await flows.begin(1);
  assert.deepEqual(log, []);
});

test('writes nothing if the user dismisses it', async () => {
  const { flows, log, answer, sessions } = scene();
  answer('cancelled');
  await flows.begin(1);
  assert.deepEqual([log, sessions.size], [['propose create ana', 'stopped cancelled'], 0]);
});

test('a rule that appears on writing it asks for another at once', async () => {
  const { flows, log, page, give } = scene();
  page.react = () => { page.rules = 'maxlength: 16;'; };
  give('larga');
  give('corta');
  await flows.begin(1);
  assert.deepEqual(log.filter((line) => line !== 'observe'),
    ['propose create ana', 'write larga,larga', 'adjust rules maxlength: 16;', 'write corta,corta']);
});

test('nothing is written again if the last one follows the new rules', async () => {
  const { flows, log, page, give } = scene();
  give('uno');
  await flows.begin(1);
  page.rules = 'minlength: 3;';
  give();
  await flows.spoke(1);
  await flows.spoke(1);
  assert.equal(log.filter((line) => line.startsWith('adjust')).length, 1, 'and it is asked only once');
  assert.equal(log.filter((line) => line.startsWith('write')).length, 1);
});

test('a rule said only while it is broken is not forgotten', async () => {
  const { flows, log, page, give } = scene();
  page.react = () => { page.rules = log.at(-1)!.includes('larga') ? 'maxlength: 16;' : ''; };
  give('larga');
  give('corta');
  give('otra');
  await flows.begin(1);
  await flows.begin(1);
  assert.deepEqual(log.filter((line) => line.startsWith('adjust')), ['adjust rules maxlength: 16;', 'adjust gesture maxlength: 16;']);
});

test('a field marked as wrong is a refusal, unless it was before', async () => {
  for (const [before, expected] of [[false, 1], [true, 0]] as const) {
    const { flows, log, page, give } = scene();
    page.invalid = before;
    give('uno');
    await flows.begin(1);
    page.invalid = true;
    await flows.spoke(1);
    assert.equal(log.filter((line) => line.startsWith('adjust refused')).length, expected);
  }
});

test('the page that comes back empty gets the same one, but not after a change', async () => {
  for (const kind of ['create', 'change'] as const) {
    const { flows, log, page, give } = scene(kind);
    give('uno', kind === 'change' ? 'vieja' : undefined);
    await flows.begin(1);
    Object.assign(page, { documentId: 'second', fields: forms[kind].fields });
    give('uno');
    await flows.arrived(1);
    assert.equal(log.includes('adjust emptied'), kind === 'create', kind);
  }
});

test('a page that always empties it is left alone', async () => {
  const { flows, log, page, give } = scene();
  page.react = () => { page.fields = [...forms.create.fields]; };
  give('uno');
  give('uno');
  give('uno');
  await flows.begin(1);
  assert.deepEqual(log.filter((line) => /^(write|stopped)/.test(line)), ['write uno,uno', 'write uno,uno', 'stopped pageErases']);
});

test('the gesture again asks for another, or begins anew if it is too late', async () => {
  const { flows, log, give, answer } = scene();
  give('uno');
  await flows.begin(1);
  give('dos');
  await flows.begin(1);
  answer('expired');
  give('tres');
  await flows.begin(1);
  assert.deepEqual(log.filter((line) => line !== 'observe'), ['propose create ana', 'write uno,uno', 'adjust gesture', 'write dos,dos',
    'adjust gesture', 'propose create ana', 'write tres,tres']);
});

test('another gesture takes the question down', async () => {
  const { flows, log, hold } = scene();
  hold();
  const first = flows.begin(1);
  for (let left = 5; left; left--) await settle();
  flows.interrupt();
  await first;
  assert.deepEqual(log, ['propose create ana', 'cancel']);
});

test('without a password in play, the page can say what it likes', async () => {
  const { flows, log } = scene();
  await flows.spoke(1);
  await flows.arrived(1);
  assert.deepEqual(log, []);
});
