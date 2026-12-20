import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CONTRACT_VERSION,
  SELECT_KINDS,
  EVENT_TYPES,
  HANDLE_METHODS,
  HOST_SELECT_KINDS,
  STAGE_SIZE,
  checkView,
  checkHandle,
  checkSelect,
} from '../core/contract.js';

const goodView = () => ({
  meta: { id: 'classic', name: 'Classic city', pixel: true, version: 0 },
  mount() {
    return { setDay() {}, follow() {}, select() {}, on: () => () => {}, destroy() {} };
  },
});

test('contract constants', () => {
  assert.equal(CONTRACT_VERSION, 0);
  assert.deepEqual([...SELECT_KINDS], ['participant', 'site', 'department', 'table', 'event']);
  assert.ok(Object.isFrozen(SELECT_KINDS));
  assert.ok(Object.isFrozen(EVENT_TYPES));
  assert.ok(Object.isFrozen(HANDLE_METHODS));
  assert.deepEqual([...HANDLE_METHODS], ['setDay', 'follow', 'select', 'on', 'destroy']);
  assert.deepEqual([...HOST_SELECT_KINDS], ['site', 'department']);
  assert.ok(Object.isFrozen(HOST_SELECT_KINDS));
  assert.deepEqual({ ...STAGE_SIZE }, { width: 960, height: 600 });
});

test('checkView accepts a well-formed view', () => {
  assert.deepEqual(checkView(goodView()), []);
  // a module namespace-like object with a vector view
  const v = goodView();
  v.meta = { ...v.meta, id: 'under-city', pixel: false };
  assert.deepEqual(checkView(v), []);
});

test('checkView reports each shape problem', () => {
  assert.deepEqual(checkView(null), ['view: not a module object']);
  assert.deepEqual(checkView(42), ['view: not a module object']);

  const noMeta = goodView();
  delete noMeta.meta;
  assert.match(checkView(noMeta).join('\n'), /meta: missing/);

  const cases = [
    [{ id: 'Bad Id' }, /meta\.id/],
    [{ id: '' }, /meta\.id/],
    [{ name: '' }, /meta\.name/],
    [{ name: 3 }, /meta\.name/],
    [{ pixel: 'yes' }, /meta\.pixel/],
    [{ version: 1 }, /meta\.version/],
    [{ version: '0' }, /meta\.version/],
  ];
  for (const [patch, pattern] of cases) {
    const v = goodView();
    v.meta = { ...v.meta, ...patch };
    const problems = checkView(v);
    assert.equal(problems.length, 1, JSON.stringify(patch));
    assert.match(problems[0], pattern);
  }

  const noMount = goodView();
  noMount.mount = 'mount';
  assert.match(checkView(noMount).join('\n'), /mount: missing or not a function/);
});

test('checkHandle', () => {
  assert.deepEqual(checkHandle(goodView().mount()), []);
  assert.deepEqual(checkHandle(null), ['handle: not an object']);
  assert.deepEqual(checkHandle(undefined), ['handle: not an object']);
  const problems = checkHandle({ setDay() {}, follow: 1 });
  assert.deepEqual(problems, [
    'handle.follow: missing or not a function',
    'handle.select: missing or not a function',
    'handle.on: missing or not a function',
    'handle.destroy: missing or not a function',
  ]);
});

test('checkSelect', () => {
  for (const kind of SELECT_KINDS) assert.deepEqual(checkSelect({ kind, id: 'X1' }), []);
  assert.equal(checkSelect({ kind: 'room', id: 'X1' }).length, 1);
  assert.equal(checkSelect({ kind: 'event', id: '' }).length, 1);
  assert.equal(checkSelect({ kind: 'event' }).length, 1);
  assert.deepEqual(checkSelect('event'), ['select: payload must be an object']);
});
