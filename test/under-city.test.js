// The "under the city" view: its pure parts (layout, stations, rows by day,
// the scene for a day, cartridge paths, hit test, cards) and its mount
// contract, on the fixture and on the vendored datasim study, with a stand-in
// document and a recording canvas.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { checkView, checkHandle, checkSelect } from '../core/contract.js';
import { createReplay } from '../core/replay.js';
import { createStage } from '../core/stage.js';
import { tableColor, statusColor, laneColor } from '../core/palette.js';
import { fromDatasimPrebuilt } from '../adapter/datasim.js';
import * as under from '../views/under-city/index.js';
import { MAX_CARTS, MAX_MINE_CARTS, MAX_STEP_DAYS, cartsToSend, fairOrder, paceFactor, walk } from '../views/under-city/index.js';
import {
  WORLD,
  FINAL_OUTCOMES,
  hash01,
  stationKey,
  stationsOfEvents,
  tankLabel,
  tableOrder,
  layoutTanks,
  layoutStations,
  layoutSites,
  layoutAreas,
  buildWorld,
  tankLevel,
  sceneAt,
  rowsEntering,
  cartPath,
  pointAt,
  pipesOf,
  hitTest,
  departmentFor,
  selectFor,
  latestRow,
  stationKey as keyOf,
  countUpTo,
} from '../views/under-city/world.js';
import { cardModel, cardNodes } from '../views/under-city/cards.js';
import { VIEWS } from '../views/index.js';
import { tinyStudy } from './fixtures/tiny-study.js';
import { createFakeDocument } from './helpers/fake-dom.js';

const prebuilt = JSON.parse(readFileSync(fileURLToPath(new URL('../vendor/datasim/0.1.0/prebuilt.json', import.meta.url)), 'utf8'));
const datasim = fromDatasimPrebuilt(prebuilt);
const datasimWorld = buildWorld(datasim);
const datasimReplay = createReplay(datasim);

// --- helpers ------------------------------------------------------------------

/** A 2D context that records every call and property set. */
function recordingContext() {
  const log = [];
  const ctx = { log };
  for (const name of ['fillRect', 'strokeRect', 'clearRect', 'drawImage', 'setTransform']) {
    ctx[name] = (...args) => log.push([name, ...args.map((a) => (a && typeof a === 'object' ? 'image' : a))]);
  }
  return new Proxy(ctx, {
    set(target, prop, value) {
      target.log.push(['set', prop, value]);
      target[prop] = value;
      return true;
    },
  });
}

/** A fake document whose canvases record, and a window with a manual frame clock. */
function makeDoc({ frames = true } = {}) {
  const doc = createFakeDocument();
  const make = doc.createElement.bind(doc);
  const canvases = [];
  doc.createElement = (tag) => {
    const el = make(tag);
    if (tag === 'canvas') {
      const ctx = recordingContext();
      el.getContext = (kind) => (kind === '2d' ? ctx : null);
      canvases.push(el);
    }
    return el;
  };
  const pending = new Map();
  let next = 1;
  let now = 0;
  doc.defaultView = { devicePixelRatio: 1 };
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
    canvases,
    /** Move the clock on and run the frames that were waiting. */
    advance,
    /** Run frames until none is asked for (or a limit). Returns how many ran. */
    settle(ms = 50, limit = 2000) {
      let n = 0;
      while (pending.size > 0 && n < limit) {
        advance(ms);
        n += 1;
      }
      return n;
    },
  };
  function advance(ms) {
    now += ms;
    const due = Array.from(pending.values());
    pending.clear();
    for (const fn of due) fn(now);
  }
}

/** The stage canvas (the one inside the host) and its log. */
function stageCanvas(host) {
  return host.byTag('canvas')[0];
}
function ctxLog(host) {
  return stageCanvas(host).getContext('2d').log;
}

/** Mount on a fresh host; the stage root is shown at 2x, at 0,0, so a client pixel is half a world pixel. */
function mounted(study, options = {}, docOptions = {}) {
  const env = makeDoc(docOptions);
  const host = env.doc.createElement('div');
  const handle = under.mount(host, study, { reducedMotion: true, ...options });
  const root = host.byClass('sm-stage')[0];
  root.rect = { left: 0, top: 0, width: 960, height: 600 };
  const click = (x, y) => stageCanvas(host).dispatch('click', { clientX: x * 2, clientY: y * 2 });
  const move = (x, y) => stageCanvas(host).dispatch('mousemove', { clientX: x * 2, clientY: y * 2 });
  return { ...env, host, handle, root, click, move };
}

const card = (host) => host.byClass('sm-under-card')[0];
const cardShown = (host) => !card(host).hasAttribute('hidden');

// --- layout ---------------------------------------------------------------------------

test('the 23 datasim tanks fit inside 480 px, about 20 px apart, without overlapping', () => {
  const tanks = datasimWorld.tanks;
  assert.equal(tanks.length, 23);
  assert.equal(Object.keys(datasim.tables).length, 23);
  for (let i = 0; i < tanks.length; i++) {
    const t = tanks[i];
    assert.ok(t.x >= 0 && t.x + t.w <= WORLD.width, `${t.table} inside`);
    assert.ok(t.w >= 14 && t.w <= 27, `${t.table} width ${t.w}`);
    if (i > 0) assert.ok(tanks[i - 1].x + tanks[i - 1].w < t.x, `${t.table} clear of the one before`);
  }
  const pitch = (tanks[22].x - tanks[0].x) / 22;
  assert.ok(pitch > 19 && pitch < 22, `pitch ${pitch}`);
  for (let n = 1; n <= 40; n++) {
    const list = layoutTanks(Array.from({ length: n }, (_, i) => `T${i}`));
    assert.equal(list.length, n);
    for (const t of list) assert.ok(t.x >= 0 && t.x + t.w <= WORLD.width && t.w >= 3, `n=${n}`);
  }
  assert.deepEqual(layoutTanks([]), []);
});

test('tanks are labeled by table name, shortened when long, in the palette order', () => {
  assert.equal(tankLabel('Raw_AE'), 'AE');
  assert.equal(tankLabel('Raw_OverallResponse'), 'OverallResp.');
  assert.equal(tankLabel('Raw_Randomization'), 'Randomizati.');
  assert.equal(tankLabel('SUBJ'), 'SUBJ');
  assert.equal(tankLabel('Raw_'), 'Raw_');
  for (const t of datasimWorld.tanks) assert.ok(t.label.length <= 12, t.label);
  assert.deepEqual(datasimWorld.tanks.slice(0, 4).map((t) => t.table), ['Raw_STUDY', 'Raw_SITE', 'Raw_SUBJ', 'Raw_IE']);
  assert.deepEqual(tableOrder(['zeta', 'Raw_AE', 'LB', 'SUBJ', 'alpha']), ['SUBJ', 'LB', 'Raw_AE', 'alpha', 'zeta']);
});

test('stations follow datasim workflows: leaf workflows go to the station that called them', () => {
  const of = stationsOfEvents(datasim);
  const byType = new Map();
  for (const e of datasim.events) {
    const k = of.get(e.id);
    if (!byType.has(e.type)) byType.set(e.type, new Set());
    byType.get(e.type).add(k);
  }
  const one = (type) => Array.from(byType.get(type)).join(' ');
  assert.equal(one('lab'), 'lab_panel');
  assert.equal(one('conmed'), 'adverse_event');
  assert.equal(one('datachg'), 'data_entry');
  assert.equal(one('ie'), 'participant');
  assert.equal(one('randomization'), 'enrollment');
  assert.equal(one('pk'), 'visit');
  assert.equal(one('consent'), 'study_end');
  assert.equal(one('entry'), 'data_entry');
  assert.equal(one('query'), 'data_query');
  assert.deepEqual(Array.from(datasimWorld.stations.keys()).sort(), [
    'adverse_event', 'data_entry', 'data_query', 'death', 'enrollment', 'lab_panel', 'participant', 'site', 'study', 'study_end', 'treatment_end', 'visit',
  ]);
  assert.equal(stationKey('ae'), 'adverse_event');
  assert.equal(stationKey('visit'), 'visit');
  assert.equal(stationKey('toString'), 'toString', 'no inherited names');
  // the fixture has no leaf workflows: every event is at its own type's station
  const fx = tinyStudy();
  const fxOf = stationsOfEvents(fx);
  for (const e of fx.events) assert.equal(fxOf.get(e.id), e.type);
});

test('stations sit in their zones, inside the world and clear of each other', () => {
  for (const world of [datasimWorld, buildWorld(tinyStudy())]) {
    const list = Array.from(world.stations.values());
    for (const s of list) {
      assert.ok(s.x >= 0 && s.x + s.w <= WORLD.width, s.id);
      if (s.zone === 'lab') assert.equal(s.cx, world.lab.door);
      if (s.zone === 'data') assert.ok(s.x > WORLD.drain, `${s.id} right of the drain`);
      if (s.zone === 'upper') assert.ok(s.x + s.w < world.lab.x, `${s.id} left of the lab`);
    }
    const sorted = list.slice().sort((a, b) => a.x - b.x);
    for (let i = 1; i < sorted.length; i++) assert.ok(sorted[i - 1].x + sorted[i - 1].w <= sorted[i].x, `${sorted[i].id} clear`);
  }
  assert.ok(buildWorld(tinyStudy()).stations.has('snapshot'), 'the fixture has snapshots');
  assert.ok(!datasimWorld.stations.has('snapshot'), 'datasim has none');
  const many = layoutStations(Array.from({ length: 30 }, (_, i) => `type${i}`));
  for (const s of many.values()) assert.ok(s.x >= 0 && s.x + s.w <= 262 && s.w >= 4);
});

test('sites, the park and the buildings fit on the street; heights never change', () => {
  for (let n = 1; n <= 30; n++) {
    const sites = layoutSites(Array.from({ length: n }, (_, i) => ({ id: `X${i}` })));
    for (const s of sites) {
      assert.ok(s.x >= 44 && s.x + s.w <= 262, `n=${n} ${s.id}`);
      assert.ok(s.top >= 32 && s.top <= 54);
      assert.ok(s.cols >= 1);
    }
    assert.deepEqual(layoutSites(Array.from({ length: n }, (_, i) => ({ id: `X${i}` }))), sites);
  }
  const areas = layoutAreas();
  assert.deepEqual(areas.map((a) => a.outcome), FINAL_OUTCOMES);
  for (const a of areas) assert.ok(a.x >= 358 && a.x + a.w <= WORLD.width);
  assert.equal(hash01('x'), hash01('x'));
  assert.ok(hash01('x') >= 0 && hash01('x') < 1);
});

// --- rows, scene and paths ----------------------------------------------------------

test('rows enter on the day the replay counts them, table by table', () => {
  for (const study of [tinyStudy(), datasim]) {
    const world = study === datasim ? datasimWorld : buildWorld(study);
    const replay = study === datasim ? datasimReplay : createReplay(study);
    const sum = {};
    for (let d = 0; d <= replay.lastDay; d++) {
      for (const e of rowsEntering(world, d)) sum[e.table] = (sum[e.table] || 0) + 1;
      if (d % 7 === 0 || d === replay.lastDay) {
        const counts = replay.at(d).counts;
        for (const t of Object.keys(counts)) assert.equal(sum[t] || 0, counts[t], `${t} on day ${d}`);
      }
    }
  }
  assert.deepEqual(rowsEntering(datasimWorld, -1), []);
});

test('the scene for a day does not depend on the days before it', () => {
  const study = tinyStudy();
  const world = buildWorld(study);
  const replay = createReplay(study);
  const direct = sceneAt(world, replay.at(60));
  for (const d of [0, 120, 30, 59, 61]) sceneAt(world, replay.at(d));
  assert.deepEqual(sceneAt(world, replay.at(60)), direct);
  assert.deepEqual(sceneAt(buildWorld(study), createReplay(study).at(60)), direct);
  assert.notDeepEqual(sceneAt(world, replay.at(61)), direct);
});

test('people stand at their site until their outcome is final, then in its park area', () => {
  for (const [study, world, replay] of [[datasim, datasimWorld, datasimReplay], [tinyStudy(), null, null]]) {
    const w = world || buildWorld(study);
    const r = replay || createReplay(study);
    for (const d of [0, 50, 120, r.lastDay]) {
      const state = r.at(d);
      const scene = sceneAt(w, state);
      assert.equal(scene.people.length, study.participants.length - state.statusCounts.waiting, `day ${d}`);
      for (const p of scene.people) {
        assert.equal(p.status, state.statuses.get(p.id));
        assert.ok(p.x >= 0 && p.x + 3 <= WORLD.width && p.y >= 0 && p.y + 4 <= WORLD.basementTop, `${p.id} in view`);
        const final = FINAL_OUTCOMES.indexOf(p.status);
        assert.equal(p.area, final);
        if (final >= 0) {
          const a = w.areas[final];
          assert.ok(p.x >= a.x && p.x + 3 <= a.x + a.w + 1 && p.y < WORLD.ground, `${p.id} in its area`);
        } else {
          assert.ok(p.y > WORLD.ground, `${p.id} in front of its site`);
        }
      }
      assert.deepEqual(scene.areas.map((a) => a.count), FINAL_OUTCOMES.map((o) => state.statusCounts[o]));
      assert.deepEqual(scene.tanks.map((t) => t.count), w.tanks.map((t) => state.counts[t.table]));
    }
  }
  // the fixture on day 60: P002 screen-failed, P004 still on study
  const fx = tinyStudy();
  const scene = sceneAt(buildWorld(fx), createReplay(fx).at(60));
  const by = new Map(scene.people.map((p) => [p.id, p]));
  assert.equal(by.get('P002').area, 0);
  assert.equal(by.get('P002').status, 'screen-failed');
});

test('tanks fill by the square root of their rows against the largest table', () => {
  const depth = WORLD.tankBottom - WORLD.tankTop - 3;
  assert.equal(tankLevel(0, 100), 0);
  assert.equal(tankLevel(100, 100), depth);
  assert.equal(tankLevel(25, 100), Math.round(0.5 * depth));
  assert.equal(tankLevel(1, 1e9), 1, 'at least a pixel');
  const last = sceneAt(datasimWorld, datasimReplay.at(datasimReplay.lastDay));
  const biggest = Math.max(...last.tanks.map((t) => t.total));
  assert.equal(datasimWorld.maxTotal, biggest);
  for (const t of last.tanks) assert.equal(t.level, tankLevel(t.count, biggest));
});

test('every cartridge path runs on the pipes, through its station, into its tank', () => {
  const pipes = pipesOf(datasimWorld);
  const onPipe = ([x0, y0], [x1, y1]) => {
    if (y0 === y1) return pipes.h.some(([a, b, y]) => y === y0 && Math.min(x0, x1) >= a && Math.max(x0, x1) <= b);
    if (x0 === x1) return pipes.v.some(([x, a, b]) => x === x0 && Math.min(y0, y1) >= a - 2 && Math.max(y0, y1) <= b + 3);
    return false;
  };
  const seen = new Set();
  for (let d = 0; d <= datasimReplay.lastDay; d++) {
    for (const e of rowsEntering(datasimWorld, d)) {
      const key = `${e.station}|${e.door}|${e.table}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const path = cartPath(datasimWorld, e);
      const pts = path.points;
      assert.equal(pts[0][0], e.door);
      const tank = datasimWorld.tankByTable.get(e.table);
      assert.deepEqual(pts[pts.length - 1], [tank.cx, WORLD.tankTop + 3]);
      const st = datasimWorld.stations.get(e.station);
      assert.ok(pts.some(([x, y]) => x === st.cx && y >= WORLD.header - 10) || st.zone === 'lab', `${key} through its station`);
      for (let i = 1; i < pts.length; i++) assert.ok(onPipe(pts[i - 1], pts[i]), `${key} segment ${pts[i - 1]} -> ${pts[i]}`);
      assert.deepEqual(pointAt(path, -10), pts[0]);
      assert.deepEqual(pointAt(path, path.len + 10), pts[pts.length - 1]);
    }
  }
  assert.ok(seen.size > 50, `${seen.size} different routes`);
});

test('cartridges: at most 140 on their way, except the followed participant\'s', () => {
  const day = rowsEntering(datasimWorld, 139);
  assert.ok(day.length > MAX_CARTS, `${day.length} rows on day 139`);
  assert.equal(cartsToSend(day, 0, null).length, MAX_CARTS);
  assert.equal(cartsToSend(day, 100, null).length, 40);
  const someone = day[day.length - 1].participant;
  const theirs = day.filter((e) => e.participant === someone).length;
  const sent = cartsToSend(day, MAX_CARTS, someone);
  assert.equal(sent.length, theirs);
  assert.ok(sent.every((c) => c.mine));
  assert.deepEqual(cartsToSend([], 0, null), []);
});

test('walkers move along x, then y, and stop on their mark', () => {
  const a = { x: 0, y: 0, route: [{ x: 3, y: 2 }, { x: 3, y: 5 }] };
  assert.equal(walk(a, 1), true);
  assert.deepEqual([a.x, a.y], [1, 0]);
  walk(a, 3);
  assert.deepEqual([a.x, a.y], [3, 1]);
  assert.equal(walk(a, 100), false);
  assert.deepEqual([a.x, a.y], [3, 5]);
  const b = { x: 0.1, y: 0, route: [{ x: 0.3, y: 0 }] };
  walk(b, 1);
  assert.equal(b.x, 0.3, 'lands exactly');
});

// --- hits, selects and cards --------------------------------------------------------------

test('the hit test finds people first, then stations, tanks, sites, buildings and park areas', () => {
  const w = datasimWorld;
  const scene = sceneAt(w, datasimReplay.at(200));
  const p = scene.people[0];
  assert.deepEqual(hitTest(w, scene.people, p.x + 1, p.y + 2), { kind: 'person', id: p.id });
  for (const s of w.stations.values()) {
    assert.deepEqual(hitTest(w, [], s.cx, WORLD.stationTop + 4), { kind: 'station', id: s.id });
  }
  for (const t of w.tanks) assert.deepEqual(hitTest(w, [], t.cx, WORLD.tankTop + 20), { kind: 'tank', id: t.table });
  for (const s of w.sites) assert.deepEqual(hitTest(w, [], s.door, s.top + 5), { kind: 'site', id: s.id });
  for (const b of w.buildings) assert.deepEqual(hitTest(w, [], b.door, b.top + 5), { kind: b.key, id: b.key });
  for (const a of w.areas) assert.deepEqual(hitTest(w, [], a.cx, 55), { kind: 'area', id: a.outcome });
  assert.equal(hitTest(w, [], 2, 2), null, 'sky');
  assert.equal(hitTest(w, [], 2, 295), null, 'basement floor');
  assert.equal(hitTest(w, [], NaN, 5), null);
});

test('selects: person, site, table, and a department only when the study names one', () => {
  const w = datasimWorld;
  assert.deepEqual(selectFor(w, { kind: 'person', id: 'S0001' }), { kind: 'participant', id: 'S0001' });
  assert.deepEqual(selectFor(w, { kind: 'site', id: '0X001' }), { kind: 'site', id: '0X001' });
  assert.deepEqual(selectFor(w, { kind: 'tank', id: 'Raw_LB' }), { kind: 'table', id: 'Raw_LB' });
  assert.equal(selectFor(w, { kind: 'station', id: 'visit' }), null);
  assert.equal(selectFor(w, { kind: 'area', id: 'died' }), null);
  assert.equal(selectFor(w, { kind: 'sponsor', id: 'sponsor' }), null, 'datasim names no departments');
  assert.equal(selectFor(w, null), null);
  const depts = [
    { id: 'ops', name: 'Clinical operations' },
    { id: 'hq', name: 'Head office' },
    { id: 'central-lab', name: 'Central lab' },
    { id: 'cleaning', name: 'Data cleaning' },
  ];
  assert.deepEqual(departmentFor('sponsor', depts), { id: 'hq', name: 'Head office' });
  assert.deepEqual(departmentFor('lab', depts), { id: 'central-lab', name: 'Central lab' });
  assert.deepEqual(departmentFor('dm', depts), { id: 'cleaning', name: 'Data cleaning' });
  assert.equal(departmentFor('sponsor', [{ id: 'x', name: 'Statistics' }]), null);
  assert.equal(departmentFor('sponsor', undefined), null);
  const s = tinyStudy();
  s.departments = depts;
  assert.deepEqual(selectFor(buildWorld(s), { kind: 'dm', id: 'dm' }), { kind: 'department', id: 'cleaning' });
});

test('a tank card shows the latest row with the table\'s real columns and values', () => {
  const w = datasimWorld;
  const day = 150;
  const state = datasimReplay.at(day);
  const latest = latestRow(w, 'Raw_AE', day);
  assert.ok(latest);
  const t = datasim.tables.Raw_AE;
  const asText = (v) => (v == null ? '' : String(v));
  // it is one of the table's own rows, entered by the day
  const match = t.rows.filter((r) => r.every((v, i) => v === latest.values[i]));
  assert.equal(match.length >= 1, true);
  assert.ok(latest.day <= day);
  const model = cardModel(w, state, { kind: 'tank', id: 'Raw_AE' });
  assert.equal(model.title, 'Raw_AE');
  assert.deepEqual(model.row.pairs, t.columns.slice(0, 12).map((c, i) => [c, asText(latest.values[i])]));
  assert.equal(model.row.more, Math.max(0, t.columns.length - 12));
  assert.ok(model.lines.some(([k, v]) => k === 'rows' && v.startsWith(`${state.counts.Raw_AE} by ${state.date}`)));
  assert.equal(latestRow(w, 'Raw_AE', 0), null);
  assert.equal(latestRow(w, 'nope', 10), null);
});

test('every card kind builds from the study, and its nodes are text', () => {
  const s = tinyStudy();
  const w = buildWorld(s);
  const state = createReplay(s).at(60);
  const hits = [
    { kind: 'person', id: 'P004' },
    { kind: 'site', id: 'S02' },
    { kind: 'sponsor', id: 'sponsor' },
    { kind: 'lab', id: 'lab' },
    { kind: 'dm', id: 'dm' },
    { kind: 'station', id: 'visit' },
    { kind: 'station', id: 'snapshot' },
    { kind: 'tank', id: 'LB' },
    { kind: 'area', id: 'completed' },
  ];
  const doc = createFakeDocument();
  const h = (tag, props, ...kids) => {
    const el = doc.createElement(tag);
    if (props && props.class) el.setAttribute('class', props.class);
    for (const k of kids.flat(Infinity)) if (k != null) el.appendChild(typeof k === 'string' ? doc.createTextNode(k) : k);
    return el;
  };
  for (const hit of hits) {
    const m = cardModel(w, state, hit);
    assert.ok(m && m.title, `${hit.kind} card`);
    const nodes = cardNodes(h, m);
    assert.ok(nodes.length >= 2);
  }
  assert.equal(cardModel(w, state, { kind: 'person', id: 'nobody' }), null);
  assert.equal(cardModel(w, state, { kind: 'weird', id: 'x' }), null);
  assert.match(cardModel(w, state, { kind: 'dm', id: 'dm' }).lines.find(([k]) => k === 'last snapshot')[1], /as_of 2027-/);
  assert.equal(cardModel(datasimWorld, datasimReplay.at(10), { kind: 'dm', id: 'dm' }).lines.find(([k]) => k === 'snapshots')[1], 'none in this study');
  const station = cardModel(w, state, { kind: 'station', id: 'lab_panel' });
  assert.ok(station.lines.some(([k, v]) => k === 'writes to' && v === 'LB'));
});

// --- the source keeps no made-up values -----------------------------------------------

test('the view carries none of the design sketch\'s invented row values', () => {
  const dir = fileURLToPath(new URL('../views/under-city/', import.meta.url));
  const files = readdirSync(dir).filter((f) => f.endsWith('.js') || f.endsWith('.css'));
  assert.deepEqual(files.sort(), ['cards.js', 'draw.js', 'index.js', 'under-city.css', 'world.js']);
  const invented = [
    'rowValues', 'COUNTRIES', 'RACES', 'AE_TERMS', 'FATAL', 'COMP', 'PDS', 'illus',
    'SIMSTUDY01', 'Alanine', 'Aminotransferase', 'Creatinine', 'Hemoglobin', 'Platelets', 'Leukocytes',
    'Headache', 'Nausea', 'Fatigue', 'Rash', 'Dizziness', 'Diarrhea', 'Cough', 'Arthralgia', 'Cardiac arrest',
    'Acetaminophen', 'Ibuprofen', 'Ondansetron', 'VISIT OUT OF WINDOW', 'MISSED ASSESSMENT', 'PROHIBITED MEDICATION',
    'WITHDREW CONSENT', 'ONGOING AT STUDY CLOSE', 'BLACK OR AFRICAN', 'generateStudy', 'createLedger', 'SM_DATA',
    'StudyMachine', 'UnderCity', 'location.hash', 'HQ',
  ];
  for (const f of files) {
    const src = readFileSync(dir + f, 'utf8');
    for (const word of invented) assert.ok(!new RegExp(`\\b${word}\\b`).test(src), `${f} has ${word}`);
  }
});

// --- the mount contract ---------------------------------------------------------------

test('the module has the shape of a view and is registered after classic', () => {
  assert.deepEqual(checkView(under), []);
  assert.equal(under.meta.id, 'under-city');
  assert.equal(under.meta.pixel, true);
  assert.ok(Object.isFrozen(under.meta));
  const i = VIEWS.findIndex((v) => v.view === under);
  assert.equal(VIEWS[i - 1].view.meta.id, 'classic');
  assert.equal(VIEWS[i].css, 'under-city/under-city.css');
});

test('mount draws on a pixel stage, and destroy leaves the element as it found it', () => {
  for (const study of [tinyStudy(), datasim]) {
    const { doc, host, handle, pending } = mounted(study, { reducedMotion: false });
    assert.deepEqual(checkHandle(handle), []);
    assert.equal(host.childNodes.length, 1, 'one frame from the stage');
    assert.equal(host.byClass('sm-stage-pixel').length, 1);
    const log = ctxLog(host);
    assert.ok(log.some((c) => c[0] === 'drawImage'), 'the static layer');
    assert.ok(log.some((c) => c[0] === 'fillRect'), 'the day');
    assert.equal(host.byClass('sm-under-plate-tank').length, Object.keys(study.tables).length);
    assert.equal(host.byClass('sm-under-plate-site').length, study.sites.length);
    assert.equal(host.byClass('sm-under-plate-area').length, 4);
    const world = buildWorld(study);
    const busy = world.rowsByDay.findIndex((rows, d) => d > 0 && rows.length > 0);
    handle.setDay(busy - 1);
    handle.setDay(busy);
    assert.ok(pending.size > 0, `a step forward onto day ${busy} animates`);
    handle.destroy();
    assert.equal(host.childNodes.length, 0);
    assert.equal(pending.size, 0, 'no frame left waiting');
    handle.destroy();
    handle.setDay(10);
    handle.follow(study.participants[0].id);
    assert.equal(host.childNodes.length, 0);
    assert.deepEqual(doc.forbidden, []);
  }
});

test('setDay gives the same picture for a day whatever came before', () => {
  const draws = (days, options = {}) => {
    const { host, handle, settle } = mounted(tinyStudy(), options);
    for (const d of days) {
      handle.setDay(d);
      settle();
    }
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
  assert.deepEqual(draws([59, 60]), straight);
  assert.notDeepEqual(draws([61]), straight);
  // with motion: once a step's walkers and cartridges arrive, the frames stop and the picture is the day's
  const moved = (() => {
    const { host, handle, pending, settle } = mounted(tinyStudy(), { reducedMotion: false });
    handle.setDay(59);
    handle.setDay(60);
    assert.ok(pending.size > 0);
    const n = settle();
    assert.ok(n > 1 && pending.size === 0, `settled after ${n} frames`);
    const log = ctxLog(host);
    const last = log.lastIndexOf(log.findLast((c) => c[0] === 'setTransform'));
    const out = log.slice(last);
    handle.destroy();
    return out;
  })();
  assert.deepEqual(moved, straight);
});

test('a jump places everyone at rest; only a small step forward animates', () => {
  const { handle, pending, settle } = mounted(datasim, { reducedMotion: false });
  handle.setDay(100);
  assert.equal(pending.size, 0, 'a jump: nothing moves');
  handle.setDay(101);
  assert.equal(pending.size, 1, 'a step: frames run');
  handle.setDay(101);
  assert.equal(pending.size, 0, 'the same day again: at rest');
  handle.setDay(102);
  handle.setDay(101);
  assert.equal(pending.size, 0, 'a step back: at rest');
  handle.setDay(102);
  settle();
  assert.equal(pending.size, 0);
  handle.destroy();
  // reduced motion and no frame clock: never
  for (const [opts, docOpts] of [[{ reducedMotion: true }, {}], [{ reducedMotion: false }, { frames: false }]]) {
    const m = mounted(datasim, opts, docOpts);
    m.handle.setDay(100);
    m.handle.setDay(101);
    assert.equal(m.pending.size, 0);
    m.handle.destroy();
  }
});

test('people are drawn in their status colors, tanks in their table colors, stations in their lane colors', () => {
  const s = tinyStudy();
  const { host, handle } = mounted(s, { day: 60 });
  handle.setDay(60);
  const fills = new Set(ctxLog(host).filter((c) => c[0] === 'set' && c[1] === 'fillStyle').map((c) => c[2]));
  const state = createReplay(s).at(60);
  for (const status of new Set(state.statuses.values())) if (status !== 'waiting') assert.ok(fills.has(statusColor(status)), status);
  for (const t of Object.keys(s.tables)) if (state.counts[t] > 0) assert.ok(fills.has(tableColor(t)), t);
  handle.destroy();
  // the static layer has the station stripes
  const env = makeDoc();
  const h2 = env.doc.createElement('div');
  const hd = under.mount(h2, s, { reducedMotion: true });
  const bgFills = new Set(env.canvases.flatMap((c) => c.getContext('2d').log).filter((c) => c[0] === 'set' && c[1] === 'fillStyle').map((c) => c[2]));
  for (const k of ['visit', 'adverse_event', 'lab_panel']) assert.ok(bgFills.has(laneColor(k)), k);
  hd.destroy();
});

test('follow and setDay never send select; clicks do', () => {
  const s = tinyStudy();
  const { host, handle, click, move } = mounted(s);
  const got = [];
  const off = handle.on('select', (p) => got.push(p));
  handle.setDay(60);
  handle.follow('P003');
  handle.setDay(61);
  handle.follow(null);
  handle.follow('nobody');
  assert.equal(got.length, 0);

  const world = buildWorld(s);
  const scene = sceneAt(world, createReplay(s).at(61));
  const person = scene.people.find((p) => p.id === 'P005');
  click(person.x + 1, person.y + 2);
  assert.deepEqual(got.pop(), { kind: 'participant', id: 'P005' });
  assert.equal(cardShown(host), false, 'a person click shows no card');

  const tank = world.tankByTable.get('LB');
  click(tank.cx, WORLD.tankTop + 20);
  assert.deepEqual(got.pop(), { kind: 'table', id: 'LB' });
  assert.ok(cardShown(host), 'the tank card is pinned');
  assert.match(card(host).textContent, /LB/);

  const site = world.siteById.get('S02');
  click(site.door, site.top + 5);
  assert.deepEqual(got.pop(), { kind: 'site', id: 'S02' });

  const st = world.stations.get('visit');
  click(st.cx, WORLD.stationTop + 4);
  assert.equal(got.length, 0, 'a station sends nothing');
  assert.match(card(host).textContent, /visit/);

  click(world.sponsor.door, world.sponsor.top + 5);
  assert.equal(got.length, 0, 'no departments: the sponsor sends nothing');
  click(2, 2);
  assert.equal(cardShown(host), false, 'empty sky closes the card');

  // hover shows a card; leaving hides it
  move(tank.cx, WORLD.tankTop + 20);
  assert.ok(cardShown(host));
  stageCanvas(host).dispatch('mouseleave', {});
  assert.equal(cardShown(host), false);

  for (const p of got) assert.deepEqual(checkSelect(p), []);
  off();
  click(tank.cx, WORLD.tankTop + 20);
  assert.equal(got.length, 0, 'off() stops delivery');
  handle.destroy();
});

test('a department building sends its department when the study names one', () => {
  const s = tinyStudy();
  s.departments = [{ id: 'dm-team', name: 'Data management' }];
  const { handle, click } = mounted(s);
  const got = [];
  handle.on('select', (p) => got.push(p));
  const dm = buildWorld(s).dm;
  click(dm.door, dm.top + 10);
  assert.deepEqual(got, [{ kind: 'department', id: 'dm-team' }]);
  handle.destroy();
});

test('Escape on the stage closes a pinned card; plates work like the things they name', () => {
  const s = tinyStudy();
  const { host, handle, root, click } = mounted(s, { day: 60 });
  const got = [];
  handle.on('select', (p) => got.push(p));
  const world = buildWorld(s);
  const tank = world.tankByTable.get('Raw_AE');
  click(tank.cx, WORLD.tankTop + 20);
  assert.ok(cardShown(host));
  root.dispatch('keydown', { key: 'a' });
  assert.ok(cardShown(host), 'other keys leave it');
  root.dispatch('keydown', { key: 'Escape' });
  assert.equal(cardShown(host), false);

  const plate = host.byClass('sm-under-plate-tank').find((b) => b.textContent.startsWith('LB'));
  assert.equal(plate.byClass('sm-under-plate-count')[0].textContent, String(createReplay(s).at(60).counts.LB));
  plate.dispatch('click', {});
  assert.deepEqual(got.pop(), { kind: 'table', id: 'LB' });
  assert.ok(cardShown(host));
  plate.dispatch('click', {});
  assert.equal(cardShown(host), false, 'a second click closes it');
  const station = host.byClass('sm-under-plate-station')[0];
  station.dispatch('mouseenter', {});
  assert.ok(cardShown(host));
  station.dispatch('mouseleave', {});
  assert.equal(cardShown(host), false);
  handle.destroy();
});

test('the snapshot stamp shows only when the study has snapshots', () => {
  const fx = mounted(tinyStudy());
  const stamp = fx.host.byClass('sm-under-stamp')[0];
  fx.handle.setDay(59);
  assert.ok(stamp.hasAttribute('hidden'));
  fx.handle.setDay(60);
  assert.equal(stamp.hasAttribute('hidden'), false);
  assert.match(stamp.textContent, /^SNAPSHOT 1 · as_of \d{4}-\d{2}-\d{2}$/);
  assert.ok(stamp.hasClass('sm-under-stamp-fresh'));
  fx.handle.setDay(90);
  assert.equal(stamp.hasClass('sm-under-stamp-fresh'), false);
  fx.handle.destroy();
  const ds = mounted(datasim);
  for (const d of [0, 100, 365]) {
    ds.handle.setDay(d);
    assert.ok(ds.host.byClass('sm-under-stamp')[0].hasAttribute('hidden'), `datasim day ${d}`);
  }
  ds.handle.destroy();
});

test('a stage given in options must be a pixel stage inside el, and stays after destroy', () => {
  const { doc } = makeDoc();
  const host = doc.createElement('div');
  const elsewhere = doc.createElement('div');
  assert.throws(() => under.mount(host, tinyStudy(), { stage: createStage(elsewhere, { pixel: true }) }), /must sit inside el/);
  assert.throws(() => under.mount(host, tinyStudy(), { stage: createStage(host, { pixel: false }) }), /pixel stage/);
  host.removeChild(host.childNodes[0]);
  const stage = createStage(host, { pixel: true });
  const handle = under.mount(host, tinyStudy(), { stage, reducedMotion: true });
  assert.equal(host.childNodes.length, 1, 'no second frame');
  assert.equal(stage.root.byClass('sm-under-layer').length, 1);
  handle.destroy();
  assert.equal(host.childNodes.length, 1, 'the stage stays');
  assert.equal(stage.root.byClass('sm-under-layer').length, 0, 'the layer goes');
  assert.equal(stage.root.listeners.get('keydown').size, 0, 'the key listener goes');
  assert.equal(stage.canvas.listeners.get('click').size, 0, 'the click listener goes');
  stage.destroy();
  assert.throws(() => under.mount(null, tinyStudy()), TypeError);
  const bad = tinyStudy();
  bad.meta.endDay = -1;
  assert.throws(() => under.mount(doc.createElement('div'), bad), TypeError);
});

test('two mounts on one page are independent', () => {
  const { doc } = makeDoc();
  const a = doc.createElement('div');
  const b = doc.createElement('div');
  const ha = under.mount(a, tinyStudy(), { reducedMotion: true });
  const hb = under.mount(b, tinyStudy(), { reducedMotion: true });
  const before = ctxLog(b).length;
  ha.setDay(70);
  assert.equal(ctxLog(b).length, before);
  ha.destroy();
  assert.equal(a.childNodes.length, 0);
  assert.equal(b.childNodes.length, 1);
  hb.destroy();
});

// --- mend: review findings -------------------------------------------------------------

test('cartridges share the cap fairly across stations and tables, and the turn moves with the day', () => {
  const day = rowsEntering(datasimWorld, 139);
  const order = fairOrder(day, 139);
  assert.equal(order.length, day.length);
  assert.deepEqual(new Set(order), new Set(day), 'the same rows, reordered');
  const sent = cartsToSend(day, 0, null, { turn: 139 }).map((c) => c.entry);
  assert.equal(sent.length, MAX_CARTS);
  // every station and every table with rows that day sends some
  for (const key of new Set(day.map((e) => e.station))) assert.ok(sent.some((e) => e.station === key), `station ${key}`);
  for (const t of new Set(day.map((e) => e.table))) assert.ok(sent.some((e) => e.table === t), `table ${t}`);
  // with the pipes nearly full, the few free places do not always go to the same station
  const firsts = new Set();
  for (let d = 100; d < 130; d++) {
    const rows = rowsEntering(datasimWorld, d);
    const one = cartsToSend(rows, MAX_CARTS - 1, null, { turn: d });
    if (one.length) firsts.add(one[0].entry.station);
  }
  assert.ok(firsts.size >= 4, `${firsts.size} stations got the last place`);
  assert.deepEqual(fairOrder([], 5), []);
});

test("the followed participant's cartridges have a cap of their own", () => {
  let busiest = null;
  for (let d = 0; d <= datasimWorld.lastDay && !busiest; d++) {
    const per = new Map();
    for (const e of rowsEntering(datasimWorld, d)) if (e.participant) per.set(e.participant, (per.get(e.participant) || 0) + 1);
    for (const [id, n] of per) if (n > MAX_MINE_CARTS) busiest = { id, d, n };
  }
  assert.ok(busiest, 'a participant with more rows in a day than the cap');
  const rows = rowsEntering(datasimWorld, busiest.d);
  const sent = cartsToSend(rows, 0, busiest.id);
  assert.equal(sent.filter((c) => c.mine).length, MAX_MINE_CARTS);
  assert.ok(sent.length <= MAX_CARTS + MAX_MINE_CARTS);
  assert.equal(cartsToSend(rows, 0, busiest.id, { mine: MAX_MINE_CARTS }).filter((c) => c.mine).length, 0);
});

test('cartridges and walkers speed up with the pace the host steps at', () => {
  assert.equal(paceFactor(0), 1);
  assert.equal(paceFactor(4), 1);
  assert.equal(paceFactor(16), 2);
  assert.equal(paceFactor(1000), 3);
  // stepping a day every 33 ms empties the pipes sooner than stepping once
  const frames = (fastSteps) => {
    const m = mounted(datasim, { reducedMotion: false });
    m.handle.setDay(100);
    for (let d = 101; d <= 100 + fastSteps; d++) {
      m.handle.setDay(d);
      m.advance(33);
    }
    m.handle.setDay(100 + fastSteps + 1);
    const n = m.settle(33);
    m.handle.destroy();
    return n;
  };
  assert.ok(frames(30) < frames(0), 'a quick pace lands the last day sooner');
});

test('walkers can stand for a hold on a route point', () => {
  const a = { x: 0, y: 0, hold: 0, route: [{ x: 2, y: 0, hold: 0.5 }, { x: 4, y: 0 }] };
  assert.equal(walk(a, 10, 0.1), true);
  assert.deepEqual([a.x, a.y, a.hold], [2, 0, 0.5], 'stops at the hold point');
  assert.equal(walk(a, 10, 0.3), true);
  assert.equal(a.x, 2, 'still standing');
  walk(a, 10, 0.3);
  assert.equal(walk(a, 10, 0.1), false);
  assert.equal(a.x, 4);
});

test('a person with a visit today walks to their site door and back', () => {
  const w = datasimWorld;
  let found = null;
  for (let d = 2; d <= w.lastDay && !found; d++) {
    const before = sceneAt(w, datasimReplay.at(d - 1));
    const now = sceneAt(w, datasimReplay.at(d));
    const was = new Map(before.people.map((p) => [p.id, p]));
    for (const e of datasimReplay.at(d).events) {
      if (e.participant == null || keyOf(e.type) !== 'visit') continue;
      const p = now.people.find((x) => x.id === e.participant);
      const q = was.get(e.participant);
      if (p && q && p.area < 0 && q.area < 0 && p.x === q.x && p.y === q.y) {
        found = { d, p };
        break;
      }
    }
  }
  assert.ok(found, 'a visit by someone already standing at their site');
  const site = w.siteById.get(found.p.site);
  const m = mounted(datasim, { reducedMotion: false });
  m.handle.setDay(found.d - 1);
  m.handle.setDay(found.d);
  let seen = false;
  for (let i = 0; i < 100 && !seen; i++) {
    m.advance(30);
    m.move(site.door, WORLD.ground - 3);
    if (cardShown(m.host) && /^participant /.test(card(m.host).textContent)) seen = true;
  }
  assert.ok(seen, 'someone stood at the door');
  m.settle();
  m.handle.destroy();
});

test("lit windows follow the people at the site now, so the street dims as the study ends", () => {
  let peak = 0;
  let end = 0;
  for (let d = 0; d <= datasimWorld.lastDay; d++) {
    const scene = sceneAt(datasimWorld, datasimReplay.at(d));
    let sum = 0;
    scene.sites.forEach((s, i) => {
      const windows = datasimWorld.sites[i].windows.length;
      assert.equal(s.lit, s.open ? Math.min(windows, s.here * 2) : 0, `day ${d} site ${s.id}`);
      sum += s.lit;
    });
    peak = Math.max(peak, sum);
    if (d === datasimWorld.lastDay) end = sum;
  }
  assert.ok(end < peak / 2, `${end} lit at the end, ${peak} at the peak`);
});

test('tank labels count the rows that have landed, and catch up as cartridges land', () => {
  const m = mounted(datasim, { reducedMotion: false });
  m.handle.setDay(100);
  m.handle.setDay(101);
  const counts = datasimReplay.at(101).counts;
  const plates = m.host.byClass('sm-under-plate-tank');
  const shown = () => plates.map((p) => Number(p.byClass('sm-under-plate-count')[0].textContent));
  const early = shown();
  datasimWorld.tanks.forEach((t, i) => assert.ok(early[i] <= counts[t.table], t.table));
  assert.ok(early.some((n, i) => n < counts[datasimWorld.tanks[i].table]), 'some rows still on their way');
  m.settle();
  assert.deepEqual(shown(), datasimWorld.tanks.map((t) => counts[t.table]));
  m.handle.destroy();
});

test('a small step forward keeps what is in flight; a larger one does not', () => {
  const m = mounted(datasim, { reducedMotion: false });
  m.handle.setDay(100);
  m.handle.setDay(101);
  m.advance(16);
  m.handle.setDay(101 + MAX_STEP_DAYS - 1);
  assert.ok(m.pending.size > 0, 'a two-day step still animates');
  m.advance(16);
  m.handle.setDay(101 + MAX_STEP_DAYS - 1 + MAX_STEP_DAYS + 1);
  assert.equal(m.pending.size, 0, 'a longer jump places everything at rest');
  m.handle.destroy();
  // after small steps settle, the picture is the day's
  const a = mounted(tinyStudy(), { reducedMotion: false });
  a.handle.setDay(57);
  a.handle.setDay(60);
  a.settle();
  const log = ctxLog(a.host);
  log.length = 0;
  a.handle.setDay(60);
  const stepped = log.slice();
  a.handle.destroy();
  const b = mounted(tinyStudy());
  b.handle.setDay(60);
  const log2 = ctxLog(b.host);
  log2.length = 0;
  b.handle.setDay(60);
  assert.deepEqual(stepped, log2.slice());
  b.handle.destroy();
});

test('site labels stand on shared rows and do not overlap, on datasim and on busier streets', () => {
  // estimated boxes in stage pixels: 0.6 em a character in the monospace font
  const box = (p, px) => {
    const name = p.byClass('sm-under-plate-name')[0].textContent;
    const count = p.byClass('sm-under-plate-count')[0].textContent;
    const w = 0.6 * px * (name.length + count.length) + (count ? 3 : 0) + 8;
    const left = parseFloat(p.style.getPropertyValue('left'));
    const top = parseFloat(p.style.getPropertyValue('top'));
    return { x0: left - w / 2, x1: left + w / 2, y0: top, y1: top + px * 1.05 + 4, name };
  };
  const meets = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
  const check = (study, days) => {
    const m = mounted(study);
    const roof = Math.min(...buildWorld(study).sites.map((s) => s.top));
    for (const d of days) {
      m.handle.setDay(d);
      const sites = m.host.byClass('sm-under-plate-site').map((p) => box(p, 10));
      const buildings = m.host.byClass('sm-under-plate-building').map((p) => box(p, 9));
      const all = [...sites, ...buildings];
      for (let i = 0; i < all.length; i++) {
        for (let j = i + 1; j < all.length; j++) assert.ok(!meets(all[i], all[j]), `day ${d}: ${all[i].name} meets ${all[j].name}`);
      }
      // no site label covers a roof or its flag
      for (const b of sites) assert.ok(b.y1 / 2 <= roof - 5, `${b.name} above the roofs`);
    }
    m.handle.destroy();
  };
  const all = Array.from({ length: datasim.meta.endDay + 1 }, (_, d) => d);
  check(datasim, all);
  for (const n of [16, 20]) {
    const s = tinyStudy();
    for (let i = 4; i <= n; i++) s.sites.push({ id: `S${String(i).padStart(4, '0')}`, name: `Site ${i}`, country: 'US', openDay: 3 * i, closeDay: null });
    check(s, [0, 30, 60, 120]);
  }
});

test('the snapshot stamp loses its fresh mark when a day has no snapshot', () => {
  const a = mounted(tinyStudy());
  a.handle.setDay(120);
  a.handle.setDay(26);
  const b = mounted(tinyStudy(), { day: 26 });
  const cls = (m) => m.host.byClass('sm-under-stamp')[0].getAttribute('class');
  assert.equal(cls(a), cls(b));
  a.handle.destroy();
  b.handle.destroy();
});

test("destroy puts back the cursor of a host's stage", () => {
  const { doc } = makeDoc();
  const host = doc.createElement('div');
  const stage = createStage(host, { pixel: true });
  stage.root.rect = { left: 0, top: 0, width: 960, height: 600 };
  stage.canvas.style.setProperty('cursor', 'crosshair');
  const handle = under.mount(host, tinyStudy(), { stage, reducedMotion: true });
  stage.canvas.dispatch('mousemove', { clientX: 4, clientY: 4 });
  handle.destroy();
  assert.equal(stage.canvas.style.getPropertyValue('cursor'), 'crosshair');
  stage.destroy();
});

test('a plate pins its card without taking focus; a canvas click moves focus to the card', () => {
  const s = tinyStudy();
  const { host, handle, root, click } = mounted(s, { day: 60 });
  const focused = [];
  card(host).focus = () => focused.push('card');
  const plate = host.byClass('sm-under-plate-tank')[0];
  let stopped = false;
  plate.dispatch('click', { stopPropagation: () => (stopped = true) });
  assert.ok(cardShown(host));
  assert.deepEqual(focused, [], 'focus stays on the plate');
  assert.equal(stopped, false, 'plate clicks reach the host');
  root.dispatch('keydown', { key: 'Escape' });
  assert.equal(cardShown(host), false);
  const tank = buildWorld(s).tankByTable.get('LB');
  click(tank.cx, WORLD.tankTop + 20);
  assert.deepEqual(focused, ['card']);
  assert.equal(card(host).getAttribute('role'), null, 'the card is not a live region');
  handle.destroy();
});

test('hovering the same thing again does not rebuild its card', () => {
  const s = tinyStudy();
  const { host, handle, move } = mounted(s, { day: 60 });
  const tank = buildWorld(s).tankByTable.get('LB');
  move(tank.cx, WORLD.tankTop + 20);
  const first = card(host).childNodes[0];
  move(tank.cx, WORLD.tankTop + 22);
  assert.equal(card(host).childNodes[0], first);
  handle.destroy();
});

test('a bad first day throws before anything is added to el', () => {
  const { doc } = makeDoc();
  const host = doc.createElement('div');
  assert.throws(() => under.mount(host, tinyStudy(), { day: '5' }), TypeError);
  assert.equal(host.childNodes.length, 0);
});

test('the sponsor card says which rows start down its shaft', () => {
  const m = cardModel(datasimWorld, datasimReplay.at(10), { kind: 'sponsor', id: 'sponsor' });
  assert.ok(m.lines.some(([, t]) => /study-level events \(no participant and no site\)/.test(t)));
  assert.equal(countUpTo([1, 2, 2, 5], 2), 3);
});
