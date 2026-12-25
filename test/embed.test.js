// The host API in views/index.js: listing the views, finding one, mounting one by id,
// and the package's exports map. Uses the stand-in document, so no browser is needed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { checkHandle } from '../core/index.js';
import { fromDatasimPrebuilt } from '../adapter/datasim.js';
import { VIEWS, VIEW_IDS, listViews, findView, mountView } from '../views/index.js';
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
  doc.defaultView = {
    devicePixelRatio: 1,
    performance: { now: () => 0 },
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
  };
  return doc.createElement('div');
}

const OPTIONS = { reducedMotion: true };

test('listViews gives six frozen entries that match the views', () => {
  const list = listViews();
  assert.equal(list.length, 6);
  assert.ok(Object.isFrozen(list));
  assert.deepEqual(list.map((v) => v.id), [...VIEW_IDS]);
  assert.deepEqual(list.map((v) => v.id), VIEWS.map((e) => e.view.meta.id));
  list.forEach((v, i) => {
    const meta = VIEWS[i].view.meta;
    assert.ok(Object.isFrozen(v) && Object.isFrozen(v.stylesheets));
    assert.equal(v.name, meta.name);
    assert.equal(v.pixel, meta.pixel);
  });
  assert.equal(listViews(), list, 'the same list each time');
});

test('every stylesheet address is a real file, stage sheet first', () => {
  for (const v of listViews()) {
    assert.ok(v.stylesheets.length >= 1);
    assert.ok(v.stylesheets[0].startsWith('file:'));
    assert.ok(v.stylesheets[0].endsWith('core/stage.css'));
    for (const u of v.stylesheets) {
      assert.ok(u.startsWith('file:'), u);
      assert.ok(existsSync(fileURLToPath(u)), u);
    }
  }
});

test('findView returns the entry for an id and null otherwise', () => {
  for (const [i, id] of VIEW_IDS.entries()) assert.equal(findView(id), VIEWS[i]);
  assert.equal(findView('nope'), null);
  assert.equal(findView(''), null);
  assert.equal(findView(undefined), null);
});

test('no view id begins with "training"', () => {
  for (const id of VIEW_IDS) assert.ok(!id.startsWith('training'), id);
});

for (const id of VIEW_IDS) {
  test(`mountView mounts ${id}, moves the clock, destroys and mounts again`, () => {
    const el = makeHost();
    const study = tinyStudy();
    const handle = mountView(el, study, { view: id, ...OPTIONS });
    assert.deepEqual(checkHandle(handle), []);
    handle.setDay(0);
    handle.setDay(study.meta.endDay);
    handle.destroy();
    assert.equal(el.childNodes.length, 0);
    const again = mountView(el, study, { view: id, ...OPTIONS });
    assert.deepEqual(checkHandle(again), []);
    again.destroy();
    assert.equal(el.childNodes.length, 0);
  });
}

test('the views draw the study from the vendored sim.data file', () => {
  const file = new URL('../vendor/datasim/0.1.0/prebuilt.json', import.meta.url);
  const study = fromDatasimPrebuilt(JSON.parse(readFileSync(file, 'utf8')));
  for (const id of ['tree', 'classic']) {
    const el = makeHost();
    const handle = mountView(el, study, { view: id, ...OPTIONS });
    handle.setDay(Math.floor(study.meta.endDay / 2));
    handle.destroy();
    assert.equal(el.childNodes.length, 0);
  }
});

test('mountView refuses an unknown view, a missing element and a bad study', () => {
  const el = makeHost();
  assert.throws(
    () => mountView(el, tinyStudy(), { view: 'nope' }),
    (e) => e instanceof RangeError && VIEW_IDS.every((id) => e.message.includes(id)),
  );
  assert.throws(() => mountView(el, tinyStudy()), RangeError);
  assert.throws(() => mountView(null, tinyStudy(), { view: 'tree' }), TypeError);
  assert.throws(() => mountView({}, tinyStudy(), { view: 'tree' }), TypeError);
  assert.throws(() => mountView(el, {}, { view: 'tree' }), TypeError);
});

test('package.json exports point at real files and the views entry has the host API', async () => {
  const root = new URL('../', import.meta.url);
  const pkg = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'));
  assert.equal(pkg.version, '0.4.0');
  assert.equal(pkg.private, true);
  for (const target of Object.values(pkg.exports)) assert.ok(existsSync(new URL(target, root)), target);
  const mod = await import(new URL(pkg.exports['./views'], root));
  const portfolio = await import(new URL(pkg.exports['./portfolio'], root));
  for (const name of ['mountMap', 'mountCity', 'town', 'calendar', 'measure']) assert.ok(name in portfolio, name);
  for (const name of ['listViews', 'findView', 'mountView', 'VIEW_IDS', 'VIEWS']) assert.ok(name in mod, name);
  assert.ok('fromDatasimPrebuilt' in (await import(new URL(pkg.exports['./adapter/datasim'], root))));
  assert.ok('readPortfolioStudy' in (await import(new URL(pkg.exports['./adapter/portfolio'], root))));
  assert.ok('fromStudyBuilder' in (await import(new URL(pkg.exports['./adapter/studybuilder'], root))));
  assert.ok('completeHandle' in mod);
});
