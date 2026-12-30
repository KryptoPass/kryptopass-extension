import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Reply, Request } from '@kryptopass/connection';
import type { Field } from '@kryptopass/page-messages';
import type { Session } from '@kryptopass/session';
import { FillFlows, type Page, type Ports } from '../src/index.ts';

const origin = 'https://example.org';
const settle = () => new Promise((resolve) => setImmediate(resolve));
const user: Partial<Field> = { label: 'Usuario' };
const password: Partial<Field> = { type: 'password', label: 'Contraseña' };
const values = (own: Record<string, string>): Reply => ({ type: 'values', ticket: 'vale', values: own });
const both = values({ username: 'ana', password: 'secret' });

/** A tab that shows a form, and a KryptoPass that answers when told to. */
function scene(overrides: Partial<Ports> = {}) {
  const log: string[] = [];
  const gestures: string[] = [];
  const sessions = new Map<number, Session>();
  const page = { documentId: 'first', step: 1, group: 1, gone: 0, waits: 0, taken: '', submit: 'Entrar', fields: [user, password] };
  const clock = { now: 1_000 };
  const answers = new Set<string>();
  /** The page keeps what is written in it. */
  const hold = (writes: readonly { ref: number }[]) => {
    page.fields = page.fields.map((field, index) =>
      writes.some(({ ref }) => ref === index + 1) ? { ...field, empty: false, written: true } : field);
  };
  let answer: ((reply: Reply | undefined) => void) | undefined;
  const ports = {
    inject: async (tabId) => ({ tabId, documentId: page.documentId }),
    currentDocument: async () => page.documentId,
    pause: async () => { page.waits++; page.gone--; },
    scan: async ({ tabId, documentId }) => ({
      tabId, documentId, origin, path: '/',
      snapshot: { v: 1, type: 'snapshot', capture: 'c', step: page.step, input: { incomplete: false, groups: page.gone > 0 ? [] : [{
        id: page.group, source: 'form', heading: '', containerId: '', submit: page.submit, actions: [page.submit], truncated: false,
        fields: page.fields.map((own, index) => ({
          ref: index + 1, type: 'text', autocomplete: [], name: '', id: '', label: '', placeholder: '', maxLength: null,
          inputMode: '', visible: true, editable: true, empty: true, written: false, focused: false, ...own,
        })),
      }] } },
    }) as unknown as Page,
    prepare: async (_page, _refs, who) => ({ area: null, shown: typeof who === 'number' ? page.taken : null }),
    placeOf: async () => null,
    write: async ({ tabId }, writes) => {
      log.push(`write ${tabId} ${writes.map(({ value }) => value)}`);
      hold(writes);
      return 'all';
    },
    watch: async ({ documentId }, until) => { log.push(until === 1 ? `release ${documentId}` : `watch ${documentId}`); },
    consult: async () => null,
    ask: (request: Request, signal) => {
      const { type } = request;
      log.push(type === 'notice' ? `notice ${request.reason}` : type);
      if (type === 'start') gestures.push(request.gesture);
      if (type !== 'start' && type !== 'continue') return Promise.resolve({ type: 'done' });
      return new Promise((resolve) => {
        answer = resolve;
        signal.addEventListener('abort', () => resolve(undefined));
      });
    },
    find: async (tabId) => sessions.get(tabId),
    save: async (tabId, session) => { log.push('save'); sessions.set(tabId, session); },
    close: async (tabId) => { sessions.delete(tabId); },
    answered: async (site, form) => answers.has(site + form),
    remember: async (site, form) => { answers.add(site + form); },
    typed: () => {},
    now: () => clock.now,
    isNew: () => false,
    tell: () => {},
    ...overrides,
  } as { -readonly [K in keyof Ports]: Ports[K] };
  const flows = new FillFlows(ports);
  return {
    flows, ports, log, gestures, page, sessions, clock, hold,
    reply: async (reply: Reply | undefined) => { await settle(); answer!(reply); },
  };
}

test('fills a sign-in, remembers it before writing and keeps watching', async () => {
  const { flows, log, reply, sessions } = scene();
  const end = flows.begin(1);
  await reply(both);
  await end;
  assert.deepEqual(log, ['start', 'save', 'write 1 ana,secret', 'watch first']);
  assert.deepEqual(sessions.get(1)?.given, ['username', 'password']);
  assert.doesNotMatch(JSON.stringify(sessions.get(1)), /ana|secret/);
});

test('goes on in the next page with what is missing', async () => {
  const { flows, log, page, reply, sessions } = scene();
  page.fields = [user];
  let end: Promise<unknown> = flows.begin(1);
  await reply(values({ username: 'ana' }));
  await end;
  Object.assign(page, { documentId: 'second', fields: [password] });
  end = flows.resume(1);
  await settle();
  assert.equal(sessions.size, 0, 'forgotten while it asks');
  await reply(values({ password: 'secret' }));
  await end;
  assert.deepEqual(log, ['start', 'save', 'write 1 ana', 'watch first', 'continue', 'save', 'write 1 secret', 'watch second']);
});

test('keeps the login if the page leaves as soon as it is filled', async () => {
  let gone = false;
  const made = scene({ watch: async () => { if (gone) throw new Error('gone'); } });
  const scan = made.ports.scan;
  made.ports.scan = async (...all) => { if (gone) throw new Error('gone'); return scan(...all); };
  const write = made.ports.write;
  made.ports.write = async (...all) => { const done = await write(...all); gone = true; return done; };
  made.page.fields = [user];
  const end = made.flows.begin(1);
  await made.reply(values({ username: 'ana' }));
  await end;
  assert.deepEqual(made.sessions.get(1)?.given, ['username']);
});

test('does nothing in a tab without a login, nor in a step already seen', async () => {
  const { flows, log, reply } = scene();
  await flows.resume(1);
  assert.deepEqual(log, []);
  const end = flows.begin(1);
  await reply(both);
  await end;
  log.length = 0;
  await flows.resume(1);
  await flows.resume(1, { tabId: 1, documentId: 'first', origin, step: 1 });
  assert.deepEqual(log, []);
});

test('writes nothing if the user cancels', async () => {
  const { flows, log, reply, sessions } = scene();
  const end = flows.begin(1);
  await reply(undefined);
  await end;
  assert.deepEqual(log, ['start', 'release first']);
  assert.equal(sessions.size, 0);
});

test('writes nothing if the form changed during the question', async () => {
  const { flows, log, page, reply } = scene();
  const end = flows.begin(1);
  await settle();
  page.submit = 'Crear cuenta';
  await reply(both);
  await assert.rejects(end, { reason: 'decisionChanged' });
  assert.deepEqual(log, ['start', 'release first']);
  assert.equal(page.waits, 3);
});

test('fills the form that was drawn again, also if it takes a moment', async () => {
  for (const gone of [0, 2]) {
    const { flows, log, page, reply } = scene();
    const end = flows.begin(1);
    await settle();
    Object.assign(page, { group: 2, step: 2, gone, fields: [{ ...user, placeholder: 'Correo' }, password] });
    await reply(both);
    await end;
    assert.deepEqual(log, ['start', 'save', 'write 1 ana,secret', 'watch first']);
  }
});

test('respects what was typed during the question', async () => {
  const { flows, log, page, reply } = scene();
  const end = flows.begin(1);
  await settle();
  Object.assign(page, { group: 2, fields: [{ ...user, empty: false }, password] });
  await reply(both);
  await assert.rejects(end, { reason: 'fieldsChanged' });
  assert.deepEqual(log, ['start', 'release first']);
});

test('does not follow the page to other fields', async () => {
  const { flows, log, page, reply } = scene();
  const end = flows.begin(1);
  await settle();
  Object.assign(page, { group: 2, fields: [password] });
  await reply(both);
  await assert.rejects(end, { reason: 'decisionChanged' });
  assert.ok(!log.some((line) => line.startsWith('write')));
});

test('writes once more only if nothing went in', async () => {
  let count = 0;
  const made = scene({ write: async (_page, writes) => {
    if (!count++) return 'none';
    made.hold(writes);
    return 'all';
  } });
  const end = made.flows.begin(1);
  await made.reply(both);
  await end;
  assert.equal(count, 2);
});

/** What the page keeps of each write, and how the fill ends. */
async function written(keeps: readonly (readonly number[])[], fields = [user, password], reply = both) {
  const all: string[] = [];
  const made = scene({ write: async (_page, writes) => {
    const kept = keeps[all.length] ?? [];
    all.push(writes.map(({ value }) => value).join());
    made.hold(writes.filter(({ ref }) => kept.includes(ref)));
    return kept.length === writes.length ? 'all' : 'some';
  } });
  made.page.fields = fields;
  const end = made.flows.begin(1);
  await made.reply(reply);
  return { all, error: await end.then(() => undefined, ({ reason }) => reason) };
}

test('gives once more what the page empties, and no more than once', async () => {
  assert.deepEqual(await written([[1, 2]]), { all: ['ana,secret'], error: undefined });
  assert.deepEqual(await written([[], [1, 2]]), { all: ['ana,secret', 'ana,secret'], error: undefined });
  assert.deepEqual(await written([[1], [2]]), { all: ['ana,secret', 'secret'], error: undefined });
  assert.deepEqual(await written([[], []]), { all: ['ana,secret', 'ana,secret'], error: 'erased' });
});

test('never gives a code twice', async () => {
  const code = [{ label: 'Código', autocomplete: ['one-time-code'] }];
  assert.deepEqual((await written([[]], code, values({ oneTimeCode: '123456' }))).all, ['123456']);
});

test('does not put the password beside the username of another person', async () => {
  for (const [taken, writes] of [['Ana ', 2], ['otra', 1]] as const) {
    let count = 0;
    const made = scene({ write: async (_page, writes) => {
      if (count++) made.hold(writes);
      else made.page.fields = [{ ...user, empty: false }, password];
      return 'all';
    } });
    made.page.taken = taken;
    const end = made.flows.begin(1);
    await made.reply(both);
    await end;
    assert.equal(count, writes);
  }
});

test('goes on if the page moves to the next step right away', async () => {
  const made = scene({ write: async (_page, writes) => {
    made.log.push(`write ${writes.map(({ value }) => value)}`);
    if (made.page.step === 1) Object.assign(made.page, { step: 2, fields: [password] });
    else made.hold(writes);
    return 'all';
  } });
  made.page.fields = [user];
  const end = made.flows.begin(1);
  await made.reply(values({ username: 'ana' }));
  while (!made.log.includes('continue')) await settle();
  await made.reply(values({ password: 'secret' }));
  await end;
  assert.deepEqual(made.log.filter((line) => /^(start|continue|write)/.test(line)), ['start', 'write ana', 'continue', 'write secret']);
});

test('another gesture withdraws the question, also from another tab', async () => {
  for (const tab of [1, 2]) {
    const { flows, log, reply } = scene();
    const first = flows.begin(1);
    await settle();
    const second = flows.begin(tab);
    await first;
    await reply(both);
    await second;
    assert.deepEqual(log.filter((line) => /^(start|cancel|write)/.test(line)), ['start', 'cancel', 'start', `write ${tab} ana,secret`]);
  }
});

test('three gestures in a row leave a single question', async () => {
  const { flows, log, reply } = scene();
  const all = [flows.begin(1), flows.begin(1), flows.begin(1)];
  await settle();
  await reply(both);
  await Promise.all(all);
  assert.equal(log.filter((line) => line === 'start').length, 1);
  assert.equal(log.filter((line) => line.startsWith('write')).length, 1);
});

test('withdraws the question if the tab moves on or closes, not if it stays', async () => {
  const { flows, log, page } = scene();
  let end = flows.begin(1);
  await settle();
  await flows.navigating(1);
  assert.deepEqual(log, ['start']);
  page.documentId = 'second';
  await flows.navigating(1);
  await end;
  assert.deepEqual(log, ['start', 'cancel', 'release first']);
  end = flows.begin(1);
  await settle();
  await flows.forget(1);
  await end;
  assert.deepEqual(log.slice(3), ['start', 'cancel', 'release second']);
});

test('a value that arrives late is not written', async () => {
  let interrupt = () => {};
  const made = scene({ save: async () => interrupt() });
  interrupt = () => void made.flows.forget(1);
  const end = made.flows.begin(1);
  await made.reply(both);
  await end;
  assert.deepEqual(made.log, ['start', 'release first']);
});

test('a login that expired asks for nothing', async () => {
  const { flows, log, page, clock, reply } = scene();
  page.fields = [user];
  const end = flows.begin(1);
  await reply(values({ username: 'ana' }));
  await end;
  log.length = 0;
  Object.assign(page, { documentId: 'second', fields: [password] });
  clock.now += 120_000;
  await flows.resume(1);
  assert.deepEqual(log, ['release second']);
});

test('says why it cannot fill', async () => {
  const blocked = scene({ inject: async () => { throw new Error('no'); } });
  await blocked.flows.begin(1);
  assert.deepEqual(blocked.log, ['notice blockedPage']);
  const none = scene();
  none.page.submit = 'Crear cuenta';
  await none.flows.begin(1);
  assert.deepEqual(none.log, ['release first', 'notice noFields']);
});

test('a failed fill does not block the tab', async () => {
  let fails = true;
  const { flows, reply, log, hold } = scene({ write: async (_page, writes) => { log.push('write'); hold(writes); return fails ? 'some' : 'all'; } });
  const first = flows.begin(1);
  await reply(both);
  await assert.rejects(first, { reason: 'writeFailed' });
  fails = false;
  const second = flows.begin(1);
  await reply(both);
  await second;
  assert.equal(log.filter((line) => line === 'write').length, 2);
});

test('asks once about a doubtful form, until the site changes it', async () => {
  const { flows, page, gestures, reply } = scene();
  const fill = async (answer: Reply | undefined) => {
    page.fields = page.fields.map((field) => ({ ...field, empty: true, written: false }));
    const end = flows.begin(1);
    await reply(answer);
    await end;
  };
  page.submit = 'Zaloguj się';
  await fill(undefined);
  await fill(both);
  await fill(both);
  page.fields = [user, { ...password, name: 'other' }];
  await fill(both);
  assert.deepEqual(gestures, ['change', 'change', 'login', 'change']);
});

test('an answer never opens a form that is ruled out', async () => {
  const { flows, page, log } = scene({ answered: async () => true });
  page.submit = 'Crear cuenta';
  await flows.begin(1);
  assert.deepEqual(log, ['release first', 'notice noFields']);
});
