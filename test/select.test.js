// handle.select: the host tells a view which site or department is selected. Each view marks
// what it can show, ignores the rest, and never answers with a select event of its own.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VIEW_IDS, mountView, completeHandle } from '../views/index.js';
import { buildingForDepartment } from '../views/under-city/world.js';
import { CAMPUS } from '../views/classic/city.js';
import { tinyStudy } from './fixtures/tiny-study.js';
import { createFakeDocument } from './helpers/fake-dom.js';

/** A 2D context that accepts every drawing call. */
function quietContext() {
  const gradient = { addColorStop() {} };
  const base = { measureText: (t) => ({ width: String(t).length * 8 }), createLinearGradient: () => gradient, createRadialGradient: () => gradient };
  return new Proxy(base, {
    get: (target, prop) => (prop in target ? target[prop] : () => {}),
    set: (target, prop, value) => {
      target[prop] = value;
      return true;
    },
  });
}

function makeHost() {
  const doc = createFakeDocument();
  const make = doc.createElement.bind(doc);
  doc.createElement = (tag) => {
    const el = make(tag);
    if (tag === 'canvas') {
      const ctx = quietContext();
      el.getContext = (kind) => (kind === '2d' ? ctx : null);
    }
    return el;
  };
  doc.defaultView = { devicePixelRatio: 1, performance: { now: () => 0 }, requestAnimationFrame: () => 1, cancelAnimationFrame: () => {} };
  return doc.createElement('div');
}

/** Mount a view and record every select it sends. */
function mounted(id, study = tinyStudy()) {
  const host = makeHost();
  const handle = mountView(host, study, { view: id, reducedMotion: true });
  const sent = [];
  handle.on('select', (s) => sent.push(s));
  handle.setDay(40);
  return { host, handle, sent, study };
}

const CARD_CLASS = { 'under-city': 'sm-under-card', subway: 'sm-subway-card', factory: 'sm-factory-card' };
const cardOf = (id, host) => host.byClass(CARD_CLASS[id])[0];
const cardShown = (id, host) => !cardOf(id, host).hasAttribute('hidden');
const pressed = (host) =>
  host
    .byClass('sm-classic-key')
    .filter((b) => b.getAttribute('aria-pressed') === 'true')
    .map((b) => b.textContent);

test('every view has select, takes every kind of target, and never sends select for it', () => {
  for (const id of VIEW_IDS) {
    const { handle, sent, host } = mounted(id);
    assert.equal(typeof handle.select, 'function', id);
    for (const target of [
      { kind: 'site', id: 'S01' },
      { kind: 'site', id: 'nope' },
      { kind: 'department', id: 'headquarters' },
      { kind: 'department', id: 'nope' },
      { kind: 'participant', id: 'P001' },
      { kind: 'table', id: 'Raw_AE' },
      null,
      undefined,
    ]) {
      assert.doesNotThrow(() => handle.select(target), `${id} ${JSON.stringify(target)}`);
    }
    assert.deepEqual(sent, [], `${id} sent nothing`);
    handle.destroy();
    assert.doesNotThrow(() => handle.select({ kind: 'site', id: 'S01' }), `${id} after destroy`);
    assert.equal(host.childNodes.length, 0);
  }
});

test('classic: a selected site or department is pressed, and null clears it', () => {
  const { host, handle } = mounted('classic');
  assert.deepEqual(pressed(host), []);
  handle.select({ kind: 'site', id: 'S02' });
  assert.equal(pressed(host).length, 1);
  assert.match(pressed(host)[0], /Site Bravo/);
  handle.select({ kind: 'department', id: 'safety' });
  assert.equal(pressed(host).length, 2, 'as with a click, the site stays outlined');
  assert.ok(pressed(host).some((t) => t.startsWith('Safety')));
  handle.select({ kind: 'site', id: 'nope' });
  assert.equal(pressed(host).length, 2, 'an unknown site changes nothing');
  handle.select(null);
  assert.deepEqual(pressed(host), []);
  handle.destroy();
});

test('classic: department ids are the campus ids, or the ids the study names', () => {
  assert.deepEqual(
    CAMPUS.map((b) => b.id),
    ['headquarters', 'data-hub', 'data-cleaning', 'monitoring', 'safety', 'statistics', 'regulatory'],
  );
  const study = { ...tinyStudy(), departments: [{ id: 'dm-team', name: 'Data management' }] };
  const { host, handle } = mounted('classic', study);
  handle.select({ kind: 'department', id: 'dm-team' });
  assert.equal(pressed(host).length, 1);
  handle.destroy();
});

for (const id of ['under-city', 'subway', 'factory']) {
  test(`${id}: a selected site pins its card; null or an unknown id does not`, () => {
    const { host, handle } = mounted(id);
    assert.equal(cardShown(id, host), false);
    handle.select({ kind: 'site', id: 'nope' });
    assert.equal(cardShown(id, host), false);
    handle.select({ kind: 'site', id: 'S03' });
    assert.ok(cardShown(id, host));
    assert.match(cardOf(id, host).textContent, /S03|Site Charlie/);
    handle.setDay(80);
    assert.ok(cardShown(id, host), 'the card stays as the clock moves');
    handle.select(null);
    assert.equal(cardShown(id, host), false);
    handle.destroy();
  });
}

test('under-city: a department selects its building, by the study\'s id or the building\'s own', () => {
  const { host, handle } = mounted('under-city');
  handle.select({ kind: 'department', id: 'headquarters' });
  assert.ok(cardShown('under-city', host));
  assert.match(cardOf('under-city', host).textContent, /sponsor/i);
  handle.select({ kind: 'department', id: 'data-cleaning' });
  assert.match(cardOf('under-city', host).textContent, /data management/i);
  handle.destroy();

  assert.equal(buildingForDepartment('headquarters'), 'sponsor');
  assert.equal(buildingForDepartment('LAB'), 'lab');
  assert.equal(buildingForDepartment('data-cleaning', []), 'dm');
  assert.equal(buildingForDepartment('safety'), null);
  assert.equal(buildingForDepartment(''), null);
  const named = [{ id: 'cro-7', name: 'Central laboratory' }];
  assert.equal(buildingForDepartment('cro-7', named), 'lab');
  assert.equal(buildingForDepartment('lab', named), null, 'a named department takes the place of the own ids');
});

test('flow and tree draw no sites or departments: select changes nothing', () => {
  for (const id of ['flow', 'tree']) {
    const { host, handle } = mounted(id);
    const before = host.textContent;
    handle.select({ kind: 'site', id: 'S01' });
    handle.select({ kind: 'department', id: 'headquarters' });
    assert.equal(host.textContent, before, id);
    handle.destroy();
  }
});

test('completeHandle gives a handle with no select of its own one that does nothing', () => {
  const old = { setDay() {}, follow() {}, on: () => () => {}, destroy() {} };
  assert.equal(completeHandle(old), old);
  assert.equal(typeof old.select, 'function');
  assert.equal(old.select({ kind: 'site', id: 'S01' }), undefined);
  const own = () => 'mine';
  assert.equal(completeHandle({ select: own }).select, own, 'a select of its own is kept');
  assert.equal(completeHandle(null), null);
});
