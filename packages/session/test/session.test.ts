import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Intent, Role, Target, Verdict } from '@kryptopass/heuristics';
import { asked, complete, decide, record, restore, type Session } from '../src/index.ts';

const now = 1_000;
const at = { origin: 'https://example.org', documentId: 'first', step: 1 };
const later = { ...at, documentId: 'second' };
const all: readonly Role[] = ['username', 'password', 'oneTimeCode'];
const subsets = (list: readonly Role[]) => Array.from({ length: 2 ** list.length }, (_, bits) => list.filter((_, i) => bits & 1 << i));

function page(roles: readonly Role[]): Verdict {
  const [first, ...rest] = roles.map((role): Target => ({ role, refs: [all.indexOf(role) + 1] }));
  return first ? { kind: 'match', intent: 'login', group: 1, cue: true, reasons: ['autocomplete'], targets: [first, ...rest] }
    : { kind: 'abstain', intent: 'uncertain', group: null, reasons: ['insufficientEvidence'] };
}
const did = (given: readonly Role[], missing: readonly Role[] = []): Session =>
  ({ ...at, ticket: 'vale', until: now + 1_000, given, missing });

test('what is requested is what the page asks for, less what was done', () => {
  for (const asks of subsets(all)) for (const given of subsets(all)) for (const missing of subsets(all.filter((r) => !given.includes(r)))) {
    if (given.length + missing.length === all.length) continue;
    const plan = decide(did(given, missing), later, page(asks), now, [], []);
    const rest = asks.filter((role) => !given.includes(role) && !missing.includes(role));
    assert.deepEqual(plan.type === 'request' ? plan.targets.map(({ role }) => role) : [], rest);
    assert.equal(plan.type, rest.length ? 'request' : 'wait');
  }
});

test('without memory the page is enough', () => {
  for (const asks of subsets(all).filter(({ length }) => length)) {
    const plan = decide(undefined, at, page(asks), now, [], []);
    assert.deepEqual(plan.type === 'request' && plan.targets.map(({ role }) => role), asks);
  }
});

test('memory ends with another origin or in time, whatever the page asks for', () => {
  const memory = did(['username']);
  assert.equal(decide(memory, { ...later, origin: 'https://example.net' }, page(['password']), now, [], []).type, 'stop');
  assert.equal(decide(memory, later, page(['password']), memory.until, [], []).type, 'stop');
});

test('a filled secret is replaced only if the user chooses, and never in a later step', () => {
  const plan = decide(undefined, at, page(['oneTimeCode']), now, [], [3]);
  assert.equal(plan.type === 'request' && plan.gesture, 'change');
  assert.equal(decide(did(['username']), later, page(['password']), now, [], [2]).type, 'stop');
});

test('remembers what was done, and nothing about the page', () => {
  const session = record(undefined, at, 'vale', ['username', 'password'], ['username'], now);
  assert.deepEqual(session, { ...at, ticket: 'vale', until: now + 120_000, given: ['username'], missing: ['password'] });
  assert.equal(complete(session), false);
  assert.equal(complete(record(session, later, 'vale', ['oneTimeCode'], ['oneTimeCode'], now)), true);
  assert.deepEqual(restore(structuredClone(session), now), session);
  assert.equal(restore({ ...session, given: all }, now), undefined);
  assert.equal(restore({ ...session, given: ['card'] }, now), undefined);
});

test('reads the operation from the page', () => {
  const of = (intent: Intent) => asked({ kind: 'abstain', intent, group: 1, reasons: ['conflictingSignals'] }).operation;
  assert.deepEqual((['signup', 'passwordChange', 'recovery', 'other', 'uncertain'] as const).map(of),
    ['create', 'update', 'update', null, null]);
  assert.equal(asked(page(['username'])).operation, 'signIn');
});
