import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createEmitter } from '../core/emitter.js';

test('on, emit and off', () => {
  const em = createEmitter();
  const got = [];
  const off = em.on('select', (p) => got.push(['a', p]));
  em.on('select', (p) => got.push(['b', p]));
  assert.equal(em.emit('select', { id: 1 }), 2);
  off();
  off(); // twice is harmless
  assert.equal(em.emit('select', { id: 2 }), 1);
  assert.deepEqual(got, [
    ['a', { id: 1 }],
    ['b', { id: 1 }],
    ['b', { id: 2 }],
  ]);
  assert.equal(em.emit('other'), 0);
});

test('a listener may remove itself while an event is delivered', () => {
  const em = createEmitter();
  const got = [];
  const off = em.on('x', () => {
    got.push(1);
    off();
  });
  em.on('x', () => got.push(2));
  em.emit('x');
  em.emit('x');
  assert.deepEqual(got, [1, 2, 2]);
  assert.equal(em.count('x'), 1);
});

test('one throwing listener does not stop the others', () => {
  const em = createEmitter();
  const got = [];
  em.on('x', () => {
    throw new Error('first');
  });
  em.on('x', () => got.push('ran'));
  assert.throws(() => em.emit('x'), /first/);
  assert.deepEqual(got, ['ran']);
});

test('clear and argument checks', () => {
  const em = createEmitter();
  em.on('x', () => {});
  em.on('y', () => {});
  em.clear();
  assert.equal(em.count('x') + em.count('y'), 0);
  assert.throws(() => em.on('', () => {}), TypeError);
  assert.throws(() => em.on('x', 'fn'), TypeError);
});

test('emitters are independent', () => {
  const a = createEmitter();
  const b = createEmitter();
  let n = 0;
  a.on('x', () => (n += 1));
  b.emit('x');
  assert.equal(n, 0);
});

test('a stale off from before clear does not remove a later registration', () => {
  const em = createEmitter();
  const fn = () => {};
  const off = em.on('select', fn);
  em.clear();
  em.on('select', fn);
  off();
  assert.equal(em.count('select'), 1);
});

test('each registration of the same function is removed on its own', () => {
  const em = createEmitter();
  let n = 0;
  const fn = () => (n += 1);
  const offA = em.on('x', fn);
  em.on('x', fn);
  offA();
  offA();
  assert.equal(em.count('x'), 1);
  em.emit('x');
  assert.equal(n, 1);
});

test('a listener removed by another during delivery is skipped', () => {
  const em = createEmitter();
  const got = [];
  let offB = null;
  em.on('x', () => {
    got.push('a');
    offB();
  });
  offB = em.on('x', () => got.push('b'));
  assert.equal(em.emit('x'), 1);
  assert.deepEqual(got, ['a']);
});

test('a listener added during delivery waits for the next event', () => {
  const em = createEmitter();
  const got = [];
  em.on('x', () => {
    got.push('a');
    if (got.length === 1) em.on('x', () => got.push('late'));
  });
  em.emit('x');
  assert.deepEqual(got, ['a']);
  em.emit('x');
  assert.deepEqual(got, ['a', 'a', 'late']);
});
