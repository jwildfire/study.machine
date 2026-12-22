// The portfolio demo's host page, on the stand-in DOM: its clock, its layer picker,
// entering a city and coming back. The page fetches nothing, so no network stub is needed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFakeDocument } from './helpers/fake-dom.js';

const HOST_URL = new URL('../demo/portfolio/portfolio-demo.js', import.meta.url).href;
let runs = 0;

/** Does an element match a simple selector: a tag name or one `.class`? */
function matches(el, selector) {
  if (selector.startsWith('.')) return (el.getAttribute('class') || '').split(/\s+/).includes(selector.slice(1));
  return el.tagName === selector;
}

/** Start the page on a stand-in document, with the few element calls the host uses. */
async function startPage() {
  const doc = createFakeDocument();
  const make = doc.createElement.bind(doc);
  doc.activeElement = null;
  const focused = [];
  doc.createElement = (tag) => {
    const el = make(tag);
    el.focus = (options) => {
      doc.activeElement = el;
      focused.push({ el, options });
    };
    el.querySelectorAll = (selector) => el.findAll((c) => matches(c, selector));
    el.querySelector = (selector) => el.querySelectorAll(selector)[0] || null;
    return el;
  };
  const host = doc.createElement('main');
  doc.body.appendChild(host);
  doc.querySelector = (sel) => (sel === 'main.pd' ? host : null);
  const frames = [];
  let now = 0;
  doc.defaultView = {
    devicePixelRatio: 1,
    matchMedia: () => ({ matches: false }),
    performance: { now: () => now },
    requestAnimationFrame: (fn) => frames.push(fn),
    cancelAnimationFrame: () => frames.splice(0),
    addEventListener() {},
    removeEventListener() {},
  };
  const before = globalThis.document;
  globalThis.document = doc;
  try {
    runs += 1;
    await import(`${HOST_URL}?run=${runs}`);
  } finally {
    globalThis.document = before;
  }
  const button = (name) => host.findAll((el) => el.tagName === 'button' && (el.getAttribute('aria-label') === name || el.textContent === name))[0];
  const label = (name) => host.findAll((el) => el.getAttribute('aria-label') === name)[0];
  const slider = label('Portfolio turn');
  const readout = host.byClass('demo-readout')[0];
  const world = host.byClass('pd-world')[0];
  const detail = host.byClass('pd-detail')[0];
  return {
    doc, host, world, detail, slider, readout, focused,
    layer: label('Map layer'),
    button,
    turn: () => Number(slider.value),
    seek(turn) {
      slider.value = String(turn);
      slider.dispatch('input');
    },
    /** Run the next animation frame, `ms` after the last. */
    frame(ms) {
      now += ms;
      const next = frames.splice(0);
      for (const fn of next) fn(now);
      return next.length;
    },
    town: (name) => world.byClass('pf-city').find((b) => b.byTag('strong')[0]?.textContent === name),
  };
}

test('the page starts on the map at turn 0, with the calendar on the slider', async () => {
  const page = await startPage();
  assert.equal(page.doc.forbidden.length, 0);
  assert.equal(page.turn(), 0);
  const end = Number(page.slider.getAttribute('max'));
  assert.ok(end > 800, `the calendar ends at turn ${end}`);
  assert.match(page.readout.textContent, new RegExp(`^Turn 0 of ${end} · 2027-01-04$`));
  assert.ok(!page.world.hidden);
  assert.equal(page.detail.hidden, true);
  assert.equal(page.world.byClass('pf-city').length, 7);
  assert.match(page.host.byClass('pd-note')[0].textContent, /Every study and plan here is made up\. The sites, participants and events are generated in this page from a fixed seed\./);
});

test('seek clamps to the calendar and the step buttons move 30 turns', async () => {
  const page = await startPage();
  const end = Number(page.slider.getAttribute('max'));
  page.seek(-50);
  assert.equal(page.turn(), 0);
  page.seek(end + 500);
  assert.equal(page.turn(), end);
  assert.match(page.readout.textContent, new RegExp(`^Turn ${end} of ${end} · `));
  page.seek(100);
  page.button('Forward 30 turns').dispatch('click');
  assert.equal(page.turn(), 130);
  page.button('Back 30 turns').dispatch('click');
  page.button('Back 30 turns').dispatch('click');
  assert.equal(page.turn(), 70);
  page.seek(10);
  page.button('Back 30 turns').dispatch('click');
  assert.equal(page.turn(), 0, 'a step back does not go below 0');
  page.seek(end - 5);
  page.button('Forward 30 turns').dispatch('click');
  assert.equal(page.turn(), end, 'a step forward does not pass the end');
  // the map follows the page's clock
  assert.equal(page.world.byClass('pf-bar')[0].byTag('b')[0].textContent, String(end));
});

test('play advances with real time, pauses at the end, and Play at the end restarts at 0', async () => {
  const page = await startPage();
  const end = Number(page.slider.getAttribute('max'));
  const play = page.button('Play');
  page.button('90 turns/s').dispatch('click');
  assert.equal(play.textContent, 'Pause');
  assert.equal(page.button('90 turns/s').getAttribute('aria-pressed'), 'true');
  page.frame(500);
  assert.equal(page.turn(), 45, 'half a second at 90 turns/s');
  page.seek(end - 10);
  page.frame(500);
  assert.equal(page.turn(), end);
  assert.equal(play.textContent, 'Play', 'it paused at the end');
  assert.equal(play.getAttribute('aria-pressed'), 'false');
  assert.equal(page.frame(100), 0, 'no frame waits after the pause');
  play.dispatch('click');
  assert.equal(page.turn(), 0, 'Play at the end starts again from turn 0');
  assert.equal(play.textContent, 'Pause');
  play.dispatch('click');
  assert.equal(play.textContent, 'Play');
});

test('a planned town does not open a city', async () => {
  const page = await startPage();
  for (const name of ['Glintwater', 'Hollowmint']) {
    page.town(name).dispatch('click');
    assert.equal(page.detail.hidden, true, name);
    assert.ok(!page.world.hidden, name);
    assert.equal(page.detail.byClass('pf-screen').length, 0, name);
  }
});

test('enter a city, then Back: no city left, the world shows, focus returns to that town', async () => {
  const page = await startPage();
  page.seek(400);
  page.town('Duskmere').focus();
  page.town('Cinderfell').dispatch('click');
  assert.equal(page.world.hidden, true);
  assert.equal(page.detail.hidden, false);
  assert.equal(page.detail.byClass('pf-screen').length, 1);
  assert.equal(page.layer.disabled, true, 'the layer picker waits while a city is open');
  const head = page.detail.byClass('pf-head')[0];
  assert.match(head.textContent, /Cinderfell · Oncology/);
  assert.match(head.textContent, /Turn 400 · Day 325/);
  const back = head.byTag('button')[0];
  assert.equal(page.doc.activeElement, back, 'focus moves to Back');
  assert.deepEqual(page.focused.at(-1).options, { preventScroll: true });
  // the city follows the page's clock
  page.button('Forward 30 turns').dispatch('click');
  assert.match(head.textContent, /Turn 430 · Day 355/);
  // a department's selection names it as the city shows it
  const hub = page.detail.byClass('pf-department').find((b) => b.textContent === 'Data hub');
  hub.dispatch('click');
  assert.equal(page.host.byClass('pd-where')[0].textContent, 'Department Data hub selected.');
  const hq = page.detail.byClass('pf-department').find((b) => b.textContent === 'HQ');
  assert.ok(hq, 'the town labels the sponsor building HQ');
  hq.dispatch('click');
  assert.equal(page.host.byClass('pd-where')[0].textContent, 'Department HQ selected.', 'the line uses the label the city shows');
  back.dispatch('click');
  assert.equal(page.detail.byClass('pf-screen').length, 0);
  assert.equal(page.detail.hidden, true);
  assert.ok(!page.world.hidden);
  assert.equal(page.layer.disabled, false);
  assert.equal(page.doc.activeElement, page.town('Cinderfell'), 'focus returns to the town just left, not to what had focus before');
  assert.deepEqual(page.focused.at(-1).options, { preventScroll: true }, 'without scrolling the clipped map');
  // a second Back does nothing; another town opens its own city
  back.dispatch('click');
  page.town('Bramblewick').dispatch('click');
  assert.match(page.detail.byClass('pf-head')[0].textContent, /Bramblewick · Oncology/);
  assert.equal(page.doc.forbidden.length, 0);
});

test('focus scrolling the map ocean is put back at the origin', async () => {
  const page = await startPage();
  const ocean = page.world.byClass('pf-ocean')[0];
  ocean.scrollTop = 285;
  ocean.scrollLeft = 12;
  page.world.dispatch('scroll', { target: ocean });
  assert.deepEqual([ocean.scrollTop, ocean.scrollLeft], [0, 0]);
  const other = page.world.byClass('pf-board')[0];
  other.scrollTop = 5;
  page.world.dispatch('scroll', { target: other });
  assert.equal(other.scrollTop, 5, 'only the ocean is held');
});

test('the layer picker sets the map layer and stays in step with the map own picker', async () => {
  const page = await startPage();
  const map = page.world.byClass('pf-map')[0];
  for (const id of ['enrollment', 'monitoring', 'safety', 'deviations', '']) {
    page.layer.value = id;
    page.layer.dispatch('change');
    assert.equal(map.getAttribute('data-layer'), id);
  }
  const own = page.world.byClass('pf-layer')[0];
  own.value = 'safety';
  own.dispatch('change');
  page.world.dispatch('change', { target: own }); // the change bubbles to the world in a browser
  assert.equal(map.getAttribute('data-layer'), 'safety');
  assert.equal(page.layer.value, 'safety');
});
