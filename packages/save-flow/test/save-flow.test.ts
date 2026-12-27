import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SimulatedClock } from 'xstate';
import { SaveFlows, Secret } from '../src/index.ts';

const site = 'https://example.org';
const here = { origin: site, documentId: 'first' };
const next = { origin: site, documentId: 'second' };

function scene() {
  const log: string[] = [];
  const clock = new SimulatedClock();
  const flows = new SaveFlows({
    probe: () => {},
    offer: ({ origin, username, password }) => log.push(`offer ${origin} ${username} ${password}`),
    withdraw: () => log.push('withdraw'),
    settled: (tabId, username) => log.push(`settled ${tabId} ${username}`),
  }, clock);
  return {
    log, flows,
    submit(tabId = 1, username: string | undefined = 'ana', name: Promise<string | undefined> = Promise.resolve(username)) {
      const password = new Secret('secret');
      flows.submit({ tabId, fresh: false, attempt: `of ${tabId}`, ...here, username: name, password });
      return password;
    },
    /** Also lets the name arrive, which is a promise. */
    async pass(ms: number) {
      clock.increment(ms);
      await new Promise((resolve) => setImmediate(resolve));
    },
  };
}
const offered = `offer ${site} ana secret`;

test('offers once the page moves on', async () => {
  const { flows, submit, pass, log } = scene();
  submit();
  assert.equal(flows.report(1, 'of 1', { type: 'gone', ...here }), true);
  await pass(399);
  assert.deepEqual(log, []);
  await pass(1);
  assert.deepEqual(log, [offered]);
  await pass(60_000);
  assert.deepEqual(log, [offered, 'settled 1 ana']);
});

test('a new password needs no user: KryptoPass knows whose it is', async () => {
  const { flows, pass, log } = scene();
  const submit = (fresh: boolean) => flows.submit({
    tabId: 1, fresh, attempt: 'of 1', ...here, username: Promise.resolve(undefined), password: new Secret('new'),
  });
  for (const [fresh, expected] of [[false, []], [true, [`offer ${site}  new`]]] as const) {
    submit(fresh);
    flows.report(1, 'of 1', { type: 'gone', ...here });
    await pass(400);
    assert.deepEqual(log, expected);
  }
});

test('a redirection does not start the wait again', async () => {
  const { flows, submit, pass, log } = scene();
  submit();
  flows.report(1, 'of 1', { type: 'arrived', ...next });
  await pass(300);
  assert.equal(flows.report(1, 'of 1', { type: 'arrived', origin: 'https://other.org', documentId: 'third' }), false);
  await pass(100);
  assert.deepEqual(log, [offered]);
});

test('a page that does not move on offers nothing', async () => {
  const { flows, submit, pass, log } = scene();
  const password = submit();
  // The document that sent it cannot be the one that arrives.
  assert.equal(flows.report(1, 'of 1', { type: 'arrived', ...here }), false);
  await pass(15_000);
  flows.report(1, 'of 1', { type: 'gone', ...here });
  await pass(400);
  assert.deepEqual(log, []);
  assert.equal(password.take(), undefined);
});

test('keeps asking the page while it waits', async () => {
  const seen: string[] = [];
  const clock = new SimulatedClock();
  const flows = new SaveFlows({
    probe: (tabId, attempt) => seen.push(`${tabId} ${attempt}`), offer() {}, withdraw() {}, settled() {},
  }, clock);
  flows.submit({ tabId: 1, fresh: false, attempt: 'a', ...here, username: Promise.resolve('ana'), password: new Secret('secret') });
  for (let turn = 0; turn < 60; turn++) clock.increment(400);
  // Its own turns must not extend the 15 seconds.
  assert.equal(seen.length, 37);
});

test('a wrong password before the question stops it, and after takes it back', async () => {
  const { flows, submit, pass, log } = scene();
  const password = submit();
  flows.report(1, 'of 1', { type: 'gone', ...here });
  await pass(200);
  flows.report(1, 'of 1', { type: 'returned', ...next });
  await pass(5000);
  assert.deepEqual(log, []);
  assert.equal(password.take(), undefined);

  submit();
  flows.report(1, 'of 1', { type: 'gone', ...here });
  await pass(400);
  flows.report(1, 'of 1', { type: 'returned', origin: 'https://other.org', documentId: 'x' });
  assert.deepEqual(log, [offered]);
  flows.report(1, 'of 1', { type: 'returned', ...next });
  assert.deepEqual(log, [offered, 'withdraw']);
});

test('without a clear user there is no question', async () => {
  const { flows, submit, pass, log } = scene();
  for (const name of [() => Promise.resolve(undefined), () => Promise.reject(new Error('storage'))]) {
    const password = submit(1, undefined, name());
    flows.report(1, 'of 1', { type: 'gone', ...here });
    await pass(400);
    assert.equal(password.take(), undefined);
  }
  assert.deepEqual(log, []);
});

test('closing the tab only stops what had not moved on', async () => {
  const { flows, submit, pass, log } = scene();
  submit();
  flows.close(1);
  await pass(20_000);
  assert.deepEqual(log, []);
  submit();
  flows.report(1, 'of 1', { type: 'gone', ...here });
  flows.close(1);
  await pass(400);
  assert.deepEqual(log, [offered]);
});

test('a login in one tab does not drop the one of another', async () => {
  const { flows, submit, pass, log } = scene();
  submit(1);
  submit(2, 'beto');
  flows.report(2, 'of 2', { type: 'gone', ...here });
  await pass(400);
  flows.report(1, 'of 1', { type: 'gone', ...here });
  await pass(400);
  // One question at a time: the first is taken back before the next one.
  assert.deepEqual(log, [`offer ${site} beto secret`, 'withdraw', offered]);
});

test('another login in the same tab replaces the previous one', async () => {
  const { flows, submit, pass, log } = scene();
  submit();
  flows.report(1, 'of 1', { type: 'gone', ...here });
  await pass(400);
  const password = submit(1, 'beto');
  assert.deepEqual(log, [offered, 'withdraw']);
  assert.equal(flows.report(1, 'an earlier one', { type: 'gone', ...here }), false);
  await pass(400);
  assert.deepEqual(log, [offered, 'withdraw']);
  assert.equal(password.take(), 'secret');
});
