// The factory view: its pure parts (layout, station mapping, rows by day,
// the scene for a day, walks, cartridge paths, hit test, cards) and its
// mount contract, on the fixture and on the vendored datasim study, with a
// stand-in document and a recording canvas.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { checkView, checkHandle, checkSelect } from '../core/contract.js';
import { createReplay } from '../core/replay.js';
import { createStage } from '../core/stage.js';
import { createDom } from '../core/dom.js';
import { tableColor, statusColor, statusName, UI_COLORS, LANE_ALIASES } from '../core/palette.js';
import { fromDatasimPrebuilt } from '../adapter/datasim.js';
import * as factory from '../views/factory/index.js';
import {
  MAX_CARTS,
  MAX_MINE_CARTS,
  MAX_STEP_DAYS,
  MAX_WALKERS,
  RIDE_BOOST,
  DROP_BOOST,
  cartsToSend,
  walkersToStart,
  walk,
  paceFactor,
} from '../views/factory/index.js';
import {
  HALL,
  BINS,
  STATIONS,
  TYPE_STATION,
  MOVE_STATIONS,
  stationForType,
  binBox,
  binSlot,
  binCapacity,
  BIN_CAPACITY,
  layoutTanks,
  layoutGates,
  buildWorld,
  sceneAt,
  rowsEntering,
  cartPath,
  pointAt,
  dayStops,
  walkPoints,
  trailOf,
  hitTest,
  selectFor,
  latestRow,
  rowsOf,
  platesOf,
  assignSeats,
  tankLevel,
} from '../views/factory/world.js';
import { cardModel, cardNodes, STATION_TEXT, ROW_COLUMNS, NAMED_COLUMNS } from '../views/factory/cards.js';
import { binName } from '../views/factory/world.js';
import { VIEWS } from '../views/index.js';
import { tinyStudy } from './fixtures/tiny-study.js';
import { createFakeDocument } from './helpers/fake-dom.js';
import { stripComments } from './helpers/source.js';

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
  const created = [];
  doc.createElement = (tag) => {
    const el = make(tag);
    created.push(el);
    if (tag === 'canvas') {
      const ctx = recordingContext();
      el.getContext = (kind) => (kind === '2d' ? ctx : null);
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
  function advance(ms) {
    now += ms;
    const due = Array.from(pending.values());
    pending.clear();
    for (const fn of due) fn(now);
  }
  return {
    doc,
    pending,
    created,
    advance,
    /** Run frames until none is asked for (or a limit). Returns how many ran. */
    settle(ms = 50, limit = 4000) {
      let n = 0;
      while (pending.size > 0 && n < limit) {
        advance(ms);
        n += 1;
      }
      return n;
    },
  };
}

function stageCanvas(host) {
  return host.byTag('canvas')[0];
}
function ctxLog(host) {
  return stageCanvas(host).getContext('2d').log;
}

/** Mount on a fresh host; the stage root is shown at 2x, at 0,0, so a client pixel is half a hall pixel. */
function mounted(study, options = {}, docOptions = {}) {
  const env = makeDoc(docOptions);
  const host = env.doc.createElement('div');
  const handle = factory.mount(host, study, { reducedMotion: true, ...options });
  const root = host.byClass('sm-stage')[0];
  root.rect = { left: 0, top: 0, width: 960, height: 600 };
  const click = (x, y) => stageCanvas(host).dispatch('click', { clientX: x * 2, clientY: y * 2 });
  const move = (x, y) => stageCanvas(host).dispatch('mousemove', { clientX: x * 2, clientY: y * 2 });
  return { ...env, host, handle, root, click, move };
}

const card = (host) => host.byClass('sm-factory-card')[0];
const cardShown = (host) => !card(host).hasAttribute('hidden');

/** A host element as a plain tree, to compare before and after. */
function snapshotOf(node) {
  if (node.nodeType === 3) return node.data;
  return {
    tag: node.tagName,
    attrs: Array.from(node.attributes.entries()),
    style: Array.from(node.style.props.entries()),
    kids: node.childNodes.map(snapshotOf),
  };
}

const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const inside = (b) => b.x >= 0 && b.y >= 0 && b.x + b.w <= HALL.width && b.y + b.h <= HALL.height;

// --- layout ---------------------------------------------------------------------------

test('the hall fills the 480 x 300 stage: basement, tanks and their plates below the floor', () => {
  assert.equal(HALL.width, 480);
  assert.equal(HALL.height, 300);
  assert.ok(HALL.floor < HALL.mezzTop && HALL.mezzTop < HALL.manifold && HALL.manifold < HALL.tankTop);
  assert.ok(HALL.tankTop < HALL.tankBottom && HALL.tankBottom < HALL.labelTop[0] && HALL.labelTop[0] < HALL.labelTop[1]);
  assert.ok(HALL.labelTop[1] + 12 <= HALL.height, 'the lower row of tank plates fits');
  for (let b = 0; b < BINS.length; b++) {
    const box = binBox(b);
    assert.ok(inside(box), BINS[b]);
    assert.ok(box.entry > box.x && box.entry < box.plateX && box.plateX < box.x + box.w, 'climbers and the plate share the bin side by side');
  }
});

test('plates fit inside the stage and do not overlap, for the datasim study and the fixture', () => {
  for (const study of [datasim, tinyStudy()]) {
    const world = buildWorld(study);
    const plates = platesOf(world, (o) => binName(o, statusName));
    assert.equal(plates.filter((p) => p.kind === 'tank').length, Object.keys(study.tables).length);
    assert.equal(plates.filter((p) => p.kind === 'station').length, STATIONS.length);
    assert.equal(plates.filter((p) => p.kind === 'bin').length, BINS.length);
    for (const p of plates) assert.ok(inside(p.box), `${p.kind} ${p.id} at ${JSON.stringify(p.box)}`);
    for (let i = 0; i < plates.length; i++) {
      for (let j = i + 1; j < plates.length; j++) {
        assert.ok(!overlap(plates[i].box, plates[j].box), `${plates[i].kind} ${plates[i].id} and ${plates[j].kind} ${plates[j].id}`);
      }
    }
    for (const t of world.tanks) assert.ok(inside({ x: t.x, y: HALL.tankTop, w: t.w, h: HALL.tankBottom - HALL.tankTop }), t.table);
  }
});

test('tanks and gates lay out for any number of tables and sites', () => {
  for (const n of [1, 2, 6, 12, 23, 30, 40]) {
    const names = Array.from({ length: n }, (_, i) => `T${i}`);
    const tanks = layoutTanks(names);
    assert.equal(tanks.length, n);
    for (let i = 0; i < n; i++) {
      const t = tanks[i];
      assert.ok(t.x >= 0 && t.x + t.w <= HALL.width, `${n} tanks: ${t.table}`);
      if (i > 0) assert.ok(t.x >= tanks[i - 1].x + tanks[i - 1].w, `${n} tanks: in order, apart`);
    }
  }
  for (const n of [1, 3, 6, 10, 20, 45]) {
    const sites = Array.from({ length: n }, (_, i) => ({ id: `S${i}` }));
    const gates = layoutGates(sites);
    assert.equal(gates.length, n);
    for (let i = 1; i < n; i++) assert.ok(gates[i].y >= gates[i - 1].y + gates[i - 1].h, `${n} gates do not overlap`);
    assert.ok(gates[n - 1].y + gates[n - 1].h <= HALL.floor, `${n} gates stand above the floor`);
  }
});

// --- the station mapping ---------------------------------------------------------

test('every datasim event type, and every palette lane, goes to a station', () => {
  const keys = new Set(STATIONS.map((s) => s.key));
  const types = new Set(datasim.events.map((e) => e.type));
  assert.ok(types.size >= 20);
  for (const t of types) {
    if (t === 'consent') continue; // goes to its parent's station; checked below
    assert.ok(keys.has(stationForType(t)), `${t} has a station`);
  }
  for (const alias of Object.keys(LANE_ALIASES)) assert.ok(keys.has(stationForType(alias)), alias);
  for (const k of Object.values(TYPE_STATION)) assert.ok(keys.has(k), k);
  // every event of the study lands at a station, consent and visits before enrollment included
  for (const e of datasim.events) assert.ok(keys.has(datasimWorld.stationOf.get(e.id)), `${e.type} ${e.id}`);
  for (const e of tinyStudy().events) assert.ok(keys.has(buildWorld(tinyStudy()).stationOf.get(e.id)), e.id);
  const expect = {
    study: 'study', site: 'site', participant: 'participant', ie: 'screening', baseline: 'screening', enrollment: 'enrollment',
    randomization: 'enrollment', visit: 'visit', lab_panel: 'lab_panel', lab: 'lab_panel', pk: 'lab_panel', ae: 'adverse_event',
    conmed: 'conmed', anticancer: 'conmed', pd: 'deviation', entry: 'data_entry', datachg: 'data_entry', query: 'data_query',
    treatment_end: 'treatment_end', study_end: 'study_end', death: 'death',
  };
  for (const [type, station] of Object.entries(expect)) assert.equal(stationForType(type), station, type);
  const consent = datasim.events.filter((e) => e.type === 'consent');
  for (const e of consent) assert.equal(datasimWorld.stationOf.get(e.id), datasimWorld.stationOf.get(e.parent), 'consent goes with its parent');
  // a visit before enrollment is a screening visit
  for (const e of datasim.events.filter((x) => x.type === 'visit')) {
    const p = datasimWorld.participantsById.get(e.participant);
    const early = p.enrollDay == null || e.day < p.enrollDay;
    assert.equal(datasimWorld.stationOf.get(e.id), early ? 'screening' : 'visit', e.id);
  }
  for (const k of MOVE_STATIONS) assert.ok(keys.has(k));
});

test('station texts are plain and general, one for every station', () => {
  assert.deepEqual(Object.keys(STATION_TEXT).sort(), STATIONS.map((s) => s.key).sort());
  const numbers = /\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|hundred|thousand)\b/i;
  for (const [k, text] of Object.entries(STATION_TEXT)) {
    assert.doesNotMatch(text, /\d|datasim says|level|calls|appends/i, k);
    assert.doesNotMatch(text, numbers, k);
  }
});

// --- the scene ---------------------------------------------------------------------

test('tank counts equal the replay counts, every day, on both studies', () => {
  for (const study of [tinyStudy(), datasim]) {
    const world = study === datasim ? datasimWorld : buildWorld(study);
    const replay = study === datasim ? datasimReplay : createReplay(study);
    for (let d = 0; d <= study.meta.endDay; d++) {
      const state = replay.at(d);
      const scene = sceneAt(world, state);
      for (const t of scene.tanks) {
        assert.equal(t.count, state.counts[t.table], `${t.table} day ${d}`);
        assert.equal(t.total, state.totals[t.table]);
      }
      // rows entering today are exactly the step in the counts
      if (d > 0) {
        const prev = replay.at(d - 1).counts;
        const by = Object.create(null);
        for (const r of rowsEntering(world, d)) by[r.table] = (by[r.table] || 0) + 1;
        for (const t of Object.keys(study.tables)) assert.equal(state.counts[t] - prev[t], by[t] || 0, `${t} day ${d}`);
      }
    }
  }
});

test('the scene for a day does not depend on the days before it', () => {
  const a = JSON.stringify(sceneAt(datasimWorld, datasimReplay.at(200)));
  createReplay(datasim).at(365);
  const w2 = buildWorld(datasim);
  const r2 = createReplay(datasim);
  for (const d of [365, 3, 199]) sceneAt(w2, r2.at(d));
  assert.equal(JSON.stringify(sceneAt(w2, r2.at(200))), a);
});

test('every participant rests in the bin of their outcome on the last day, and in none before their end day', () => {
  const last = sceneAt(datasimWorld, datasimReplay.at(365));
  assert.deepEqual(
    last.bins.map((b) => [b.outcome, b.count]),
    [['screen-failed', 32], ['completed', 56], ['withdrew', 10], ['died', 1], ['ongoing', 1]],
  );
  assert.equal(last.people.length, datasim.participants.length);
  for (const p of datasim.participants) {
    const at = last.people.find((x) => x.id === p.id);
    assert.equal(at.place, p.outcome, p.id);
    const box = binBox(BINS.indexOf(p.outcome));
    assert.ok(at.x >= box.x && at.x < box.x + box.w && at.y >= box.y && at.y <= HALL.floor, `${p.id} inside the bin`);
    const end = p.outcome === 'ongoing' ? 365 : p.endDay;
    for (const d of [p.screenDay, end - 1].filter((x) => x >= p.screenDay && x < end)) {
      const s = sceneAt(datasimWorld, datasimReplay.at(d)).people.find((x) => x.id === p.id);
      assert.ok(!BINS.includes(s.place), `${p.id} not in a bin on day ${d}`);
    }
    const s = sceneAt(datasimWorld, datasimReplay.at(end)).people.find((x) => x.id === p.id);
    assert.equal(s.place, p.outcome, `${p.id} in the bin on day ${end}`);
  }
  // nobody shares a seat or a bin slot
  for (const d of [100, 200, 365]) {
    const scene = sceneAt(datasimWorld, datasimReplay.at(d));
    const spots = new Set(scene.people.map((p) => `${p.x},${p.y}`));
    assert.equal(spots.size, scene.people.length, `day ${d}`);
  }
});

test('seats stay fixed for a whole stay', () => {
  const seats = assignSeats([
    { id: 'a', start: 0, end: 10 },
    { id: 'b', start: 2, end: 5 },
    { id: 'c', start: 5, end: 9 },
    { id: 'd', start: 10, end: 12 },
  ]);
  assert.deepEqual([...seats.entries()], [['a', 0], ['b', 1], ['c', 1], ['d', 0]]);
  // in the study: someone on the bench or in the ward keeps their spot from day to day
  let prev = new Map();
  for (let d = 0; d <= 365; d++) {
    const scene = sceneAt(datasimWorld, datasimReplay.at(d));
    const now = new Map(scene.people.map((p) => [p.id, p]));
    for (const [id, p] of now) {
      const q = prev.get(id);
      if (q && q.place === p.place) assert.deepEqual([p.x, p.y], [q.x, q.y], `${id} on day ${d}`);
    }
    prev = now;
  }
});

test('tanks fill by the log of their rows against the largest table', () => {
  assert.equal(tankLevel(0, 3000), 0);
  assert.ok(tankLevel(1, 3000) >= 1);
  assert.equal(tankLevel(3000, 3000), HALL.tankBottom - HALL.tankTop - 4);
  assert.ok(tankLevel(100, 3000) < tankLevel(1000, 3000));
});

// --- walks and cartridges ------------------------------------------------------------

test('every cartridge drops from its station down a chute, along the manifold and into its tank', () => {
  for (let d = 0; d <= 365; d += 7) {
    for (const entry of rowsEntering(datasimWorld, d)) {
      const path = cartPath(datasimWorld, entry);
      const tank = datasimWorld.tankByTable.get(entry.table);
      const [x0, y0] = pointAt(path, 0);
      const [x1, y1] = pointAt(path, path.len);
      assert.ok(y0 <= HALL.manifold && x0 >= 0 && x0 <= HALL.width, `${entry.table} starts above the manifold`);
      assert.equal(x1, tank.cx, `${entry.table} ends over its tank`);
      assert.ok(y1 > HALL.tankTop && y1 < HALL.tankBottom, `${entry.table} ends in its tank`);
      for (const seg of path.segs) assert.ok(seg.x0 === seg.x1 || seg.y0 === seg.y1, 'straight pipes');
    }
  }
});

test('a walk visits the docks of the day\'s events, with a lap of the wheel for each visit', () => {
  const p = datasim.participants.find((x) => x.enrollDay != null && x.outcome === 'completed');
  const visit = datasim.events.find((e) => e.participant === p.id && e.type === 'visit' && e.day > p.enrollDay + 10);
  const stops = dayStops(datasimWorld, p.id, visit.day);
  assert.ok(stops.includes('visit'));
  assert.equal(stops[stops.indexOf('visit') + 1], 'lap');
  const scene0 = sceneAt(datasimWorld, datasimReplay.at(visit.day - 1)).people.find((x) => x.id === p.id);
  const scene1 = sceneAt(datasimWorld, datasimReplay.at(visit.day)).people.find((x) => x.id === p.id);
  const pts = walkPoints(scene0, stops, scene1);
  assert.ok(pts.some((q) => q.flash === 'visit'));
  assert.ok(pts.some((q) => q.ride), 'they ride the wheel');
  assert.ok(pts.some((q) => q.top), 'over the top');
  assert.deepEqual([pts[pts.length - 1].x, pts[pts.length - 1].y], [scene1.x, scene1.y], 'back to their seat');
  // the trail is the latest walk on or before the day, and only from the day
  const t1 = trailOf(datasimWorld, p.id, visit.day);
  const t2 = trailOf(datasimWorld, p.id, visit.day + 1);
  assert.ok(t1.points.length > 2);
  assert.equal(t1.day, visit.day);
  assert.ok(t2.day <= visit.day + 1);
  assert.deepEqual(trailOf(buildWorld(datasim), p.id, visit.day), t1);
});

test('walk moves along straight lines, faster on the wheel, and calls back at marked points', () => {
  const a = { x: 0, y: 0, route: [{ x: 10, y: 0, flash: 'participant' }, { x: 10, y: 10, ride: true, top: true }, { x: 20, y: 10 }] };
  const seen = [];
  assert.equal(walk(a, 5, (q) => seen.push(q)), true);
  assert.deepEqual([a.x, a.y], [5, 0]);
  walk(a, 5, (q) => seen.push(q));
  assert.deepEqual(seen.map((q) => q.flash || 'top'), ['participant']);
  walk(a, 4, (q) => seen.push(q));
  assert.ok(a.y >= 6, 'the wheel carries them faster');
  assert.equal(walk(a, 100, (q) => seen.push(q)), false);
  assert.deepEqual([a.x, a.y], [20, 10]);
  assert.deepEqual(seen.map((q) => q.flash || 'top'), ['participant', 'top']);
});

test('cartridges and walkers are capped, in a fair order, except the followed participant\'s', () => {
  const entries = [];
  for (let i = 0; i < 1000; i++) entries.push({ table: `T${i % 7}`, station: `s${i % 3}`, participant: i % 10 === 0 ? 'ME' : `P${i}` });
  const sent = cartsToSend(entries, 0, 'ME');
  assert.equal(sent.filter((s) => !s.mine).length, MAX_CARTS);
  assert.equal(sent.filter((s) => s.mine).length, MAX_MINE_CARTS);
  const tables = new Set(sent.filter((s) => !s.mine).map((s) => s.entry.table));
  assert.equal(tables.size, 7, 'every table gets a share');
  assert.equal(cartsToSend(entries, MAX_CARTS, null).length, 0, 'full: none');
  const ids = Array.from({ length: MAX_WALKERS + 80 }, (_, i) => `P${String(i).padStart(3, '0')}`);
  const go = walkersToStart(ids, 0, 'P079', 5);
  assert.equal(go.size, MAX_WALKERS + 1);
  assert.ok(go.has('P079'), 'the followed participant always walks');
  assert.deepEqual(walkersToStart(ids, 0, 'P079', 5), go, 'the same day picks the same people');
  assert.notDeepEqual(walkersToStart(ids, 0, 'P079', 6), go, 'another day picks others');
  assert.deepEqual([...walkersToStart(ids, MAX_WALKERS, null, 5)], []);
  // a walk into a bin is never cut short, even past the cap
  const toBins = new Set(['P003', 'P040']);
  assert.deepEqual([...walkersToStart(ids, MAX_WALKERS, null, 5, MAX_WALKERS, toBins)].sort(), ['P003', 'P040']);
  const some = walkersToStart(ids, MAX_WALKERS - 1, null, 5, MAX_WALKERS, toBins);
  assert.ok(some.has('P003') && some.has('P040') && some.size === 3, 'the bin walkers and one more');
  assert.equal(paceFactor(2), 1);
  assert.ok(paceFactor(7) > 1 && paceFactor(7) <= 3);
  assert.equal(paceFactor(1000), 3);
});

// --- hits and cards ------------------------------------------------------------------

test('the hit test finds people first, then the things under them; only people and tanks select', () => {
  const s = tinyStudy();
  const world = buildWorld(s);
  const scene = sceneAt(world, createReplay(s).at(60));
  const person = scene.people[0];
  assert.deepEqual(hitTest(world, scene.people, person.x, person.y - 2), { kind: 'person', id: person.id });
  const lb = world.tankByTable.get('LB');
  assert.deepEqual(hitTest(world, [], lb.cx, HALL.tankTop + 20), { kind: 'tank', id: 'LB' });
  assert.deepEqual(hitTest(world, [], lb.cx, HALL.labelTop[1] + 4), { kind: 'tank', id: 'LB' }, 'its plate too');
  const g = world.gates[1];
  assert.deepEqual(hitTest(world, [], g.x + 1, g.y + 1), { kind: 'gate', id: g.id });
  const bin = binBox(1);
  assert.deepEqual(hitTest(world, [], bin.x + 3, bin.y + 60), { kind: 'bin', id: 'completed' });
  assert.equal(hitTest(world, [], NaN, 5), null);
  assert.deepEqual(selectFor({ kind: 'person', id: 'P1' }), { kind: 'participant', id: 'P1' });
  assert.deepEqual(selectFor({ kind: 'tank', id: 'LB' }), { kind: 'table', id: 'LB' });
  for (const kind of ['gate', 'station', 'bin', 'area']) assert.equal(selectFor({ kind, id: 'x' }), null, kind);
});

test('a tank card shows real columns, the latest row by the day, the count and the followed participant\'s share', () => {
  const s = tinyStudy();
  const world = buildWorld(s);
  const state = createReplay(s).at(60);
  const scene = sceneAt(world, state);
  const model = cardModel(world, state, scene, { kind: 'tank', id: 'Raw_AE' }, { follow: 'P004' });
  assert.equal(model.title, 'Raw_AE');
  const text = model.lines.map(([k, v]) => `${k}: ${v}`).join('\n');
  assert.match(text, new RegExp(`rows: ${state.counts.Raw_AE} by ${state.date}`));
  const cols = s.tables.Raw_AE.columns;
  const more = cols.length - NAMED_COLUMNS;
  assert.match(text, new RegExp(`columns: ${cols.length}: ${cols.slice(0, NAMED_COLUMNS).join(', ')}${more > 0 ? `, and ${more} more` : ''}\n`));
  assert.match(text, new RegExp(`${rowsOf(world, 'Raw_AE', 'P004', 60)} of them belong to P004`));
  const latest = latestRow(world, 'Raw_AE', 60);
  if (latest) {
    assert.deepEqual(model.row.pairs, latest.columns.slice(0, ROW_COLUMNS).map((c, i) => [c, latest.values[i] == null ? '' : String(latest.values[i])]));
  }
  const inFlight = new Map([['Raw_AE', 1]]);
  const m2 = cardModel(world, state, scene, { kind: 'tank', id: 'Raw_AE' }, { inFlight });
  if (state.counts.Raw_AE > 0) assert.match(m2.lines[0][1], new RegExp(`^${state.counts.Raw_AE - 1} by .*\\(1 arriving\\)`));
  // the latest row is the study's own
  const ds = cardModel(datasimWorld, datasimReplay.at(200), sceneAt(datasimWorld, datasimReplay.at(200)), { kind: 'tank', id: 'Raw_AE' });
  const row = latestRow(datasimWorld, 'Raw_AE', 200);
  const t = datasim.tables.Raw_AE;
  assert.ok(t.rows.some((r) => r.every((v, i) => v === row.values[i])));
  assert.equal(ds.row.pairs[0][0], t.columns[0]);
});

test('every card kind builds from the study, with text only', () => {
  const s = tinyStudy();
  const world = buildWorld(s);
  const state = createReplay(s).at(90);
  const scene = sceneAt(world, state);
  const { h } = createDom(createFakeDocument());
  const hits = [
    { kind: 'person', id: 'P001' },
    { kind: 'gate', id: 'S02' },
    { kind: 'tank', id: 'LB' },
    { kind: 'area', id: 'bench' },
    { kind: 'area', id: 'ward' },
    ...STATIONS.map((x) => ({ kind: 'station', id: x.key })),
    ...BINS.map((b) => ({ kind: 'bin', id: b })),
  ];
  for (const hit of hits) {
    const model = cardModel(world, state, scene, hit);
    assert.ok(model, `${hit.kind} ${hit.id}`);
    const nodes = cardNodes(h, model);
    assert.ok(nodes.length >= 2);
  }
  assert.equal(cardModel(world, state, scene, { kind: 'tank', id: 'nope' }), null);
  assert.equal(cardModel(world, state, scene, { kind: 'what', id: 'x' }), null);
  const bin = cardModel(world, state, scene, { kind: 'bin', id: 'completed' });
  assert.match(bin.lines[0][1], new RegExp(`^${scene.bins[1].count} so far`));
});

// --- the source keeps no made-up values and no HTML strings ------------------------------

test('the view carries none of the design sketch\'s invented values, and builds no markup from strings', () => {
  const dir = fileURLToPath(new URL('../views/factory/', import.meta.url));
  const files = readdirSync(dir).filter((f) => f.endsWith('.js') || f.endsWith('.css'));
  assert.deepEqual(files.sort(), ['cards.js', 'draw.js', 'factory.css', 'index.js', 'world.js']);
  const invented = [
    'generateStudy', 'createLedger', 'SM_DATA', 'datasim says', '2026-01-05', 'StudyMachine', 'location\\.hash', 'Math\\.random',
    'AE_TERMS', 'illustrative', 'Nausea', 'Headache', 'Ondansetron', 'HGB', 'WBC', 'six sites',
  ];
  for (const f of files) {
    const src = readFileSync(dir + f, 'utf8');
    for (const word of invented) assert.ok(!new RegExp(word).test(src), `${f} has ${word}`);
    if (f.endsWith('.js')) {
      const code = stripComments(src);
      assert.doesNotMatch(code, /innerHTML|outerHTML|insertAdjacentHTML|createContextualFragment|DOMParser/, `${f} builds markup from strings`);
      assert.doesNotMatch(code, /['"`]\s*<[a-z]/i, `${f} has a string of markup`);
      assert.doesNotMatch(code, /\bsetTimeout\b|\bsetInterval\b|\bimport\s*\(/, `${f} uses a timer or a dynamic import`);
      for (const m of code.matchAll(/from\s+['"]([^'"]+)['"]/g)) assert.match(m[1], /^(\.\/[a-z-]+\.js|\.\.\/\.\.\/core\/[a-z-]+\.js)$/, `${f} imports ${m[1]}`);
    }
  }
});

test('the stylesheet keeps to the view\'s own classes', () => {
  const css = readFileSync(fileURLToPath(new URL('../views/factory/factory.css', import.meta.url)), 'utf8');
  const rules = css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@media[^{]*\{/g, '').split('}');
  for (const rule of rules) {
    const sel = rule.split('{')[0].trim();
    if (!sel) continue;
    for (const part of sel.split(',')) assert.match(part.trim(), /^\.sm-factory-/, `selector ${part.trim()}`);
  }
  assert.doesNotMatch(css, /#[a-z][\w-]*\s*[{,]/i, 'no id selectors');
});

// --- the mount contract ---------------------------------------------------------------

test('the module has the shape of a view and is registered after the flow chart', () => {
  assert.deepEqual(checkView(factory), []);
  assert.equal(factory.meta.id, 'factory');
  assert.equal(factory.meta.pixel, true);
  assert.equal(factory.meta.version, 0);
  assert.ok(Object.isFrozen(factory.meta));
  const i = VIEWS.findIndex((v) => v.view === factory);
  assert.equal(i, 4, 'the fifth view');
  assert.equal(VIEWS[i - 1].view.meta.id, 'flow');
  assert.equal(VIEWS[i].css, 'factory/factory.css');
});

test('mount draws on a pixel stage, and destroy leaves the element as it found it', () => {
  for (const study of [tinyStudy(), datasim]) {
    const env = makeDoc();
    const host = env.doc.createElement('div');
    host.setAttribute('class', 'mine');
    host.appendChild(env.doc.createTextNode('host text'));
    const before = snapshotOf(host);
    const handle = factory.mount(host, study, { reducedMotion: false });
    assert.deepEqual(checkHandle(handle), []);
    assert.equal(host.childNodes.length, 2, 'one frame from the stage');
    assert.equal(host.byClass('sm-stage-pixel').length, 1);
    const log = ctxLog(host);
    assert.ok(log.some((c) => c[0] === 'drawImage'), 'the static layer');
    assert.ok(log.some((c) => c[0] === 'fillRect'), 'the day');
    const bg = env.created.filter((e) => e.tagName.toLowerCase() === 'canvas')[0].getContext('2d').log;
    for (const c of [...bg, ...log]) if (c[0] === 'set' && c[1] === 'fillStyle') assert.match(String(c[2]), /^(#[0-9a-f]{6}|rgba?\([\d., ]+\))$/i, 'a real color');
    assert.equal(host.byClass('sm-factory-plate-tank').length, Object.keys(study.tables).length);
    assert.equal(host.byClass('sm-factory-plate-station').length, STATIONS.length);
    assert.equal(host.byClass('sm-factory-plate-bin').length, BINS.length);
    assert.equal(host.byClass('sm-factory-plate-area').length, 2);
    const world = buildWorld(study);
    const busy = world.rowsByDay.findIndex((rows, d) => d > 0 && rows.length > 0);
    handle.setDay(busy - 1);
    handle.setDay(busy);
    assert.ok(env.pending.size > 0, `a step forward onto day ${busy} animates`);
    handle.follow(study.participants[0].id);
    handle.destroy();
    assert.deepEqual(snapshotOf(host), before, 'the host is as it was');
    assert.equal(env.pending.size, 0, 'no frame left waiting');
    handle.destroy();
    handle.setDay(10);
    handle.follow(study.participants[0].id);
    assert.deepEqual(snapshotOf(host), before);
    assert.deepEqual(env.doc.forbidden, []);
  }
});

test('the view puts no expando properties on any node it makes', () => {
  const { created, handle, settle, click, host } = mounted(datasim, { reducedMotion: false });
  handle.setDay(140);
  handle.setDay(141);
  handle.follow('S0014');
  settle();
  click(binBox(1).x + 3, 100);
  const plain = new Set(Object.keys(createFakeDocument().createElement('div')));
  for (const el of created) {
    for (const k of Object.keys(el)) {
      if (el.tagName.toLowerCase() === 'canvas' && (k === 'getContext' || k === 'ctx')) continue; // the test's own stand-in canvas
      assert.ok(plain.has(k), `${el.tagName}.${k}`);
    }
  }
  assert.ok(host.byTag('button').length > 0);
  handle.destroy();
});

test('setDay gives the same picture and the same plates for a day, whatever came before', () => {
  const draws = (study, days, options = {}) => {
    const { host, handle, settle } = mounted(study, options);
    for (const d of days) {
      handle.setDay(d);
      settle();
    }
    const log = ctxLog(host);
    log.length = 0;
    handle.setDay(days[days.length - 1]);
    const out = { log: log.slice(), plates: host.byClass('sm-factory-plates')[0].textContent };
    handle.destroy();
    return out;
  };
  const straight = draws(tinyStudy(), [60]);
  assert.deepEqual(draws(tinyStudy(), [0, 30, 60]), straight);
  assert.deepEqual(draws(tinyStudy(), [120, 5, 60]), straight);
  assert.deepEqual(draws(tinyStudy(), [59, 60]), straight);
  assert.notDeepEqual(draws(tinyStudy(), [61]), straight);
  const ds = draws(datasim, [200]);
  assert.deepEqual(draws(datasim, [365, 10, 199, 200]), ds);
  // with motion: once a step's walks and cartridges arrive, the frames stop and the picture is the day's
  for (const [study, from, to, want] of [[tinyStudy(), 57, 60, straight], [datasim, 197, 200, ds]]) {
    const { host, handle, pending, settle } = mounted(study, { reducedMotion: false });
    handle.setDay(from);
    for (let d = from + 1; d <= to; d++) handle.setDay(d);
    assert.ok(pending.size > 0);
    const n = settle();
    assert.ok(n > 1 && pending.size === 0, `settled after ${n} frames`);
    const log = ctxLog(host);
    const last = log.lastIndexOf(log.findLast((c) => c[0] === 'setTransform'));
    assert.deepEqual(log.slice(last), want.log);
    assert.equal(host.byClass('sm-factory-plates')[0].textContent, want.plates);
    handle.destroy();
  }
});

test('played at seven days a second, the machine keeps moving and comes to rest on the day\'s picture', () => {
  const ds = (() => {
    const m = mounted(datasim);
    m.handle.setDay(130);
    const log = ctxLog(m.host);
    log.length = 0;
    m.handle.setDay(130);
    const out = log.slice();
    m.handle.destroy();
    return out;
  })();
  const m = mounted(datasim, { reducedMotion: false });
  m.handle.setDay(100);
  let idle = 0;
  for (let d = 101; d <= 130; d++) {
    m.handle.setDay(d);
    for (let t = 0; t < 143; t += 16) {
      if (m.pending.size === 0) idle += 1;
      m.advance(16);
    }
  }
  assert.equal(idle, 0, 'frames ran all the way through');
  m.settle(16, 20000);
  assert.equal(m.pending.size, 0);
  const log = ctxLog(m.host);
  const last = log.lastIndexOf(log.findLast((c) => c[0] === 'setTransform'));
  assert.deepEqual(log.slice(last), ds);
  m.handle.destroy();
});

test('a jump places everyone at rest; only a step forward of one to three days animates', () => {
  const { handle, pending, settle, advance } = mounted(datasim, { reducedMotion: false });
  handle.setDay(100);
  assert.equal(pending.size, 0, 'a jump: nothing moves');
  handle.setDay(101);
  assert.equal(pending.size, 1, 'a step: frames run');
  handle.setDay(101);
  assert.equal(pending.size, 1, 'the same day again: what is in motion runs on');
  settle();
  handle.setDay(102);
  handle.setDay(101);
  assert.equal(pending.size, 0, 'a step back: at rest');
  handle.setDay(101 + MAX_STEP_DAYS);
  assert.equal(pending.size, 1, 'a three-day step animates');
  advance(16);
  handle.setDay(101 + 2 * MAX_STEP_DAYS + 1);
  assert.equal(pending.size, 0, 'a four-day step places everything at rest');
  handle.setDay(101 + 2 * MAX_STEP_DAYS + 2);
  settle();
  assert.equal(pending.size, 0);
  handle.destroy();
  for (const [opts, docOpts] of [[{ reducedMotion: true }, {}], [{ reducedMotion: false }, { frames: false }]]) {
    const m = mounted(datasim, opts, docOpts);
    m.handle.setDay(100);
    m.handle.setDay(101);
    assert.equal(m.pending.size, 0);
    m.handle.destroy();
  }
});

test('tank plates count the rows that have landed, and catch up as cartridges land', () => {
  const m = mounted(datasim, { reducedMotion: false });
  m.handle.setDay(138);
  m.handle.setDay(139);
  const counts = datasimReplay.at(139).counts;
  const plates = m.host.byClass('sm-factory-plate-tank');
  const shown = () => plates.map((p) => Number(p.byClass('sm-factory-plate-count')[0].textContent));
  const early = shown();
  datasimWorld.tanks.forEach((t, i) => assert.ok(early[i] <= counts[t.table], t.table));
  assert.ok(early.some((n, i) => n < counts[datasimWorld.tanks[i].table]), 'some rows still on their way');
  m.settle();
  assert.deepEqual(shown(), datasimWorld.tanks.map((t) => counts[t.table]));
  m.handle.destroy();
});

test('bins and seats show their counts on their plates', () => {
  const m = mounted(datasim);
  m.handle.setDay(365);
  const bins = m.host.byClass('sm-factory-plate-bin').map((p) => Number(p.byClass('sm-factory-plate-count')[0].textContent));
  assert.deepEqual(bins, [32, 56, 10, 1, 1]);
  m.handle.setDay(150);
  const scene = sceneAt(datasimWorld, datasimReplay.at(150));
  const areas = m.host.byClass('sm-factory-plate-area').map((p) => Number(p.byClass('sm-factory-plate-count')[0].textContent));
  assert.deepEqual(areas, [scene.areas.bench, scene.areas.ward]);
  m.handle.destroy();
});

test('people are drawn in their status colors, tanks in their table colors; follow fades the rest and rings them', () => {
  const s = tinyStudy();
  const { host, handle } = mounted(s, { day: 60 });
  const sets = () => ctxLog(host).filter((c) => c[0] === 'set' && c[1] === 'fillStyle').map((c) => c[2]);
  const fills = () => new Set(sets());
  // the factory's own art yellow is the same as the focus color, so count how much of it is drawn
  const yellow = () => ctxLog(host).filter((c, i, log) => c[0] === 'fillRect' && lastFill(log, i) === UI_COLORS.focus).length;
  ctxLog(host).length = 0;
  handle.setDay(60);
  const state = createReplay(s).at(60);
  const f = fills();
  for (const status of new Set(state.statuses.values())) if (status !== 'waiting') assert.ok(f.has(statusColor(status)), status);
  for (const t of Object.keys(s.tables)) if (state.counts[t] > 0) assert.ok(f.has(tableColor(t)), t);
  const plain = yellow();
  ctxLog(host).length = 0;
  handle.follow('P004');
  assert.ok(yellow() > plain + 10, 'the trail and the ring in yellow');
  const alphas = ctxLog(host).filter((c) => c[0] === 'set' && c[1] === 'globalAlpha').map((c) => c[2]);
  assert.ok(alphas.some((a) => a > 0 && a < 0.5), 'everyone else faded');
  ctxLog(host).length = 0;
  handle.follow(null);
  assert.equal(yellow(), plain, 'null stops following');
  handle.destroy();
});

/** The fill color in force at a log entry. */
function lastFill(log, i) {
  for (let k = i; k >= 0; k--) if (log[k][0] === 'set' && log[k][1] === 'fillStyle') return log[k][2];
  return null;
}

test('follow and setDay never send select; clicks on a person and a tank do, the rest show cards', () => {
  const s = tinyStudy();
  const { host, handle, click, move, root } = mounted(s);
  const got = [];
  const off = handle.on('select', (p) => got.push(p));
  handle.setDay(60);
  handle.follow('P003');
  handle.setDay(61);
  handle.follow(null);
  handle.follow('nobody');
  handle.setDay(0);
  handle.setDay(61);
  assert.equal(got.length, 0);

  const world = buildWorld(s);
  const scene = sceneAt(world, createReplay(s).at(61));
  const person = scene.people.find((p) => p.id === 'P005');
  click(person.x, person.y - 2);
  assert.deepEqual(got.pop(), { kind: 'participant', id: 'P005' });
  assert.equal(cardShown(host), false, 'a person click shows no card');

  const tk = world.tankByTable.get('LB');
  click(tk.cx, HALL.tankTop + 20);
  assert.deepEqual(got.pop(), { kind: 'table', id: 'LB' });
  assert.ok(cardShown(host), 'the tank card is pinned');
  assert.match(card(host).textContent, /^LB/);

  const visit = STATIONS.find((x) => x.key === 'visit');
  const g = world.gates[1];
  for (const [x, y, what] of [
    [visit.box[0] + 2, visit.box[1] + 2, /^visits/],
    [binBox(1).x + 3, HALL.floor - 30, /^Completed/],
    [g.x + 1, g.y + 1, /^site S02/],
  ]) {
    click(x, y);
    assert.equal(got.length, 0, `${what} sends nothing`);
    assert.ok(cardShown(host), String(what));
    assert.match(card(host).textContent, what);
  }
  root.dispatch('keydown', { key: 'a' });
  assert.ok(cardShown(host), 'other keys leave it');
  root.dispatch('keydown', { key: 'Escape' });
  assert.equal(cardShown(host), false, 'Escape closes a pinned card');

  move(tk.cx, HALL.tankTop + 20);
  assert.ok(cardShown(host), 'hover shows a card');
  stageCanvas(host).dispatch('mouseleave', {});
  assert.equal(cardShown(host), false);
  for (const p of got) assert.deepEqual(checkSelect(p), []);
  off();
  click(tk.cx, HALL.tankTop + 20);
  assert.equal(got.length, 0, 'off() stops delivery');
  handle.destroy();
});

test('stations, seats, bins and tanks are buttons with labels, and work like the things they name', () => {
  const s = tinyStudy();
  const { host, handle } = mounted(s, { day: 60 });
  const got = [];
  handle.on('select', (p) => got.push(p));
  for (const cls of ['sm-factory-plate-station', 'sm-factory-plate-tank', 'sm-factory-plate-bin', 'sm-factory-plate-area']) {
    for (const b of host.byClass(cls)) {
      assert.equal(b.tagName.toLowerCase(), 'button', cls);
      assert.ok(b.getAttribute('aria-label'), `${cls} has a label`);
    }
  }
  const plate = host.byClass('sm-factory-plate-tank').find((b) => b.byClass('sm-factory-plate-name')[0].textContent === 'AE');
  assert.match(plate.getAttribute('aria-label'), /^Table Raw_AE: \d+ rows by \d{4}-\d{2}-\d{2}, \d+ in the study$/);
  assert.equal(plate.byClass('sm-factory-plate-count')[0].textContent, String(createReplay(s).at(60).counts.Raw_AE));
  plate.dispatch('click', {});
  assert.deepEqual(got.pop(), { kind: 'table', id: 'Raw_AE' });
  assert.ok(cardShown(host));
  assert.match(card(host).textContent, /^Raw_AE/, 'the card has the full name');
  plate.dispatch('click', {});
  assert.equal(cardShown(host), false, 'a second click closes it');
  got.pop();
  const station = host.byClass('sm-factory-plate-station')[0];
  station.dispatch('focus', {});
  assert.ok(cardShown(host), 'focus shows the card');
  station.dispatch('blur', {});
  assert.equal(cardShown(host), false);
  station.dispatch('click', {});
  assert.equal(got.length, 0, 'a station sends nothing');
  host.byClass('sm-factory-plate-bin')[0].dispatch('click', {});
  assert.equal(got.length, 0, 'a bin sends nothing');
  handle.destroy();
});

test('the snapshot stamp and the camera show only when the study has snapshots', () => {
  const fx = mounted(tinyStudy());
  const stamp = fx.host.byClass('sm-factory-stamp')[0];
  fx.handle.setDay(59);
  assert.ok(stamp.hasAttribute('hidden'));
  fx.handle.setDay(60);
  assert.equal(stamp.hasAttribute('hidden'), false);
  assert.match(stamp.textContent, /^SNAPSHOT 1 · as_of \d{4}-\d{2}-\d{2}$/);
  assert.ok(stamp.hasClass('sm-factory-stamp-fresh'));
  fx.handle.setDay(90);
  assert.equal(stamp.hasClass('sm-factory-stamp-fresh'), false);
  fx.handle.destroy();
  const ds = mounted(datasim);
  for (const d of [0, 100, 365]) {
    ds.handle.setDay(d);
    assert.ok(ds.host.byClass('sm-factory-stamp')[0].hasAttribute('hidden'), `datasim day ${d}`);
  }
  ds.handle.destroy();
});

test('a stage given in options must be a pixel stage inside el, and stays after destroy', () => {
  const { doc } = makeDoc();
  const host = doc.createElement('div');
  const elsewhere = doc.createElement('div');
  assert.throws(() => factory.mount(host, tinyStudy(), { stage: createStage(elsewhere, { pixel: true }) }), /must sit inside el/);
  assert.throws(() => factory.mount(host, tinyStudy(), { stage: createStage(host, { pixel: false }) }), /pixel stage/);
  host.removeChild(host.childNodes[0]);
  const stage = createStage(host, { pixel: true });
  stage.root.rect = { left: 0, top: 0, width: 960, height: 600 };
  stage.canvas.style.setProperty('cursor', 'crosshair');
  const handle = factory.mount(host, tinyStudy(), { stage, reducedMotion: true });
  assert.equal(host.childNodes.length, 1, 'no second frame');
  assert.equal(stage.root.byClass('sm-factory-layer').length, 1);
  stage.canvas.dispatch('mousemove', { clientX: 4, clientY: 4 });
  handle.destroy();
  assert.equal(host.childNodes.length, 1, 'the stage stays');
  assert.equal(stage.root.byClass('sm-factory-layer').length, 0, 'the layer goes');
  assert.equal(stage.root.listeners.get('keydown').size, 0, 'the key listener goes');
  assert.equal(stage.canvas.listeners.get('click').size, 0, 'the click listener goes');
  assert.equal(stage.canvas.style.getPropertyValue('cursor'), 'crosshair', 'the host\'s cursor is back');
  stage.destroy();
  assert.throws(() => factory.mount(null, tinyStudy()), TypeError);
  const bad = tinyStudy();
  bad.meta.endDay = -1;
  const h2 = doc.createElement('div');
  assert.throws(() => factory.mount(h2, bad), TypeError);
  assert.throws(() => factory.mount(h2, tinyStudy(), { day: '5' }), TypeError);
  assert.equal(h2.childNodes.length, 0, 'nothing added before the throw');
});

test('two mounts on one page are independent', () => {
  const { doc } = makeDoc();
  const a = doc.createElement('div');
  const b = doc.createElement('div');
  const ha = factory.mount(a, tinyStudy(), { reducedMotion: true });
  const hb = factory.mount(b, tinyStudy(), { reducedMotion: true });
  const before = ctxLog(b).length;
  ha.setDay(70);
  ha.follow('P001');
  assert.equal(ctxLog(b).length, before);
  ha.destroy();
  hb.setDay(30);
  assert.ok(ctxLog(b).length > before);
  hb.destroy();
  assert.deepEqual(doc.forbidden, []);
});

// --- limits found in review -----------------------------------------------------------

test('gates stay on the left wall and above the floor for any number of sites', () => {
  for (const n of [46, 47, 60, 100, 121, 122, 200, 315, 400]) {
    const sites = Array.from({ length: n }, (_, i) => ({ id: `S${i}` }));
    const gates = layoutGates(sites);
    assert.equal(gates.length, n);
    for (const g of gates) {
      assert.ok(g.y >= 57 && g.y + g.h <= HALL.floor, `${n} sites: gate ${g.id} at y ${g.y} stands above the floor`);
      assert.ok(g.x >= 6 && g.x + g.w <= 20, `${n} sites: gate ${g.id} at x ${g.x} stays on the wall`);
      assert.ok(g.exit[1] < HALL.floor, `${n} sites: people leave gate ${g.id} above the floor`);
      assert.equal(g.numbered, false);
    }
    const distinct = Math.min(n, 315);
    for (let i = 0; i < distinct; i++) {
      for (let j = i + 1; j < distinct; j++) assert.ok(!overlap(gates[i], gates[j]), `${n} sites: gates ${i} and ${j} apart`);
    }
  }
});

test('tank plates stay inside the stage and apart, with long names, up to fifty tables', () => {
  const long = ['Randomization', 'OverallResponse', 'ConcomitantMeds', 'AdverseEvents', 'Demographics', 'LabResults'];
  for (const n of [23, 27, 28, 30, 35, 40, 45, 50]) {
    const names = Array.from({ length: n }, (_, i) => `Raw_${long[i % long.length]}${i}`);
    const tanks = layoutTanks(names);
    const plates = platesOf({ tanks, bins: [] }).filter((p) => p.kind === 'tank');
    assert.equal(plates.length, n);
    for (const p of plates) assert.ok(inside(p.box), `${n} tables: ${p.id} at ${JSON.stringify(p.box)}`);
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) assert.ok(!overlap(plates[i].box, plates[j].box), `${n} tables: ${plates[i].id} and ${plates[j].id}`);
    }
    // a plate stays near its tank: under it or beside it, never past a neighbor's neighbor
    const pitch = n > 1 ? tanks[1].cx - tanks[0].cx : 0;
    for (const t of tanks) assert.ok(Math.abs(t.lx - t.cx) <= 2 * pitch, `${n} tables: ${t.table} plate near its tank`);
  }
  // datasim's own plates stand centered under their tanks, as before
  for (const t of datasimWorld.tanks) assert.ok(Math.abs(t.lx - t.cx) < 1, t.table);
});

test('nobody rests under a bin\'s plate, however full the bin', () => {
  const longNames = (o) => binName(o, (s) => `${statusName(s)} (final)`);
  for (const [world, nameOf] of [[datasimWorld, undefined], [buildWorld(datasim, { binName: longNames }), longNames]]) {
    const plates = platesOf(world, nameOf).filter((p) => p.kind === 'bin');
    world.bins.forEach((bin, b) => {
      const plate = plates[b].box;
      assert.equal(bin.clearBelow, plate.y + plate.h, bin.outcome);
      const cap = binCapacity(bin.clearBelow);
      assert.ok(cap >= 60 && cap <= BIN_CAPACITY, `${bin.outcome} holds ${cap}`);
      const seen = new Set();
      for (let k = 0; k < cap; k++) {
        const [x, y] = binSlot(b, k, bin.clearBelow);
        const body = { x: x - 1, y: y - 3, w: 3, h: 4 };
        assert.ok(!overlap(body, plate), `${bin.outcome}: person ${k + 1} at ${x},${y} is under the plate`);
        assert.ok(x - 1 >= bin.x + 1 && x + 1 <= bin.x + bin.w - 2 && y - 3 > HALL.binTop, `${bin.outcome}: person ${k + 1} inside the bin`);
        seen.add(`${x},${y}`);
      }
      assert.equal(seen.size, cap, `${bin.outcome}: one slot each`);
    });
  }
  // with no plate, a bin fills four across all the way up, as before
  assert.equal(binCapacity(), BIN_CAPACITY);
  assert.deepEqual(binSlot(0, 2), [binBox(0).x + 12, HALL.floor - 1]);
  // where people rest comes from the same slots
  const scene = sceneAt(datasimWorld, datasimReplay.at(365));
  for (const p of scene.people) {
    const b = BINS.indexOf(p.place);
    if (b < 0) continue;
    assert.deepEqual([p.x, p.y], binSlot(b, datasimWorld.seats.bin.get(p.id), datasimWorld.bins[b].clearBelow));
  }
  assert.equal(Object.getPrototypeOf(scene.areas), null, 'the seat tally has no prototype');
});

test('riders keep the wheel\'s pace, falls into a bin are quick, and walkers far behind catch up', () => {
  const ride = { x: 0, y: 0, route: [{ x: 100, y: 0, ride: true }] };
  walk(ride, 10, null, 3);
  assert.equal(ride.x, 10 * RIDE_BOOST, 'the catch-up factor does not speed the wheel');
  const fall = { x: 0, y: 0, route: [{ x: 0, y: 100, drop: true }] };
  walk(fall, 10);
  assert.equal(fall.y, 10 * DROP_BOOST);
  const late = { x: 0, y: 0, route: [{ x: 100, y: 0 }] };
  walk(late, 10, null, 3);
  assert.equal(late.x, 30);
  // the last step into a bin is a drop
  const p = datasim.participants.find((x) => x.outcome === 'completed');
  const pts = walkPoints(sceneAt(datasimWorld, datasimReplay.at(p.endDay - 1)).people.find((x) => x.id === p.id), [], sceneAt(datasimWorld, datasimReplay.at(p.endDay)).people.find((x) => x.id === p.id));
  assert.equal(pts[pts.length - 1].drop, true);
  assert.equal(pts.filter((q) => q.drop).length, 1);
});

/** Fill rectangles in the focus color drawn at less than full alpha in the latest paint: the trail's dots. */
function trailDots(log) {
  const start = log.lastIndexOf(log.findLast((c) => c[0] === 'setTransform'));
  let alpha = 1;
  let fill = null;
  const alphas = [];
  for (const c of log.slice(start)) {
    if (c[0] === 'set' && c[1] === 'globalAlpha') alpha = c[2];
    else if (c[0] === 'set' && c[1] === 'fillStyle') fill = c[2];
    else if (c[0] === 'fillRect' && fill === UI_COLORS.focus && alpha < 1) alphas.push(alpha);
  }
  return alphas;
}

test('the follow trail is the way already walked, fading behind the person, and the whole latest walk at rest', () => {
  const p = datasim.participants.find((x) => x.enrollDay != null && x.outcome === 'completed');
  const visit = datasim.events.find((e) => e.participant === p.id && e.type === 'visit' && e.day > p.enrollDay + 10);
  const m = mounted(datasim, { reducedMotion: false });
  m.handle.setDay(visit.day - 1);
  m.handle.follow(p.id);
  m.handle.setDay(visit.day);
  m.advance(16);
  m.advance(16);
  const early = trailDots(ctxLog(m.host));
  m.settle(16, 20000);
  m.handle.setDay(visit.day);
  const full = trailDots(ctxLog(m.host));
  const walked = trailOf(datasimWorld, p.id, visit.day).points;
  assert.ok(walked.length > 10);
  assert.ok(full.length > 40, `the whole walk at rest: ${full.length} dots`);
  assert.ok(early.length < 6, `early in the walk only the start shows: ${early.length} dots`);
  for (const a of full) assert.ok(a >= 0.2 - 1e-9 && a <= 0.8 + 1e-9, `alpha ${a}`);
  assert.ok(full[0] < 0.3 && full[full.length - 1] > 0.7, 'faint at the start, strong at the person');
  m.handle.destroy();
});

test('bin and seat plates count people as they arrive, not as they set off', () => {
  // the first day someone walks into a bin
  let d = 1;
  while (d <= datasim.meta.endDay) {
    const a = sceneAt(datasimWorld, datasimReplay.at(d - 1)).bins;
    const b = sceneAt(datasimWorld, datasimReplay.at(d)).bins;
    if (b.some((x, i) => x.count > a[i].count)) break;
    d += 1;
  }
  const want = sceneAt(datasimWorld, datasimReplay.at(d));
  const m = mounted(datasim, { reducedMotion: false });
  m.handle.setDay(d - 1);
  m.handle.setDay(d);
  const counts = () => m.host.byClass('sm-factory-plate-bin').map((x) => Number(x.byClass('sm-factory-plate-count')[0].textContent));
  const early = counts();
  assert.ok(early.some((n, i) => n < want.bins[i].count), `on day ${d}, before anyone arrives: ${early} against ${want.bins.map((x) => x.count)}`);
  early.forEach((n, i) => assert.ok(n <= want.bins[i].count));
  m.settle(16, 20000);
  assert.deepEqual(counts(), want.bins.map((x) => x.count));
  const areas = m.host.byClass('sm-factory-plate-area').map((x) => Number(x.byClass('sm-factory-plate-count')[0].textContent));
  assert.deepEqual(areas, [want.areas.bench, want.areas.ward]);
  m.handle.destroy();
});

test('on datasim\'s busiest day every row can travel as a cartridge', () => {
  let most = 0;
  for (let d = 0; d <= datasim.meta.endDay; d++) most = Math.max(most, rowsEntering(datasimWorld, d).length);
  assert.ok(most > 140, `the busiest day has ${most} rows`);
  assert.ok(MAX_CARTS >= most + 100, `the cap (${MAX_CARTS}) leaves room for a busy day with others still in flight`);
  assert.ok(MAX_WALKERS >= datasim.participants.length, 'nobody in datasim\'s study is placed without walking');
});
