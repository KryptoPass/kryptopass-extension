import assert from 'node:assert/strict';
import { test } from 'node:test';
import { logger, recent, start, type Entry } from '../src/index.ts';

function scene(old: unknown = undefined) {
  let kept = old;
  const waiting: (() => void)[] = [];
  start(recent({ read: async () => kept, write: async (entries) => { kept = entries; } }, (action) => waiting.push(action)));
  return {
    async flush() {
      waiting.splice(0).forEach((action) => action());
      await new Promise((resolve) => setImmediate(resolve));
      return kept as Entry[];
    },
  };
}

test('keeps the event, its part and its facts', async () => {
  const { flush } = scene();
  logger('host').warn('lost', { reason: 'hostNotInstalled', ms: 12.6 });
  const [only] = await flush();
  assert.deepEqual({ ...only, at: 0 },
    { at: 0, level: 'warning', part: 'host', what: 'lost', fields: { reason: 'hostNotInstalled', ms: 13 } });
});

test('a text that dodges the types is not kept', async () => {
  const { flush } = scene();
  const values = { reason: 'ana@example.org', origin: 'https://example.org', fields: ['inventada-123'], tab: 1 };
  logger('fill').info('asked', values as never);
  const [only] = await flush();
  assert.deepEqual(only!.fields, { reason: '?', fields: ['?'], tab: 1 });
});

test('keeps what was noted before the worker slept, up to a limit', async () => {
  const before = { at: 1, level: 'info', part: 'fill', what: 'before', fields: {} };
  const short = scene([before]);
  logger('fill').info('after');
  assert.deepEqual((await short.flush()).map(({ what }) => what), ['before', 'after']);
  const long = scene(Array.from({ length: 400 }, () => before));
  logger('fill').info('after');
  const kept = await long.flush();
  assert.equal(kept.length, 400);
  assert.equal(kept.at(-1)!.what, 'after');
});

test('what is noted while it writes is not lost', async () => {
  const { flush } = scene();
  logger('fill').info('one');
  const first = flush();
  logger('fill').info('two');
  await first;
  logger('fill').info('three');
  assert.deepEqual((await flush()).map(({ what }) => what), ['one', 'two', 'three']);
});
