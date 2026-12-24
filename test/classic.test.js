// The classic view: its pure parts (layout, projection, lit buildings, hit
// test) and its mount contract, with a stand-in document and a recording canvas.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkView, checkHandle, checkSelect } from '../core/contract.js';
import { createReplay } from '../core/replay.js';
import { createStage } from '../core/stage.js';
import * as classic from '../views/classic/index.js';
import { vansFor, VAN_DAYS } from '../views/classic/index.js';
import {
  GRID,
  RING,
  CAMPUS,
  CITY_COLORS,
  ROOF_COLORS,
  layoutCity,
  projection,
  perFloorFor,
  siteHeight,
  peakEnrolled,
  fitPerFloor,
  pathPoint,
  campusLit,
  litBuildings,
  studyFacts,
  sendersByDay,
  campusFor,
  cityScene,
  hitTest,
} from '../views/classic/city.js';
import { paintCity } from '../views/classic/draw.js';
import { VIEWS } from '../views/index.js';
import { tinyStudy } from './fixtures/tiny-study.js';
import { createFakeDocument } from './helpers/fake-dom.js';

const W = 960;
const H = 600;
const proj = projection(W, H);

// --- helpers ------------------------------------------------------------------

/** A 2D context that records every call and property set, enough for the city. */
function recordingContext() {
  const log = [];
  const ctx = {
    log,
    measureText: (text) => ({ width: String(text).length * 8 }),
  };
  for (const name of ['beginPath', 'moveTo', 'lineTo', 'closePath', 'fill', 'stroke', 'fillRect', 'arc', 'fillText', 'setTransform', 'clearRect']) {
    ctx[name] = (...args) => log.push([name, ...args]);
  }
  return new Proxy(ctx, {
    set(target, prop, value) {
      target.log.push(['set', prop, value]);
      target[prop] = value;
      return true;
    },
  });
}

/** A fake document whose canvases have a recording context, and a window with a manual frame clock. */
function makeDoc({ frames = true } = {}) {
  const doc = createFakeDocument();
  const make = doc.createElement.bind(doc);
  doc.createElement = (tag) => {
    const el = make(tag);
    if (tag === 'canvas') {
      const ctx = recordingContext();
      el.getContext = (kind) => (kind === '2d' ? ctx : null);
    }
    return el;
  };
  const pending = new Map();
  let next = 1;
  let now = 0;
  doc.defaultView = {
    devicePixelRatio: 1,
    performance: { now: () => now },
  };
  if (frames) {
    doc.defaultView.requestAnimationFrame = (fn) => {
      const id = next++;
      pending.set(id, fn);
      return id;
    };
    doc.defaultView.cancelAnimationFrame = (id) => pending.delete(id);
  }
  return {
    doc,
    pending,
    /** Move the clock on and run the frames that were waiting. */
    advance(ms) {
      now += ms;
      const due = Array.from(pending.entries());
      pending.clear();
      for (const [, fn] of due) fn(now);
    },
  };
}

function sceneFor(study, day, extra = {}) {
  const replay = createReplay(study);
  const layout = layoutCity(study.sites.length);
  return cityScene({
    study,
    state: replay.at(day),
    layout,
    proj,
    campus: campusFor(study.departments),
    perFloor: perFloorFor(study.participants.filter((p) => p.enrollDay != null).length, study.sites.length),
    facts: studyFacts(study),
    ...extra,
  });
}

function canvasOf(host) {
  return host.byTag('canvas')[0];
}

function ctxLog(host) {
  return canvasOf(host).getContext('2d').log;
}

/** A study with n sites, each open from day 0, with no participants. */
function studyWithSites(n) {
  const s = tinyStudy();
  s.sites = Array.from({ length: n }, (_, i) => ({ id: `X${i + 1}`, name: `Site ${i + 1}`, country: 'US', openDay: 0, closeDay: null }));
  s.participants = [];
  s.events = [{ id: 'E001', parent: null, type: 'study', workflow: 'study', day: 0, participant: null, site: null }];
  s.tables = {};
  return s;
}

const inside = ([x, y]) => x >= 0 && x <= W && y >= 0 && y <= H;

/** The fixture with everyone finished and the last study end on the study's last day. */
function closingStudy() {
  const s = tinyStudy();
  Object.assign(s.participants.find((p) => p.id === 'P006'), { endDay: 95, outcome: 'completed' });
  Object.assign(s.participants.find((p) => p.id === 'P007'), { endDay: 120, outcome: 'completed' });
  s.events.push({ id: 'E708', parent: 'E701', type: 'study_end', workflow: 'study_end', day: 120, participant: 'P007', site: 'S01' });
  return s;
}

/** The background and text colors a label was drawn with, from a recorded log. */
function labelColors(log, text) {
  const i = log.findIndex((c) => c[0] === 'fillText' && c[1] === text);
  assert.ok(i >= 0, `label ${text} drawn`);
  const fills = log.slice(0, i).filter((c) => c[0] === 'set' && c[1] === 'fillStyle');
  return { bg: fills[fills.length - 2][2], fg: fills[fills.length - 1][2] };
}

// --- layout and projection ------------------------------------------------------

test('layoutCity is deterministic and gives one distinct slot per site for 1..18 sites', () => {
  for (let n = 1; n <= 18; n++) {
    const a = layoutCity(n);
    const b = layoutCity(n);
    assert.deepEqual(a.spots, b.spots, `n=${n} spots`);
    assert.deepEqual([...a.roads], [...b.roads], `n=${n} roads`);
    assert.deepEqual(a.trees, b.trees, `n=${n} trees`);
    assert.equal(a.spots.length, n);
    assert.equal(new Set(a.spots.map((s) => s.join(','))).size, n, `n=${n} distinct`);
    for (const [x, y] of a.spots) {
      assert.ok(x >= 0 && x < GRID && y >= 0 && y < GRID, `n=${n} slot on the grid`);
      assert.ok(!(x > 5 && x < 12 && y > 5 && y < 12), `n=${n} slot outside the plaza`);
    }
    if (n <= 12) for (const s of a.spots) assert.ok(RING.some((r) => r[0] === s[0] && r[1] === s[1]), 'ring slot');
    // trees stay off roads, slots and the plaza
    for (const [tx, ty] of a.trees) {
      const x = Math.floor(tx);
      const y = Math.floor(ty);
      assert.ok(!a.roads.has(`${x},${y}`), 'tree on a road');
      assert.ok(!a.spots.some((s) => s[0] === x && s[1] === y), 'tree on a site');
      assert.ok(!(x > 5 && x < 12 && y > 5 && y < 12), 'tree on the plaza');
    }
    // every slot is joined to the main road
    for (const [sx, sy] of a.spots) {
      assert.ok(a.roads.has(`${sx},${sy}`), 'road at the slot');
      assert.ok(a.roads.has(`9,${sy}`), 'road to the main street');
    }
  }
});

test('layoutCity keeps the 12-site ring exactly and spreads fewer sites over it', () => {
  assert.deepEqual(layoutCity(12).spots, RING.map((r) => r.slice()));
  assert.deepEqual(layoutCity(4).spots, [RING[0], RING[3], RING[6], RING[9]].map((r) => r.slice()));
  assert.deepEqual(layoutCity(0).spots, []);
  assert.equal(layoutCity(100).spots.length, 46, 'edge slots run out at 46');
});

test('the projection fits the grid on the 960 x 600 stage', () => {
  assert.ok(Math.abs(proj.tileWidth - 960 / 19) < 1e-9);
  assert.equal(proj.tileHeight, proj.tileWidth / 2);
  for (const corner of [[0, 0], [GRID, 0], [GRID, GRID], [0, GRID]]) {
    assert.ok(inside(proj.P(corner[0], corner[1])), `corner ${corner}`);
  }
  // P is linear in x and y and lifts by z
  const [x0, y0] = proj.P(3, 4);
  const [x1, y1] = proj.P(3, 4, 10);
  assert.equal(x1, x0);
  assert.equal(y1, y0 - 10);
});

test('sites, a building with twice its share of enrollment, and its label stay inside the stage for 1..18 sites', () => {
  const labelHeight = Math.max(13, proj.tileWidth * 0.36);
  // perFloor is at least a quarter of a site's share, so twice the share is at most 9 floors.
  // Sim Study has no cap, and neither does the port: a busier site may rise past the top.
  const tallest = siteHeight(true, 16, 2) * proj.k;
  assert.equal(siteHeight(true, 16, 2), 12 + 9 * 8);
  for (let n = 1; n <= 18; n++) {
    for (const [sx, sy] of layoutCity(n).spots) {
      for (const [dx, dy] of [[0, 0], [1, 0], [1, 1], [0, 1]]) assert.ok(inside(proj.P(sx + dx, sy + dy)), `n=${n} tile corner`);
      const top = proj.P(sx + 0.5, sy + 0.5, tallest + proj.tileWidth * 0.14);
      assert.ok(inside([top[0], top[1] - labelHeight]), `n=${n} label of the tallest building at ${sx},${sy}`);
    }
  }
  for (const b of CAMPUS) {
    const top = proj.P(b.x + b.w / 2, b.y + b.d / 2, b.h * proj.k + proj.tileWidth * 0.62);
    assert.ok(inside(top), `${b.id} top`);
  }
});

test('site height: nothing while closed, floors by enrollment, no cap', () => {
  assert.equal(siteHeight(false, 10, 2), 0);
  assert.equal(siteHeight(true, 0, 2), 20);
  assert.equal(siteHeight(true, 1, 2), 20);
  assert.equal(siteHeight(true, 2, 2), 28);
  assert.equal(siteHeight(true, 5, 2), 36);
  assert.equal(siteHeight(true, 1000, 2), 12 + 501 * 8, 'no cap, as in Sim Study');
  assert.equal(perFloorFor(7, 3), 2);
  assert.equal(perFloorFor(120, 12), 3);
  assert.equal(perFloorFor(0, 0), 2);
});

test('vans run from a site along its row, then down the main road to the hub', () => {
  assert.deepEqual(pathPoint([2, 2], 0), [2.5, 2.5]);
  assert.deepEqual(pathPoint([2, 2], 1), [9.5, 8.5]);
  const mid = pathPoint([2, 2], 0.5);
  assert.equal(mid[1], 2.5, 'still on its row halfway');
  assert.deepEqual(pathPoint([16, 11], 1), [9.5, 8.5]);
  assert.deepEqual(pathPoint([16, 11], 2), [9.5, 8.5], 'u is clamped');
});

// --- what lights up ------------------------------------------------------------

test('buildings light by phase', () => {
  const none = {};
  const all = { cleaning: true, snapshot: true, adverseEvents: true };
  const lit = (phase, facts) => litBuildings(phase, facts).join(' ');
  assert.equal(lit('start-up', all), 'sponsor');
  assert.equal(lit('enrolling', none), 'sponsor hub');
  assert.equal(lit('enrolling', all), 'sponsor hub dm rbqm safety');
  assert.equal(lit('treatment', { adverseEvents: true }), 'sponsor hub safety');
  assert.equal(lit('follow-up', { snapshot: true }), 'sponsor hub rbqm');
  assert.equal(lit('closed', all), 'sponsor hub stats reg');
  assert.equal(lit('closed', none), 'sponsor hub stats reg');
  assert.equal(campusLit('stats', 'treatment', all), false);
  assert.equal(campusLit('unknown', 'start-up'), false);
  assert.equal(campusLit('unknown', 'enrolling'), true);
});

test('studyFacts: data cleaning anywhere in the study, and the first adverse event', () => {
  const s = tinyStudy();
  assert.deepEqual(studyFacts(s), { cleaning: true, adverseEvents: 30 });
  s.events = s.events.filter((e) => e.type !== 'data_query');
  assert.equal(studyFacts(s).cleaning, false);
  s.tables.QUERY = { columns: ['eventid'], rows: [], eventIdColumn: 'eventid' };
  assert.equal(studyFacts(s).cleaning, true, 'a QUERY table is enough, rows or not');
});

test('the fixture lights Data cleaning while running, Safety from day 30, Monitoring from the first snapshot', () => {
  const s = tinyStudy();
  const litOn = (d) => sceneFor(s, d).lit.join(' ');
  assert.equal(litOn(5), 'sponsor');
  // Sim Study's rule for a built study: lit from the first running day, not from the first query
  assert.equal(litOn(10), 'sponsor hub dm');
  assert.equal(litOn(30), 'sponsor hub dm safety');
  assert.equal(litOn(60), 'sponsor hub dm rbqm safety');
});

test('a study that closes on its last day lights Statistics and shows the banner', () => {
  const s = closingStudy();
  assert.equal(sceneFor(s, 119).closed, false);
  const last = sceneFor(s, 120);
  assert.equal(last.closed, true);
  assert.equal(last.lit.join(' '), 'sponsor hub stats reg');
});

test('departments: defaults, renamed by id or key, and filled in order', () => {
  const plain = campusFor(undefined);
  assert.deepEqual(plain.map((b) => b.id), ['headquarters', 'data-hub', 'data-cleaning', 'monitoring', 'safety', 'statistics', 'regulatory']);
  assert.deepEqual(plain.map((b) => b.name), ['Headquarters', 'Data hub', 'Data cleaning', 'Monitoring', 'Safety', 'Statistics', 'Regulatory']);
  const named = campusFor([
    { id: 'safety', name: 'Drug safety' },
    { id: 'hub', name: 'Data centre' },
    { id: 'ops', name: 'Clinical operations' },
    { id: 'ops', name: 'repeated' },
  ]);
  const byKey = Object.fromEntries(named.map((b) => [b.key, b]));
  assert.equal(byKey.safety.name, 'Drug safety');
  assert.equal(byKey.safety.id, 'safety');
  assert.equal(byKey.hub.name, 'Data centre');
  assert.equal(byKey.hub.id, 'hub');
  assert.equal(byKey.sponsor.id, 'ops', 'first free building');
  assert.equal(byKey.sponsor.name, 'Clinical operations');
  assert.equal(byKey.dm.id, 'data-cleaning', 'unclaimed keeps its default');
  assert.equal(new Set(named.map((b) => b.id)).size, 7, 'ids stay unique');
  const many = campusFor(Array.from({ length: 10 }, (_, i) => ({ id: `d${i}` })));
  assert.deepEqual(many.map((b) => b.id), ['d0', 'd1', 'd2', 'd3', 'd4', 'd5', 'd6']);
});

// --- the scene and the hit test ---------------------------------------------------

test('the scene follows the replay: open sites, enrollment and site modes', () => {
  const s = tinyStudy();
  const early = sceneFor(s, 3);
  assert.deepEqual(early.sites.map((x) => x.mode), ['open', 'before', 'before']);
  assert.equal(early.sites[1].label, 'S02 opens day 5');
  assert.equal(early.sites[1].h, 0);
  const mid = sceneFor(s, 60);
  assert.deepEqual(mid.sites.map((x) => x.enrolled), [2, 3, 2]);
  assert.equal(mid.sites[0].label, 'S01 · 2');
  const late = sceneFor(s, 115);
  assert.equal(late.sites[1].mode, 'closed');
  assert.equal(late.sites[1].label, 'S02 closed day 110');
  // the same day always gives the same scene
  assert.deepEqual(sceneFor(s, 60), mid);
});

test('the hit test finds sites first, then department buildings, else nothing', () => {
  const s = tinyStudy();
  const scene = sceneFor(s, 60);
  const tw = proj.tileWidth;
  for (const site of scene.sites) {
    assert.deepEqual(hitTest(scene, site.hit[0], site.hit[1], tw), { kind: 'site', id: site.id });
    assert.deepEqual(hitTest(scene, site.hit[0] + tw * 0.5, site.hit[1], tw), { kind: 'site', id: site.id }, 'within reach');
  }
  for (const b of scene.buildings) {
    const hit = hitTest(scene, b.at[0], b.at[1], tw);
    assert.equal(hit.kind, 'department');
    assert.equal(hit.id, b.id, `${b.id} at its own middle`);
  }
  assert.equal(hitTest(scene, 2, 2, tw), null, 'top-left corner hits nothing');
  assert.equal(hitTest(scene, 958, 598, tw), null, 'bottom-right corner hits nothing');
  // known points: the ring's first slot and the data hub
  const first = proj.P(2.5, 2.5, scene.sites[0].hPx / 2);
  assert.deepEqual(hitTest(scene, first[0], first[1], tw), { kind: 'site', id: 'S01' });
  const hub = proj.P(9, 8.5, (64 * proj.k) / 2);
  assert.deepEqual(hitTest(scene, hub[0], hub[1], tw), { kind: 'department', id: 'data-hub' });
});

test('sendersByDay lists the sites with events on each day, in site order', () => {
  const senders = sendersByDay(tinyStudy());
  assert.equal(senders.length, 121);
  assert.deepEqual(senders[0], ['S01']);
  assert.deepEqual(senders[12], ['S01', 'S03']);
  assert.deepEqual(senders[40], ['S01', 'S02']);
  assert.deepEqual(senders[1], []);
  // an event with no site of its own goes with its participant's site
  const s = tinyStudy();
  s.events.push({ id: 'E990', parent: 'E101', type: 'data_entry', workflow: 'data_entry', day: 2, participant: 'P001', site: null });
  assert.deepEqual(sendersByDay(s)[2], ['S01']);
});

test('vansFor sends a van per sending site for each day passed, up to the last few days', () => {
  const senders = sendersByDay(tinyStudy());
  assert.deepEqual(vansFor(senders, 11, 12), [{ day: 12, site: 'S01' }, { day: 12, site: 'S03' }]);
  assert.deepEqual(vansFor(senders, 12, 13), [], 'no data on day 13');
  assert.deepEqual(vansFor(senders, 12, 11), [], 'not backwards');
  assert.deepEqual(vansFor(senders, 12, 12), [], 'not standing still');
  assert.deepEqual(
    vansFor(senders, 9, 16),
    [{ day: 14, site: 'S01' }, { day: 15, site: 'S02' }, { day: 16, site: 'S01' }],
    `a jump sends only the last ${VAN_DAYS} days`,
  );
  // in the fixture, vans run on most weeks, not only at the two snapshots
  const days = new Set();
  for (let d = 1; d <= 120; d++) for (const v of vansFor(senders, d - 1, d)) days.add(v.day);
  assert.ok(days.size > 25, `${days.size} days with vans`);
});

// --- the mount contract ---------------------------------------------------------------

test('the classic module has the shape of a view and is in the registry', () => {
  assert.deepEqual(checkView(classic), []);
  assert.equal(classic.meta.id, 'classic');
  assert.equal(classic.meta.pixel, false);
  assert.ok(Object.isFrozen(classic.meta));
  assert.ok(VIEWS.some((v) => v.view === classic));
  for (const v of VIEWS) assert.deepEqual(checkView(v.view), [], v.view.meta.id);
});

test('mount returns a handle, draws, and destroy removes everything', () => {
  const { doc } = makeDoc();
  const host = doc.createElement('div');
  const handle = classic.mount(host, tinyStudy(), { reducedMotion: true });
  assert.deepEqual(checkHandle(handle), []);
  assert.equal(host.childNodes.length, 1, 'one frame from the stage');
  assert.ok(ctxLog(host).some((c) => c[0] === 'fillText'), 'labels drawn');
  assert.ok(host.byClass('sm-classic-key').length === 3 + 7, 'a key per site and department');
  handle.destroy();
  assert.equal(host.childNodes.length, 0);
  handle.destroy(); // twice is fine
  handle.setDay(10); // after destroy: nothing happens
  handle.follow('P001');
  assert.deepEqual(doc.forbidden, []);
});

test('two mounts on one page are independent', () => {
  const { doc } = makeDoc();
  const a = doc.createElement('div');
  const b = doc.createElement('div');
  const ha = classic.mount(a, tinyStudy(), { reducedMotion: true });
  const hb = classic.mount(b, tinyStudy(), { reducedMotion: true });
  ha.setDay(60);
  const before = ctxLog(b).length;
  ha.setDay(70);
  assert.equal(ctxLog(b).length, before, 'b is not redrawn by a');
  ha.destroy();
  assert.equal(a.childNodes.length, 0);
  assert.equal(b.childNodes.length, 1);
  hb.destroy();
});

test('setDay draws the same picture whatever the order of days', () => {
  const draws = (days) => {
    const { doc } = makeDoc();
    const host = doc.createElement('div');
    const handle = classic.mount(host, tinyStudy(), { reducedMotion: true });
    for (const d of days) handle.setDay(d);
    const log = ctxLog(host);
    log.length = 0;
    handle.setDay(days[days.length - 1]);
    const out = log.slice();
    handle.destroy();
    return out;
  };
  const straight = draws([60]);
  assert.deepEqual(draws([0, 30, 60]), straight);
  assert.deepEqual(draws([120, 5, 60]), straight);
  assert.notDeepEqual(draws([5]), straight);
});

test('clicks send select for a site or a department; host calls send nothing', () => {
  const { doc } = makeDoc();
  const host = doc.createElement('div');
  const study = tinyStudy();
  const handle = classic.mount(host, study, { reducedMotion: true });
  // the stage root sits at 0,0 and is shown at half size
  const root = host.byClass('sm-stage')[0];
  root.rect = { left: 0, top: 0, width: W / 2, height: H / 2 };
  const got = [];
  const off = handle.on('select', (p) => got.push(p));
  handle.setDay(60);
  handle.follow('P003');
  assert.equal(got.length, 0, 'setDay and follow send nothing');

  const scene = sceneFor(study, 60);
  const click = (x, y) => canvasOf(host).dispatch('click', { clientX: x / 2, clientY: y / 2 });
  const s2 = scene.sites.find((s) => s.id === 'S02');
  click(s2.hit[0], s2.hit[1]);
  const hub = scene.buildings.find((b) => b.id === 'data-hub');
  click(hub.at[0], hub.at[1]);
  click(4, 4); // nothing there
  assert.deepEqual(got, [
    { kind: 'site', id: 'S02' },
    { kind: 'department', id: 'data-hub' },
  ]);
  for (const p of got) assert.deepEqual(checkSelect(p), []);

  // the keyboard buttons send the same
  host.byClass('sm-classic-key')[0].dispatch('click');
  assert.deepEqual(got[2], { kind: 'site', id: 'S01' });

  off();
  click(s2.hit[0], s2.hit[1]);
  assert.equal(got.length, 3, 'off() stops delivery');
  handle.destroy();
});

test('follow outlines the participant\'s site', () => {
  const { doc } = makeDoc();
  const host = doc.createElement('div');
  const handle = classic.mount(host, tinyStudy(), { reducedMotion: true });
  const pressed = () =>
    host
      .byClass('sm-classic-key')
      .filter((b) => b.getAttribute('aria-pressed') === 'true')
      .map((b) => b.textContent);
  assert.deepEqual(pressed(), []);
  handle.follow('P005');
  assert.equal(pressed().length, 1);
  assert.match(pressed()[0], /^Site Charlie/);
  handle.follow(null);
  assert.deepEqual(pressed(), []);
  handle.follow('nobody');
  assert.deepEqual(pressed(), []);
  handle.destroy();
});

test('the hub light blinks while the hub is lit, and destroy stops the frames', () => {
  const { doc, pending, advance } = makeDoc();
  const host = doc.createElement('div');
  const handle = classic.mount(host, tinyStudy(), { reducedMotion: true });
  assert.equal(pending.size, 0, 'day 0: the hub is dark, nothing moves');
  handle.setDay(30);
  assert.equal(pending.size, 1, 'hub lit: frames run, reduced motion or not');
  const log = ctxLog(host);
  const lightDrawn = () => log.some((c) => c[0] === 'arc');
  log.length = 0;
  advance(250); // t = 250: the light is still off, nothing to repaint
  assert.equal(log.length, 0);
  assert.equal(pending.size, 1);
  advance(300); // t = 550: the light turns on
  assert.ok(lightDrawn(), 'light on in the second half of the second');
  log.length = 0;
  advance(500); // t = 1050: off again
  assert.ok(log.length > 0 && !lightDrawn(), 'light off');
  handle.destroy();
  assert.equal(pending.size, 0, 'destroy cancels the frame');
  advance(500);
  assert.equal(log.length > 0 && lightDrawn(), false, 'nothing drawn after destroy');
});

test('vans run from the sites that sent data, never with reduced motion', () => {
  const vanRepaints = (reducedMotion) => {
    const { doc, advance } = makeDoc();
    const host = doc.createElement('div');
    const handle = classic.mount(host, tinyStudy(), { reducedMotion });
    handle.setDay(11);
    advance(2000); // t = 2000: settle; light off (2000 / 500 is even)
    const log = ctxLog(host);
    log.length = 0;
    handle.setDay(12); // S01 and S03 send data on day 12
    log.length = 0;
    advance(100); // t = 2100: light still off, so only moving vans repaint
    const moving = log.length > 0;
    log.length = 0;
    advance(1100); // t = 3200: arrived (one last paint without them)
    log.length = 0;
    advance(100); // t = 3300: light off, nothing moves
    const after = log.length;
    handle.destroy();
    return { moving, after };
  };
  assert.deepEqual(vanRepaints(false), { moving: true, after: 0 });
  assert.deepEqual(vanRepaints(true), { moving: false, after: 0 });
  {
    const { doc } = makeDoc({ frames: false });
    const host = doc.createElement('div');
    const handle = classic.mount(host, tinyStudy(), { reducedMotion: false });
    handle.setDay(60); // no frame clock: no vans, no blinking, no error
    assert.ok(ctxLog(host).some((c) => c[0] === 'arc'), 'light steady on');
    handle.destroy();
  }
});

test('the end-of-study banner shows once the study is closed', () => {
  const banners = (options, day) => {
    const { doc } = makeDoc();
    const host = doc.createElement('div');
    const handle = classic.mount(host, closingStudy(), { reducedMotion: true, ...options });
    handle.setDay(day);
    const texts = ctxLog(host).filter((c) => c[0] === 'fillText').map((c) => c[1]);
    handle.destroy();
    return texts.filter((t) => /SUBMIT|LOCKED/.test(t));
  };
  assert.deepEqual(banners({}, 119), []);
  assert.deepEqual(banners({}, 120), ['READY TO SUBMIT']);
  assert.deepEqual(banners({ banner: 'LOCKED AND ANALYZED' }, 120), ['LOCKED AND ANALYZED']);
  assert.deepEqual(banners({ banner: '' }, 120), []);
});

test('a picked lot keeps its label colors; the outline shows the pick', () => {
  const s = tinyStudy();
  const layout = layoutCity(s.sites.length);
  const draw = (site) => {
    const ctx = recordingContext();
    paintCity(ctx, sceneFor(s, 3, { site }), proj, layout);
    return labelColors(ctx.log, 'S02 opens day 5');
  };
  const plain = draw(null);
  assert.deepEqual(draw('S02'), plain);
  assert.equal(plain.bg, CITY_COLORS.labelLot);
  assert.equal(plain.fg, CITY_COLORS.labelText);
});

test('a department click leaves a picked site outlined; empty ground clears both', () => {
  const { doc } = makeDoc();
  const host = doc.createElement('div');
  const study = tinyStudy();
  const handle = classic.mount(host, study, { reducedMotion: true, day: 60 });
  const root = host.byClass('sm-stage')[0];
  root.rect = { left: 0, top: 0, width: W, height: H };
  const scene = sceneFor(study, 60);
  const click = (x, y) => canvasOf(host).dispatch('click', { clientX: x, clientY: y });
  const pressed = () =>
    host
      .byClass('sm-classic-key')
      .filter((b) => b.getAttribute('aria-pressed') === 'true')
      .map((b) => b.textContent.split(/[:(]/)[0].trim());
  const s2 = scene.sites.find((x) => x.id === 'S02');
  click(s2.hit[0], s2.hit[1]);
  const hub = scene.buildings.find((b) => b.id === 'data-hub');
  click(hub.at[0], hub.at[1]);
  assert.deepEqual(pressed(), ['Site Bravo', 'Data hub']);
  click(4, 4);
  assert.deepEqual(pressed(), []);
  handle.destroy();
});

test('a stage given in options must sit inside el', () => {
  const { doc } = makeDoc();
  const host = doc.createElement('div');
  const elsewhere = doc.createElement('div');
  const stage = createStage(elsewhere, { pixel: false });
  assert.throws(() => classic.mount(host, tinyStudy(), { stage }), /must sit inside el/);
  assert.equal(stage.root.byClass('sm-classic-keys').length, 0, 'nothing added to it');
  stage.destroy();
});

test('mount draws on a stage it is given and leaves that stage in place', () => {
  const { doc } = makeDoc();
  const host = doc.createElement('div');
  const stage = createStage(host, { pixel: false });
  const handle = classic.mount(host, tinyStudy(), { stage, reducedMotion: true });
  assert.equal(host.childNodes.length, 1, 'no second frame');
  assert.equal(stage.root.byClass('sm-classic-keys').length, 1);
  handle.destroy();
  assert.equal(host.childNodes.length, 1, 'the stage stays');
  assert.equal(stage.root.byClass('sm-classic-keys').length, 0, 'the keys go');
  assert.ok(ctxLog(host).some((c) => c[0] === 'clearRect'), 'the canvas is cleared');
  stage.destroy();
});

test('mount works for 1..18 sites and refuses a study that is not valid', () => {
  for (let n = 1; n <= 18; n++) {
    const { doc } = makeDoc();
    const host = doc.createElement('div');
    const handle = classic.mount(host, studyWithSites(n), { reducedMotion: true });
    handle.setDay(0);
    // every drawn point is on the stage
    for (const c of ctxLog(host)) {
      if (c[0] === 'moveTo' || c[0] === 'lineTo') assert.ok(inside([c[1], c[2]]), `n=${n} ${c[0]} ${c[1]},${c[2]}`);
    }
    handle.destroy();
  }
  const { doc } = makeDoc();
  const bad = tinyStudy();
  bad.meta.endDay = -1;
  assert.throws(() => classic.mount(doc.createElement('div'), bad), TypeError);
  assert.throws(() => classic.mount(null, tinyStudy()), TypeError);
});

// --- site flags on the roofs ------------------------------------------------------

/** The fixture with made-up flags: S01 green from day 20, red from 60, no result from 100; S02 amber from 10; S03 has none. */
function flaggedStudy() {
  const s = tinyStudy();
  s.sites[0].flags = [{ day: 20, flag: 'green' }, { day: 60, flag: 'red' }, { day: 100, flag: null }];
  s.sites[1].flags = [{ day: 10, flag: 'amber' }];
  return s;
}

test('the roof colors are Sim Study\'s, and a site with no flag keeps the neutral roof', () => {
  assert.deepEqual({ ...ROOF_COLORS }, { green: '#4fae49', amber: '#e0a526', red: '#d2443a' });
  assert.equal(CITY_COLORS.siteRoof, '#cfcfcf');
  const roofs = (study, day) => sceneFor(study, day).sites.map((x) => [x.flag, x.roof]);
  // a study with no flags draws as before: every roof neutral
  for (const day of [0, 60, 119]) {
    assert.deepEqual(roofs(tinyStudy(), day), [[null, '#cfcfcf'], [null, '#cfcfcf'], [null, '#cfcfcf']]);
  }
});

test('a site\'s roof follows the day shown: gray before its first flag, then its color, and the past comes back', () => {
  const s = flaggedStudy();
  const roof = (day, i) => sceneFor(s, day).sites[i].roof;
  assert.equal(roof(15, 0), '#cfcfcf'); // S01 is open, with no review yet
  assert.equal(roof(30, 0), '#4fae49');
  assert.equal(roof(60, 0), '#d2443a');
  assert.equal(roof(105, 0), '#cfcfcf'); // a review with no result
  assert.equal(roof(30, 1), '#e0a526');
  assert.equal(roof(30, 2), '#cfcfcf');
  // going back in time shows the earlier color, whatever days came before
  const seen = [105, 60, 30, 15].map((d) => roof(d, 0));
  assert.deepEqual(seen, ['#cfcfcf', '#d2443a', '#4fae49', '#cfcfcf']);
});

test('the roof is painted in the flag color, and in no flag color without a flag', () => {
  const flagColors = new Set(Object.values(ROOF_COLORS));
  const fills = (study, day) => {
    const ctx = recordingContext();
    paintCity(ctx, sceneFor(study, day), proj, layoutCity(study.sites.length));
    return ctx.log.filter((c) => c[0] === 'set' && c[1] === 'fillStyle').map((c) => c[2]);
  };
  const s = flaggedStudy();
  const at60 = fills(s, 60); // S01 red, S02 amber, S03 still a lot
  assert.ok(at60.includes('#d2443a'));
  assert.ok(at60.includes('#e0a526'));
  assert.ok(!at60.includes('#4fae49'));
  assert.ok(fills(s, 30).includes('#4fae49'));
  assert.ok(!fills(s, 105).includes('#d2443a'));
  // no flags: none of the three colors is used anywhere
  for (const day of [0, 60, 119]) assert.ok(!fills(tinyStudy(), day).some((c) => flagColors.has(c)), `day ${day}`);
});

test('the flag is also said in words: the site keys and the status line', () => {
  const { doc } = makeDoc();
  const host = doc.createElement('div');
  const handle = classic.mount(host, flaggedStudy(), { reducedMotion: true });
  const keyText = (i) => host.byClass('sm-classic-key')[i].textContent;
  const status = () => host.byClass('sm-classic-status')[0].textContent;
  handle.setDay(60);
  assert.match(keyText(0), /^Site Alpha: \d+ enrolled, red flag$/);
  assert.match(keyText(1), /, amber flag$/);
  assert.match(keyText(2), /^Site Charlie: \d+ enrolled$/); // no flag, no words
  assert.match(status(), /Site flags: 1 red, 1 amber\./);
  handle.setDay(30);
  assert.match(keyText(0), /, green flag$/);
  assert.match(status(), /Site flags: 1 amber, 1 green\./);
  handle.setDay(5); // nothing flagged yet
  assert.doesNotMatch(keyText(0), /flag/);
  assert.doesNotMatch(status(), /Site flags/);
  handle.destroy();
  // a study with no flags says nothing about them
  const plain = doc.createElement('div');
  const h2 = classic.mount(plain, tinyStudy(), { reducedMotion: true });
  h2.setDay(60);
  assert.doesNotMatch(plain.byClass('sm-classic-status')[0].textContent, /flag/);
  assert.ok(plain.byClass('sm-classic-key').slice(0, 3).every((k) => !/flag/.test(k.textContent)));
  h2.destroy();
});

test('a study with malformed flags is refused by mount', () => {
  const { doc } = makeDoc();
  const s = tinyStudy();
  s.sites[0].flags = [{ day: 5, flag: 'purple' }];
  assert.throws(() => classic.mount(doc.createElement('div'), s, { reducedMotion: true }));
});

// --- a site that enrolls far more than its share ---------------------------------

/** A study of `n` sites in which the first site enrolls `big` participants and every other site `each`. */
function lopsidedStudy(n, big, each) {
  const sites = Array.from({ length: n }, (_, i) => ({ id: `S${i}` }));
  const participants = [];
  sites.forEach((s, i) => {
    for (let j = 0; j < (i === 0 ? big : each); j++) participants.push({ site: s.id, enrollDay: j });
  });
  participants.push({ site: 'S1', enrollDay: null }); // screened, never enrolled
  return { sites, participants };
}

/** The label of the tallest building at its peak, per site: where its top edge lands on the stage. */
function topEdges(study, perFloor) {
  const labelHeight = Math.max(13, proj.tileWidth * 0.36);
  const { spots } = layoutCity(study.sites.length);
  return peakEnrolled(study).map((peak, i) => {
    const [, y] = proj.P(spots[i][0] + 0.5, spots[i][1] + 0.5, siteHeight(true, peak, perFloor) * proj.k + proj.tileWidth * 0.14);
    return y - labelHeight;
  });
}

test('peakEnrolled counts the enrolled participants of each site, in site order', () => {
  assert.deepEqual(peakEnrolled(lopsidedStudy(3, 7, 2)), [7, 2, 2]);
  assert.deepEqual(peakEnrolled({ sites: [{ id: 'A' }], participants: [] }), [0]);
});

test('a site with far more than its share stays whole on the stage (the roof and label are not cut off)', () => {
  for (const n of [1, 2, 5, 12, 18, 46]) {
    for (const big of [30, 95, 400]) {
      const study = lopsidedStudy(n, big, 1);
      const target = study.participants.filter((p) => p.enrollDay != null).length;
      const base = perFloorFor(target, n);
      const spots = layoutCity(n).spots;
      const fitted = fitPerFloor(base, peakEnrolled(study), spots, proj);
      assert.ok(fitted >= base, 'only ever raises perFloor');
      for (const y of topEdges(study, fitted)) assert.ok(y >= 0, `n=${n} big=${big} top edge ${y}`);
    }
  }
  // the fault itself: without the fit, 95 of 106 at one of 12 sites rises out of the picture
  const study = lopsidedStudy(12, 95, 1);
  assert.ok(Math.min(...topEdges(study, perFloorFor(106, 12))) < 0);
});

test('studies whose buildings already fit keep perFloor as it was', () => {
  for (const n of [1, 3, 12, 18]) {
    const study = lopsidedStudy(n, 4, 4); // everyone at their share
    const target = study.participants.filter((p) => p.enrollDay != null).length;
    const base = perFloorFor(target, n);
    assert.equal(fitPerFloor(base, peakEnrolled(study), layoutCity(n).spots, proj), base, `n=${n}`);
  }
  // twice the share, the case the layout test above is written for
  assert.equal(fitPerFloor(2, [16, 8, 8], layoutCity(3).spots, proj), 2);
  assert.equal(fitPerFloor(2, [], [], proj), 2);
});

test('the tiny study is left as it was', () => {
  const study = tinyStudy();
  const target = study.participants.filter((p) => p.enrollDay != null).length;
  const base = perFloorFor(target, study.sites.length);
  assert.equal(fitPerFloor(base, peakEnrolled(study), layoutCity(study.sites.length).spots, proj), base);
});

test('mounted on a study with one very busy site, nothing is drawn above the top of the stage', () => {
  const study = tinyStudy();
  study.sites = Array.from({ length: 12 }, (_, i) => ({ id: `B${i + 1}`, name: `Site ${i + 1}`, country: 'US', openDay: 0, closeDay: null }));
  study.participants = Array.from({ length: 95 }, (_, i) => ({ id: `Q${i}`, site: 'B1', screenDay: 0, enrollDay: 1, randDay: 1, arm: 'A', endDay: null, outcome: 'ongoing' }));
  study.events = [{ id: 'E001', parent: null, type: 'study', workflow: 'study', day: 0, participant: null, site: null }];
  study.tables = {};
  const { doc } = makeDoc();
  const host = doc.createElement('div');
  const handle = classic.mount(host, study, { reducedMotion: true });
  handle.setDay(30);
  const log = ctxLog(host);
  const text = log.filter((c) => c[0] === 'fillText' && /^B1 /.test(c[1]));
  assert.ok(text.length > 0, 'the busy site has its label');
  for (const c of log) {
    if (c[0] === 'moveTo' || c[0] === 'lineTo' || c[0] === 'fillRect') assert.ok(c[2] >= 0, `${c[0]} at y ${c[2]}`);
    if (c[0] === 'fillText') assert.ok(c[3] >= 0, `text at y ${c[3]}`);
  }
  handle.destroy();
});
