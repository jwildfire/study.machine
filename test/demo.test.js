// The demo page's data choice, on the stand-in DOM with a stub fetch (no
// network): what the page says and shows when the datasim study fails to
// load, loads again, or loads but cannot be shown.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createFakeDocument } from './helpers/fake-dom.js';
import { tinyStudy } from './fixtures/tiny-study.js';
import { createReplay } from '../core/replay.js';
import { buildWorld, sceneAt } from '../views/under-city/world.js';
import * as subwayWorld from '../views/subway/world.js';
import { VIEWS } from '../views/index.js';
import * as factoryWorld from '../views/factory/world.js';
import * as treeWorld from '../views/tree/world.js';

const prebuilt = JSON.parse(readFileSync(fileURLToPath(new URL('../vendor/datasim/0.1.0/prebuilt.json', import.meta.url)), 'utf8'));
const DEMO_URL = new URL('../demo/demo.js', import.meta.url).href;
let runs = 0;

/** A canvas context that takes any call. */
function anyContext() {
  return new Proxy({}, { get: (t, k) => (k in t ? t[k] : k === 'measureText' ? () => ({ width: 10 }) : () => {}), set: (t, k, v) => ((t[k] = v), true) });
}

/**
 * Start the demo on a stand-in page.
 *
 * @param {object} opts
 * @param {Array<'ok'|'fail'>} opts.answers  What each fetch does, in turn.
 * @param {boolean} [opts.breakFirstCanvas]  Make the first canvas fail, as a view that cannot mount.
 * @param {string} [opts.search]  The address's query string, such as '?view=factory'. Left out, the page has no location.
 */
async function startDemo({ answers, breakFirstCanvas = false, search }) {
  const doc = createFakeDocument();
  const make = doc.createElement.bind(doc);
  let canvasBroken = breakFirstCanvas;
  doc.createElement = (tag) => {
    if (tag === 'canvas' && canvasBroken) {
      canvasBroken = false;
      throw new Error('no canvas here');
    }
    const el = make(tag);
    if (tag === 'canvas') {
      const ctx = anyContext();
      el.getContext = () => ctx;
    }
    return el;
  };
  doc.head = make('head');
  const host = make('main');
  doc.querySelector = (sel) => (sel === 'main.demo' ? host : null);
  const fetches = [];
  let release = [];
  doc.defaultView = {
    devicePixelRatio: 1,
    matchMedia: () => ({ matches: true }),
    performance: { now: () => 0 },
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    addEventListener() {},
    removeEventListener() {},
    // each answer waits until the test lets it through
    fetch: (url) => {
      const answer = answers[fetches.length];
      fetches.push(String(url));
      return new Promise((resolve) => {
        release.push(() => resolve(answer === 'ok' ? { ok: true, json: async () => prebuilt } : { ok: false, status: 404 }));
      });
    },
  };
  if (search !== undefined) doc.defaultView.location = { search };
  const before = globalThis.document;
  globalThis.document = doc;
  try {
    runs += 1;
    await import(`${DEMO_URL}?run=${runs}`);
  } finally {
    globalThis.document = before;
  }
  const one = (cls) => host.byClass(cls)[0];
  const settle = () => new Promise((r) => setTimeout(r, 0));
  return {
    doc,
    fetches,
    note: () => one('demo-data-note').textContent,
    picker: () => host.byClass('demo-picker')[0].value,
    viewPicker: () => host.byClass('demo-picker')[1].value,
    readout: () => one('demo-readout').textContent,
    playLabel: () => one('demo-play').textContent,
    async answer() {
      const go = release;
      release = [];
      for (const f of go) f();
      for (let i = 0; i < 5; i += 1) await settle();
    },
    pick(id) {
      const sel = host.byClass('demo-picker')[0];
      sel.value = id;
      sel.dispatch('change');
    },
    jump(day) {
      one('demo-jump-day').value = String(day);
      one('demo-jump').dispatch('click');
    },
    play() {
      one('demo-play').dispatch('click');
    },
    pickView(index) {
      const sel = host.byClass('demo-picker')[1];
      sel.value = String(index);
      sel.dispatch('change');
    },
    host,
  };
}

test('a failed load shows the fixture; picking datasim again pauses it, and a second failure leaves it where it was', async () => {
  const page = await startDemo({ answers: ['fail', 'fail'] });
  assert.equal(page.note(), 'Loading the sim.data study...');
  await page.answer();
  assert.equal(page.picker(), 'fixture');
  assert.match(page.note(), /^Could not load the sim.data study \(the server answered 404\)\. Showing the made-up fixture instead\./);

  page.jump(50);
  page.play();
  assert.equal(page.playLabel(), 'Pause');
  page.pick('datasim');
  // the fixture is still on screen, paused, and the note says so
  assert.equal(page.playLabel(), 'Play');
  assert.match(page.note(), /The made-up fixture stays, paused, until it arrives\./);
  assert.match(page.readout(), /^Day 50 of /);

  await page.answer();
  assert.equal(page.fetches.length, 2);
  assert.equal(page.picker(), 'fixture');
  assert.match(page.note(), /^Could not load the sim.data study \(the server answered 404\)\. The made-up fixture stays\./);
  // not sent back to day 0
  assert.match(page.readout(), /^Day 50 of /);
  assert.deepEqual(page.doc.forbidden, []);
});

test('a load that works after a failure shows the datasim study and its note', async () => {
  const page = await startDemo({ answers: ['fail', 'ok'] });
  await page.answer();
  assert.equal(page.picker(), 'fixture');
  page.pick('datasim');
  await page.answer();
  assert.equal(page.picker(), 'datasim');
  assert.match(page.readout(), /^Day 0 of 365 /);
  const note = page.note();
  assert.match(note, /^Simulated by sim\.data \(datasim 0\.1\.0, seed 1\): 10 sites, 100 participants/);
  assert.match(note, /Raw_LB keeps 3000 of 16354 rows, from 19 participants, entered through 2024-10-14/);
  assert.match(note, /Raw_DATACHG keeps 3000 of 11576 rows, from 26 participants, entered through 2024-12-29/);
  assert.match(note, /earliest participants only/);
  assert.doesNotMatch(note, /do not map datasim/);
});

test('a view that cannot show the datasim study is reported as that, not as a failed load', async () => {
  const page = await startDemo({ answers: ['ok'], breakFirstCanvas: true });
  await page.answer();
  assert.equal(page.picker(), 'fixture');
  assert.match(page.note(), /^The sim.data study loaded, but the view could not show it \(no canvas here\)\. Showing the made-up fixture instead\./);
  assert.doesNotMatch(page.note(), /Could not load/);
  assert.match(page.readout(), /^Day 0 of 120 /);
});

test('the under-the-city view mounts from the picker on the datasim study and on the fixture', async () => {
  const page = await startDemo({ answers: ['ok'] });
  await page.answer();
  assert.equal(page.picker(), 'datasim');
  page.pickView(1);
  assert.equal(page.host.byClass('demo-problems')[0].textContent, '');
  assert.equal(page.host.byClass('sm-stage-pixel').length, 1, 'a pixel stage');
  assert.equal(page.host.byClass('sm-under-plate-tank').length, 23, 'a tank per datasim table');
  page.jump(120);
  page.pick('fixture');
  assert.equal(page.picker(), 'fixture');
  assert.equal(page.host.byClass('sm-stage-pixel').length, 1, 'still the pixel view');
  assert.equal(page.host.byClass('sm-under-plate-tank').length, 6, 'a tank per fixture table');
  assert.match(page.readout(), /^Day 0 of 120 /);
  // a click on a person follows them in the panel
  page.jump(60);
  const fixture = tinyStudy();
  const person = sceneAt(buildWorld(fixture), createReplay(fixture).at(60)).people.find((p) => p.id === 'P005');
  page.host.byClass('sm-stage')[0].rect = { left: 0, top: 0, width: 960, height: 600 };
  page.host.byClass('sm-stage-canvas')[0].dispatch('click', { clientX: (person.x + 1) * 2, clientY: (person.y + 2) * 2 });
  assert.equal(page.host.byClass('demo-selection')[0].textContent, 'Following P005 at site S03.');
  assert.deepEqual(page.doc.forbidden, []);
});

test('the subway map mounts from the picker on the datasim study and on the fixture', async () => {
  const page = await startDemo({ answers: ['ok'] });
  await page.answer();
  assert.equal(page.picker(), 'datasim');
  page.pickView(2);
  assert.equal(page.host.byClass('demo-problems')[0].textContent, '');
  assert.equal(page.host.byClass('sm-stage-pixel').length, 1, 'a pixel stage');
  assert.equal(page.host.byClass('sm-subway-plate-platform').length, 23, 'a platform per datasim table');
  page.jump(200);
  page.pick('fixture');
  assert.equal(page.picker(), 'fixture');
  assert.equal(page.host.byClass('sm-stage-pixel').length, 1, 'still the pixel view');
  assert.equal(page.host.byClass('sm-subway-plate-platform').length, 6, 'a platform per fixture table');
  assert.match(page.readout(), /^Day 0 of 120 /);
  // a click on a dot follows them in the panel; a click on a platform names its table
  page.jump(60);
  const fixture = tinyStudy();
  const world = subwayWorld.buildWorld(fixture);
  const person = subwayWorld.sceneAt(world, createReplay(fixture).at(60)).people.find((p) => p.id === 'P005');
  page.host.byClass('sm-stage')[0].rect = { left: 0, top: 0, width: 960, height: 600 };
  const canvas = page.host.byClass('sm-stage-canvas')[0];
  canvas.dispatch('click', { clientX: person.x * 2, clientY: person.y * 2 });
  assert.equal(page.host.byClass('demo-selection')[0].textContent, 'Following P005 at site S03.');
  const lb = world.platformByTable.get('LB');
  canvas.dispatch('click', { clientX: lb.cx * 2, clientY: (subwayWorld.MAP.platformTop + 20) * 2 });
  assert.equal(page.host.byClass('demo-selection')[0].textContent, 'table: LB.');
  assert.deepEqual(page.doc.forbidden, []);
});

test('the flow chart mounts from the picker as the fourth view, on the datasim study and on the fixture', async () => {
  const page = await startDemo({ answers: ['ok'] });
  await page.answer();
  assert.equal(page.picker(), 'datasim');
  assert.equal(VIEWS[3].view.meta.id, 'flow');
  page.pickView(3);
  assert.equal(page.host.byClass('demo-problems')[0].textContent, '');
  assert.equal(page.host.byClass('sm-stage-vector').length, 1, 'a vector stage');
  assert.equal(page.host.byClass('sm-flow-svg').length, 1, 'one chart');
  assert.equal(page.host.byClass('sm-flow-table').length, 23, 'a bar per datasim table');
  page.jump(200);
  page.pick('fixture');
  assert.equal(page.picker(), 'fixture');
  assert.equal(page.host.byClass('sm-flow-svg').length, 1, 'still the flow chart');
  assert.equal(page.host.byClass('sm-flow-table').length, 6, 'a bar per fixture table');
  assert.match(page.readout(), /^Day 0 of 120 /);
  // a click on a circle follows them in the panel; a click on a bar names its table
  page.jump(60);
  const chart = page.host.byClass('sm-flow-svg')[0];
  const circle = page.host.byClass('sm-flow-person')[tinyStudy().participants.findIndex((p) => p.id === 'P005')];
  chart.dispatch('click', { target: circle });
  assert.equal(page.host.byClass('demo-selection')[0].textContent, 'Following P005 at site S03.');
  const bar = page.host.byClass('sm-flow-table').find((g) => g.getAttribute('aria-label').startsWith('Table LB:'));
  chart.dispatch('click', { target: bar });
  assert.equal(page.host.byClass('demo-selection')[0].textContent, 'table: LB.');
  assert.ok(page.host.byClass('sm-flow-me').length === 1, 'the followed circle is marked');
  assert.deepEqual(page.doc.forbidden, []);
});

test('the factory mounts from the picker as the fifth view, on the datasim study and on the fixture', async () => {
  const page = await startDemo({ answers: ['ok'] });
  await page.answer();
  assert.equal(page.picker(), 'datasim');
  page.pickView(4);
  assert.equal(page.host.byClass('demo-problems')[0].textContent, '');
  assert.equal(page.host.byClass('sm-stage-pixel').length, 1, 'a pixel stage');
  assert.equal(page.host.byClass('sm-factory-plate-tank').length, 23, 'a tank per datasim table');
  page.jump(365);
  page.pick('fixture');
  assert.equal(page.picker(), 'fixture');
  assert.equal(page.host.byClass('sm-stage-pixel').length, 1, 'still the pixel view');
  assert.equal(page.host.byClass('sm-factory-plate-tank').length, 6, 'a tank per fixture table');
  assert.match(page.readout(), /^Day 0 of 120 /);
  // a click on a person follows them in the panel; a click on a tank names its table
  page.jump(60);
  const fixture = tinyStudy();
  const world = factoryWorld.buildWorld(fixture);
  const person = factoryWorld.sceneAt(world, createReplay(fixture).at(60)).people.find((p) => p.id === 'P005');
  page.host.byClass('sm-stage')[0].rect = { left: 0, top: 0, width: 960, height: 600 };
  const canvas = page.host.byClass('sm-stage-canvas')[0];
  canvas.dispatch('click', { clientX: person.x * 2, clientY: (person.y - 2) * 2 });
  assert.equal(page.host.byClass('demo-selection')[0].textContent, 'Following P005 at site S03.');
  const lb = world.tankByTable.get('LB');
  canvas.dispatch('click', { clientX: lb.cx * 2, clientY: (factoryWorld.HALL.tankTop + 20) * 2 });
  assert.equal(page.host.byClass('demo-selection')[0].textContent, 'table: LB.');
  assert.deepEqual(page.doc.forbidden, []);
});

test('the Christmas tree mounts from the picker on the datasim study and on the fixture', async () => {
  const page = await startDemo({ answers: ['ok'] });
  await page.answer();
  assert.equal(page.picker(), 'datasim');
  page.pickView(5);
  assert.equal(page.host.byClass('demo-problems')[0].textContent, '');
  assert.equal(page.host.byClass('sm-stage-pixel').length, 1, 'a pixel stage');
  assert.equal(page.host.byClass('sm-tree-plate-present').length, 23, 'a present per datasim table');
  assert.equal(page.host.byClass('sm-tree-plate-tier').length, 9, 'screening, enrollment and seven visit tiers');
  page.jump(365);
  const groups = page.host.byClass('sm-tree-plate-group').map((b) => b.byClass('sm-tree-plate-count')[0].textContent);
  assert.deepEqual(groups, ['56', '10', '1', '1', '32'], 'completed, withdrew, died, on study, and the drift on the last day');
  page.pick('fixture');
  assert.equal(page.picker(), 'fixture');
  assert.equal(page.host.byClass('sm-stage-pixel').length, 1, 'still the pixel view');
  assert.equal(page.host.byClass('sm-tree-plate-present').length, 6, 'a present per fixture table');
  assert.match(page.readout(), /^Day 0 of 120 /);
  // a click on a light follows them in the panel; a click on a present names its table
  page.jump(60);
  const fixture = tinyStudy();
  const world = treeWorld.buildWorld(fixture);
  const person = treeWorld.sceneAt(world, createReplay(fixture).at(60)).people.find((p) => p.id === 'P005');
  page.host.byClass('sm-stage')[0].rect = { left: 0, top: 0, width: 960, height: 600 };
  const canvas = page.host.byClass('sm-stage-canvas')[0];
  canvas.dispatch('click', { clientX: person.x * 2, clientY: person.y * 2 });
  assert.equal(page.host.byClass('demo-selection')[0].textContent, 'Following P005 at site S03.');
  const lb = world.presentByTable.get('LB');
  canvas.dispatch('click', { clientX: lb.cx * 2, clientY: (treeWorld.TREE.presentBottom - 4) * 2 });
  assert.equal(page.host.byClass('demo-selection')[0].textContent, 'table: LB.');
  assert.deepEqual(page.doc.forbidden, []);
});

// ?view=<id> in the address: which view the picker shows and which one is mounted.
// The factory has a tank per table; the tree has a present per table.
const MOUNT = { factory: 'sm-factory-plate-tank', tree: 'sm-tree-plate-present' };
const mounted = (page) => Object.keys(MOUNT).filter((id) => page.host.byClass(MOUNT[id]).length > 0);

for (const [id, tables] of [['factory', 23], ['tree', 23]]) {
  const index = VIEWS.findIndex((v) => v.view.meta.id === id);
  test(`?view=${id} opens the ${id} view when the datasim study loads`, async () => {
    const page = await startDemo({ answers: ['ok'], search: `?view=${id}` });
    await page.answer();
    assert.equal(page.picker(), 'datasim');
    assert.equal(page.viewPicker(), String(index));
    assert.deepEqual(mounted(page), [id]);
    assert.equal(page.host.byClass(MOUNT[id]).length, tables);
  });
  test(`?view=${id} opens the ${id} view on the fixture when the datasim study fails to load`, async () => {
    const page = await startDemo({ answers: ['fail'], search: `?view=${id}` });
    await page.answer();
    assert.equal(page.picker(), 'fixture');
    assert.equal(page.viewPicker(), String(index));
    assert.deepEqual(mounted(page), [id]);
    assert.equal(page.host.byClass(MOUNT[id]).length, 6);
  });
}

test('an unknown ?view= id opens the first view, on either data', async () => {
  for (const answer of ['ok', 'fail']) {
    const page = await startDemo({ answers: [answer], search: '?view=nope' });
    await page.answer();
    assert.equal(page.viewPicker(), '0', answer);
    assert.deepEqual(mounted(page), [], `${answer}: neither the factory nor the tree is mounted`);
    assert.equal(page.host.byClass('sm-classic-key').length > 0, true, `${answer}: the first view (classic) is mounted`);
  }
});
