// The flow chart view: its pure parts (layout, node mapping, visit columns,
// rows by day, the scene for a day, routes, marks, cards) and its mount
// contract, on the fixture and on the vendored datasim study, with a
// stand-in document.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { checkView, checkHandle, checkSelect } from '../core/contract.js';
import { createReplay } from '../core/replay.js';
import { createStage } from '../core/stage.js';
import { createDom } from '../core/dom.js';
import { LANE_ALIASES, statusColor, tableColor } from '../core/palette.js';
import { eventsForParticipant } from '../core/study.js';
import { fromDatasimPrebuilt } from '../adapter/datasim.js';
import * as flow from '../views/flow/index.js';
import { MAX_MARKS, MAX_MINE_MARKS, MAX_GHOSTS, MAX_STEP_DAYS, paceFactor } from '../views/flow/index.js';
import {
  FIG,
  LAYOUT,
  MAX_VISIT_COLUMNS,
  OUTCOME_BLOCKS,
  PASS_NODES,
  TYPE_NODE,
  nodeForType,
  countedAt,
  nodesOfEvents,
  visitsAfterEnrollment,
  barLabel,
  labelBox,
  gridSlot,
  placeOf,
  buildWorld,
  barHeight,
  sceneAt,
  rowsEntering,
  markCurve,
  onCurve,
  moveBetween,
  alongPolyline,
  routeOf,
  trackPoint,
  latestRow,
  rowsOf,
  fairOrder,
  marksToSend,
  ghostsFor,
  hash01,
  fmt,
  TEXT,
  nameLines,
  visitColumnName,
  SPUR_NODES,
  CARD,
  cardPlacement,
  linkCurve,
  barKeyText,
} from '../views/flow/world.js';
import { cardModel, cardNodes, PLACE_TEXT, NODE_TEXT } from '../views/flow/cards.js';
import { trackPath } from '../views/flow/draw.js';
import { VIEWS } from '../views/index.js';
import { tinyStudy } from './fixtures/tiny-study.js';
import { createFakeDocument } from './helpers/fake-dom.js';
import { stripComments } from './helpers/source.js';

const prebuilt = JSON.parse(readFileSync(fileURLToPath(new URL('../vendor/datasim/0.1.0/prebuilt.json', import.meta.url)), 'utf8'));
const datasim = fromDatasimPrebuilt(prebuilt);
const datasimWorld = buildWorld(datasim);
const datasimReplay = createReplay(datasim);
const fixture = tinyStudy();
const fixtureWorld = buildWorld(fixture);
const fixtureReplay = createReplay(fixture);
const BOTH = [
  ['datasim', datasim, datasimWorld, datasimReplay],
  ['fixture', fixture, fixtureWorld, fixtureReplay],
];

// --- helpers ------------------------------------------------------------------

/** A fake document with a manual frame clock. */
function makeDoc({ frames = true } = {}) {
  const doc = createFakeDocument();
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

/** Mount on a fresh host. */
function mounted(study, options = {}, docOptions = {}) {
  const env = makeDoc(docOptions);
  const host = env.doc.createElement('div');
  const handle = flow.mount(host, study, { reducedMotion: true, ...options });
  const chart = host.byClass('sm-flow-svg')[0];
  const root = host.byClass('sm-stage')[0];
  const circle = (id) => host.byClass('sm-flow-person')[study.participants.findIndex((p) => p.id === id)];
  const target = (label) => host.findAll((c) => (c.getAttribute('aria-label') || '').startsWith(label))[0];
  const click = (node) => chart.dispatch('click', { target: node });
  const over = (node) => chart.dispatch('mouseover', { target: node });
  return { ...env, host, handle, chart, root, circle, target, click, over };
}

const card = (host) => host.byClass('sm-flow-card')[0];
const cardShown = (host) => !card(host).hasAttribute('hidden');

/** A node as a plain tree, to compare before and after. */
function snapshotOf(node) {
  if (node.nodeType === 3) return node.data;
  return {
    tag: node.tagName,
    attrs: Array.from(node.attributes.entries()),
    style: Array.from(node.style.props.entries()),
    kids: node.childNodes.map(snapshotOf),
  };
}

const overlaps = (a, b, pad = 0) => a.x0 < b.x1 + pad && b.x0 < a.x1 + pad && a.y0 < b.y1 + pad && b.y0 < a.y1 + pad;

/** The box a grid of circles can take, from its first slot to its last. */
function gridBox(grid, radius, slots) {
  const n = Math.max(1, Math.min(slots, grid.cap));
  const pts = [gridSlot(grid, 0), gridSlot(grid, Math.min(n, grid.cols) - 1), gridSlot(grid, n - 1)];
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return { x0: Math.min(...xs) - radius, x1: Math.max(...xs) + radius, y0: Math.min(...ys) - radius, y1: Math.max(...ys) + radius };
}

// --- layout ---------------------------------------------------------------------------

test('the layout fits 960 x 600, and no two labels overlap, on both studies', () => {
  for (const [name, , world] of BOTH) {
    assert.ok(world.labels.length > 40, `${name}: labels`);
    const boxes = world.labels.map((l) => ({ l, b: labelBox(l) }));
    for (const { l, b } of boxes) {
      assert.ok(b.x0 >= 0 && b.x1 <= FIG.width && b.y0 >= 0 && b.y1 <= FIG.height, `${name}: ${l.id} inside the stage`);
    }
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        assert.ok(!overlaps(boxes[i].b, boxes[j].b), `${name}: ${boxes[i].l.id} and ${boxes[j].l.id} overlap`);
      }
    }
    // the grids: inside the stage, clear of each other and of every label, at their fullest
    const grids = [];
    for (const p of world.places.values()) grids.push([`place ${p.key}`, gridBox(p.grid, p.radius, p.maxHere)]);
    for (const b of world.blocks.values()) {
      grids.push([`block ${b.key}`, gridBox(b.grid, b.radius, b.total)]);
      assert.ok(b.total <= b.grid.cap, `${name}: block ${b.key} has a slot for each of its ${b.total}`);
    }
    for (const p of world.places.values()) assert.ok(p.maxHere <= p.grid.cap, `${name}: ${p.key} has a slot for each of its ${p.maxHere}`);
    for (const [k, g] of grids) {
      assert.ok(g.x0 >= 0 && g.x1 <= FIG.width && g.y0 >= 0 && g.y1 <= FIG.height, `${name}: ${k} inside`);
      for (const { l, b } of boxes) assert.ok(!overlaps(g, b), `${name}: ${k} and label ${l.id}`);
    }
    for (let i = 0; i < grids.length; i++) {
      for (let j = i + 1; j < grids.length; j++) assert.ok(!overlaps(grids[i][1], grids[j][1]), `${name}: ${grids[i][0]} and ${grids[j][0]}`);
    }
    // bars, nodes and the strip stay on the stage and in their bands
    for (const b of world.bars) assert.ok(b.x >= 0 && b.x + b.w <= FIG.width);
    for (const n of world.nodes.values()) assert.ok(n.x - 5 >= 0 && n.x + 5 <= FIG.width);
    assert.ok(LAYOUT.spine < LAYOUT.node && LAYOUT.node < LAYOUT.barTop && LAYOUT.barBase < LAYOUT.stripTop && LAYOUT.stripTicks < FIG.height);
    assert.ok(world.lastX < LAYOUT.trackEnd && LAYOUT.trackEnd < LAYOUT.dispX0);
  }
});

test('one bar per raw table, labeled short, in one row when they fit and two when they do not', () => {
  assert.equal(datasimWorld.bars.length, 23);
  assert.equal(fixtureWorld.bars.length, 6);
  assert.deepEqual(datasimWorld.bars.map((b) => b.table).sort(), Object.keys(datasim.tables).sort());
  assert.equal(barLabel('Raw_OverallResponse'), 'OverallRes.');
  assert.equal(barLabel('Raw_AE'), 'AE');
  assert.equal(barLabel('LB'), 'LB');
  assert.ok(datasimWorld.bars.some((b) => b.row === 1), 'datasim: two rows');
  assert.ok(fixtureWorld.bars.every((b) => b.row === 0), 'fixture: one row');
  const xs = datasimWorld.bars.map((b) => b.cx);
  for (let i = 1; i < xs.length; i++) assert.ok(xs[i] - xs[i - 1] >= 38, 'about 40 apart');
  // bars stand in the order of their writers, so links cross less
  const writer = (b) => datasimWorld.sources.get(datasimWorld.links.filter((l) => l.table === b.table).sort((x, y) => y.rows - x.rows)[0].source).anchor[0];
  for (let i = 1; i < datasimWorld.bars.length; i++) assert.ok(writer(datasimWorld.bars[i - 1]) <= writer(datasimWorld.bars[i]));
});

test('visit columns come from the visits after enrollment, in each participant\'s order, capped at eight', () => {
  assert.equal(datasimWorld.columns, 7, 'datasim: at most 7 visits after enrollment');
  assert.equal(fixtureWorld.columns, 3);
  assert.deepEqual(datasimWorld.placeKeys, ['pool', 'screening', 'enrollment', 'v1', 'v2', 'v3', 'v4', 'v5', 'v6', 'v7']);
  const v = visitsAfterEnrollment(datasim);
  for (const [pid, list] of v) {
    const p = datasim.participants.find((x) => x.id === pid);
    for (let i = 0; i < list.length; i++) {
      assert.ok(list[i].day >= p.enrollDay);
      if (i) assert.ok(list[i].day >= list[i - 1].day);
    }
  }
  // the names the data gives each column, as they are
  assert.deepEqual(Array.from(datasimWorld.visitNames.get(1).keys()), ['VISIT 1']);
  assert.deepEqual(Array.from(datasimWorld.visitNames.get(7).keys()), ['Follow-up']);
  // a study with more visits than columns folds the rest into the last
  const many = tinyStudy();
  const p = many.participants.find((x) => x.outcome === 'ongoing' && x.enrollDay != null);
  for (let k = 0; k < 12; k++) {
    many.events.push({ id: `XV${k}`, parent: null, type: 'visit', workflow: 'visit', day: p.enrollDay + k, participant: p.id, site: p.site });
  }
  const w = buildWorld(many);
  assert.equal(w.columns, MAX_VISIT_COLUMNS);
  assert.equal(w.places.get(`v${MAX_VISIT_COLUMNS}`).name, `Visit ${MAX_VISIT_COLUMNS}+`);
  const late = sceneAt(w, createReplay(many).at(p.enrollDay + 11)).people.find((x) => x.id === p.id);
  assert.equal(late.place, `v${MAX_VISIT_COLUMNS}`);
  assert.equal(placeOf(p, 'on-treatment', 12, 8, 50, 120), 'v8');
  assert.equal(placeOf(p, 'on-treatment', 0, 8, 50, 120), 'enrollment');
  assert.equal(placeOf(p, 'enrolled', 3, 0, 50, 120), 'enrollment', 'no visit columns at all');
});

// --- the node mapping ---------------------------------------------------------------

test('every datasim event type writes from a node, and the counted types are the ones named', () => {
  const of = nodesOfEvents(datasim);
  const byType = new Map();
  for (const e of datasim.events) {
    if (!byType.has(e.type)) byType.set(e.type, new Set());
    byType.get(e.type).add(of.get(e.id));
  }
  const one = (type) => Array.from(byType.get(type)).sort().join(' ');
  const want = {
    study: 'setup',
    site: 'setup',
    participant: 'screening',
    ie: 'screening',
    baseline: 'screening',
    enrollment: 'enrollment',
    randomization: 'enrollment',
    visit: 'screening visits',
    lab_panel: 'lab',
    lab: 'lab',
    pk: 'lab',
    ae: 'ae',
    conmed: 'ae',
    anticancer: 'ae',
    pd: 'pd',
    entry: 'entry',
    datachg: 'change',
    query: 'query',
    treatment_end: 'tend',
    study_end: 'send',
    consent: 'send',
    death: 'death',
  };
  assert.deepEqual(Array.from(byType.keys()).sort(), Object.keys(want).sort(), 'every datasim type is mapped here');
  for (const [type, key] of Object.entries(want)) assert.equal(one(type), key, type);
  for (const type of Object.keys(want)) {
    if (type !== 'consent') assert.ok(Object.hasOwn(TYPE_NODE, type), `${type} is named in TYPE_NODE`);
  }
  // a visit before the participant's enrollment day (or by someone never enrolled) writes from screening
  const people = new Map(datasim.participants.map((p) => [p.id, p]));
  for (const e of datasim.events) {
    if (e.type !== 'visit') continue;
    const p = people.get(e.participant);
    assert.equal(of.get(e.id), p.enrollDay == null || e.day < p.enrollDay ? 'screening' : 'visits', e.id);
  }
  // the palette's aliases go where their lanes go
  for (const [alias, lane] of Object.entries(LANE_ALIASES)) assert.equal(nodeForType(alias), nodeForType(lane), alias);
  assert.equal(nodeForType('consent'), null, 'consent follows its parent');
  assert.equal(nodeForType('toString'), null, 'no inherited names');
  // counted types
  assert.equal(countedAt('lab_panel'), 'lab');
  assert.equal(countedAt('lab'), null, 'lab results write from labs but are not counted as events there');
  assert.equal(countedAt('conmed'), null);
  assert.equal(countedAt('ae'), 'ae');
  assert.equal(countedAt('consent'), null);
  for (const n of PASS_NODES) for (const t of n.counts) assert.equal(nodeForType(t), n.key, `${t} writes from where it counts`);
  // datasim's totals, from its own event log
  const count = (types) => datasim.events.filter((e) => types.includes(e.type)).length;
  for (const n of PASS_NODES) assert.equal(datasimWorld.nodes.get(n.key).total, count(n.counts), n.key);
  // the fixture uses the palette's own lane names; death writes its adverse event row
  const fx = nodesOfEvents(fixture);
  for (const e of fixture.events) assert.ok(fx.get(e.id), e.id);
  // an unknown type with no parent: screening for a participant's event, else the study set-up
  const odd = tinyStudy();
  odd.events.push({ id: 'X1', parent: null, type: 'mystery', workflow: 'w', day: 3, participant: null, site: null });
  odd.events.push({ id: 'X2', parent: 'E104', type: 'mystery', workflow: 'w', day: 20, participant: 'P001', site: 'S01' });
  odd.events.push({ id: 'X3', parent: null, type: 'mystery', workflow: 'w', day: 20, participant: 'P001', site: 'S01' });
  const oddOf = nodesOfEvents(odd);
  assert.equal(oddOf.get('X1'), 'setup');
  assert.equal(oddOf.get('X2'), 'visits');
  assert.equal(oddOf.get('X3'), 'screening');
});

// --- rows, scene and routes ------------------------------------------------------------------

test('bar counts equal the replay\'s counts, every day, on both studies', () => {
  for (const [name, , world, replay] of BOTH) {
    const sum = new Map();
    for (let d = 0; d <= replay.lastDay; d++) {
      for (const e of rowsEntering(world, d)) sum.set(e.table, (sum.get(e.table) || 0) + 1);
      const state = replay.at(d);
      const scene = sceneAt(world, state);
      for (const b of scene.bars) {
        assert.equal(b.count, state.counts[b.table], `${name}: ${b.table} on day ${d}`);
        assert.equal(sum.get(b.table) || 0, state.counts[b.table], `${name}: ${b.table} rows entering by day ${d}`);
        assert.equal(b.total, state.totals[b.table]);
      }
      assert.equal(scene.rows, Object.values(state.counts).reduce((a, b) => a + b, 0), `${name}: strip rows on day ${d}`);
    }
  }
  assert.deepEqual(rowsEntering(datasimWorld, -1), []);
  assert.equal(barHeight(0, 10), 0);
  assert.equal(barHeight(10, 10), LAYOUT.barBase - LAYOUT.barTop);
  assert.equal(barHeight(1, 100000), 1, 'at least 1 once a table has a row');
  assert.equal(barHeight(5, 0), LAYOUT.barBase - LAYOUT.barTop, 'a zero total does not divide by zero');
  assert.equal(barHeight(0, 0), 0);
});

// each bar fills against its own table's total, not the largest table's
const barRect = (m, table) => m.target(`Table ${table}:`).byClass('sm-flow-bar')[0];
const r1 = (v) => Math.round(v * 10) / 10;

test('each bar fills against its own table total: full on the last day, rows over total before', () => {
  const full = LAYOUT.barBase - LAYOUT.barTop;
  for (const [name, study, world, replay] of BOTH) {
    const m = mounted(study);
    m.handle.setDay(replay.lastDay);
    for (const b of world.bars) {
      const h = Number(barRect(m, b.table).getAttribute('height'));
      assert.equal(h, b.total > 0 ? r1(full) : 0, `${name}: ${b.table} on the last day`);
    }
    const mid = Math.floor(replay.lastDay / 2);
    m.handle.setDay(mid);
    for (const b of world.bars) {
      const n = replay.at(mid).counts[b.table] || 0;
      const h = Number(barRect(m, b.table).getAttribute('height'));
      assert.equal(h, r1(barHeight(n, b.total)), `${name}: ${b.table} mid-study`);
      if (b.total > 0 && n > 0) assert.ok(Math.abs(h - (full * n) / b.total) <= 1, `${name}: ${b.table} is rows so far over its own total`);
    }
    m.handle.destroy();
  }
});

test('the followed participant\'s part never exceeds its bar, on the same per-table scale', () => {
  const m = mounted(datasim);
  m.handle.follow('S0014');
  for (const d of [100, 200, datasimReplay.lastDay]) {
    m.handle.setDay(d);
    for (const b of datasimWorld.bars) {
      const g = m.target(`Table ${b.table}:`);
      const bar = Number(g.byClass('sm-flow-bar')[0].getAttribute('height'));
      const mine = Number(g.byClass('sm-flow-mine')[0].getAttribute('height'));
      assert.ok(mine <= bar + 1e-9, `${b.table} day ${d}: ${mine} within ${bar}`);
      const theirs = Math.min(datasimReplay.at(d).counts[b.table] || 0, rowsOf(datasimWorld, b.table, 'S0014', d));
      assert.equal(mine, theirs > 0 ? r1(Math.max(1.5, barHeight(theirs, b.total))) : 0, `${b.table} day ${d}`);
    }
  }
  m.handle.destroy();
});

test('a table with no rows draws an empty bar and nothing throws', () => {
  const study = tinyStudy();
  const last = Object.keys(study.tables).pop();
  study.tables = { ...study.tables, [last]: { ...study.tables[last], rows: [] } };
  const world = buildWorld(study);
  const empty = world.bars.find((b) => b.total === 0);
  assert.ok(empty, 'one table is empty');
  const m = mounted(study);
  m.handle.setDay(createReplay(study).lastDay);
  assert.equal(Number(barRect(m, empty.table).getAttribute('height')), 0);
  m.handle.destroy();
});

test('the scene for a day does not depend on the days before it', () => {
  const direct = sceneAt(fixtureWorld, fixtureReplay.at(60));
  for (const d of [0, 120, 30, 59, 61]) sceneAt(fixtureWorld, fixtureReplay.at(d));
  assert.deepEqual(sceneAt(fixtureWorld, fixtureReplay.at(60)), direct);
  assert.deepEqual(sceneAt(buildWorld(fixture), createReplay(fixture).at(60)), direct);
  assert.notDeepEqual(sceneAt(fixtureWorld, fixtureReplay.at(61)), direct);
  const ds = sceneAt(datasimWorld, datasimReplay.at(200));
  for (const d of [365, 0, 199, 201]) sceneAt(datasimWorld, datasimReplay.at(d));
  assert.deepEqual(sceneAt(datasimWorld, datasimReplay.at(200)), ds);
});

test('every participant rests in the block of their outcome on the last day, and in none before their end day', () => {
  for (const [name, study, world, replay] of BOTH) {
    const scenes = Array.from({ length: replay.lastDay + 1 }, (_, d) => sceneAt(world, replay.at(d)));
    const last = scenes[replay.lastDay];
    for (const p of study.participants) {
      const at = last.people.find((x) => x.id === p.id);
      assert.equal(at.place, p.outcome, `${name}: ${p.id} on the last day`);
      const b = world.blocks.get(p.outcome);
      assert.ok(at.x >= b.hit.x && at.x <= b.hit.x + b.hit.w && at.y >= b.hit.y && at.y <= b.hit.y + b.hit.h, `${name}: ${p.id} inside its block`);
      const end = p.endDay ?? replay.lastDay;
      for (let d = 0; d < end; d++) {
        const q = scenes[d].people.find((x) => x.id === p.id);
        assert.ok(!OUTCOME_BLOCKS.includes(q.place), `${name}: ${p.id} in ${q.place} on day ${d}, before ${end}`);
      }
      for (let d = end; d <= replay.lastDay; d++) assert.equal(scenes[d].people.find((x) => x.id === p.id).place, p.outcome);
    }
    for (const o of OUTCOME_BLOCKS) {
      assert.equal(last.here.get(o), study.participants.filter((p) => p.outcome === o).length, `${name}: ${o}`);
      assert.equal(world.blocks.get(o).total, last.here.get(o));
    }
  }
});

test('before their outcome, participants rest by their status and their latest visit', () => {
  for (const d of [0, 60, 120, 200, 300]) {
    const state = datasimReplay.at(d);
    const scene = sceneAt(datasimWorld, state);
    for (const q of scene.people) {
      const p = datasim.participants.find((x) => x.id === q.id);
      const status = state.statuses.get(q.id);
      if (status === 'waiting') assert.equal(q.place, 'pool');
      else if (status === 'screening') assert.equal(q.place, 'screening');
      else if (status === 'enrolled' || status === 'on-treatment') {
        const n = (datasimWorld.visitDays.get(p.id) || []).filter((x) => x <= d).length;
        assert.equal(q.place, n ? `v${Math.min(n, datasimWorld.columns)}` : 'enrollment', `${q.id} on day ${d}`);
      }
    }
    let total = 0;
    for (const n of scene.here.values()) total += n;
    assert.equal(total, datasim.participants.length, 'everyone is somewhere');
  }
});

test('a followed participant\'s route runs through their places and to the nodes of their real events', () => {
  const p = datasim.participants.find((x) => x.outcome === 'completed');
  const r = routeOf(datasimWorld, p.id, datasimReplay.lastDay);
  assert.deepEqual(r.places.slice(0, 3), ['pool', 'screening', 'enrollment']);
  assert.equal(r.places[r.places.length - 1], 'completed');
  const visits = datasimWorld.visitDays.get(p.id).length;
  assert.equal(r.places.filter((k) => k.startsWith('v')).length, Math.min(visits, datasimWorld.columns));
  const types = new Set(eventsForParticipant(datasim, p.id).map((e) => datasimWorld.nodeOf.get(e.id)));
  for (const s of r.spurs) {
    assert.ok(types.has(s.node), `${s.node} comes from their events`);
    assert.ok(datasimWorld.places.has(s.from) || datasimWorld.blocks.has(s.from), s.from);
  }
  assert.equal(new Set(r.spurs.map((s) => s.node)).size, r.spurs.length, 'one spur a node');
  assert.ok(r.points.length >= r.places.length);
  // before screening: nothing; part way: only what has happened
  assert.deepEqual(routeOf(datasimWorld, p.id, p.screenDay - 1), { places: [], spurs: [], points: [] });
  const mid = routeOf(datasimWorld, p.id, p.enrollDay);
  assert.ok(mid.spurs.every((s) => s.day <= p.enrollDay));
  assert.ok(!mid.places.includes('completed'));
  assert.deepEqual(routeOf(datasimWorld, 'nobody', 100).places, []);
});

test('circles move along the track; marks fly down their link to their bar', () => {
  const w = fixtureWorld;
  const pool = { place: 'pool', x: 40, y: 170 };
  const v1 = { place: 'v1', x: w.places.get('v1').x, y: 160 };
  const pts = moveBetween(w, pool, v1);
  assert.deepEqual(pts[0], [w.places.get('pool').x, LAYOUT.spine]);
  assert.deepEqual(pts[pts.length - 1], [v1.x, v1.y]);
  const blk = { place: 'completed', x: 800, y: 70 };
  const toBlock = moveBetween(w, v1, blk);
  assert.ok(toBlock.some((p) => p[0] === LAYOUT.trackEnd && p[1] === LAYOUT.spine), 'along to the end of the track');
  assert.deepEqual(moveBetween(w, v1, { ...v1, x: v1.x + 7 }), [[v1.x + 7, v1.y]], 'a shuffle inside a place goes straight');
  assert.deepEqual(alongPolyline([[0, 0], [10, 0], [10, 10]], 0.5), [10, 0]);
  const entry = rowsEntering(w, 14)[0];
  const c = markCurve(w, entry);
  assert.deepEqual(onCurve(c, 0), w.sources.get(entry.node).anchor);
  const end = onCurve(c, 1);
  const bar = w.barByTable.get(entry.table);
  assert.ok(Math.abs(end[0] - bar.cx) <= bar.w / 2 && end[1] === LAYOUT.barTop - 2);
  assert.deepEqual(markCurve(w, entry), c, 'always the same place');
  assert.equal(hash01('a'), hash01('a'));
  assert.ok(hash01('a') >= 0 && hash01('a') < 1);
  assert.equal(fmt(1234567), '1,234,567');
});

test('marks: at most 160 in flight, shared fairly, except the followed participant\'s; ghosts at most 40', () => {
  const day = datasimWorld.rowsByDay.reduce((best, rows, d) => (rows.length > datasimWorld.rowsByDay[best].length ? d : best), 0);
  const rows = rowsEntering(datasimWorld, day);
  assert.ok(rows.length > MAX_MARKS, `day ${day} is busy`);
  const sent = marksToSend(rows, 0, null, { max: MAX_MARKS, maxMine: MAX_MINE_MARKS, turn: day });
  assert.equal(sent.length, MAX_MARKS);
  const tables = new Set(sent.map((s) => s.entry.table));
  assert.equal(tables.size, new Set(rows.map((r) => r.table)).size, 'every table gets a share');
  assert.equal(marksToSend(rows, MAX_MARKS, null, { max: MAX_MARKS, maxMine: MAX_MINE_MARKS }).length, 0);
  const pid = rows.find((r) => r.participant).participant;
  const mine = rows.filter((r) => r.participant === pid).length;
  const full = marksToSend(rows, MAX_MARKS, pid, { max: MAX_MARKS, maxMine: MAX_MINE_MARKS, mine: 0 });
  assert.equal(full.length, Math.min(mine, MAX_MINE_MARKS), 'the followed participant\'s still fly');
  assert.ok(full.every((s) => s.mine));
  const order = fairOrder([1, 2, 3, 4, 5, 6], (n) => (n <= 3 ? 'a' : 'b'), (n) => n % 2);
  assert.deepEqual(order.slice(0, 2).map((n) => (n <= 3 ? 'a' : 'b')).sort(), ['a', 'b']);
  assert.equal(order.length, 6);
  for (let d = 0; d <= datasimReplay.lastDay; d++) {
    const g = ghostsFor(datasimWorld, datasimReplay.at(d).events, MAX_GHOSTS, d);
    assert.ok(g.length <= MAX_GHOSTS);
  }
  assert.equal(paceFactor(2), 1);
  assert.equal(paceFactor(1000), 3);
});

test('a table card shows real columns, the latest row by the day, the count, and the followed participant\'s share', () => {
  const day = 200;
  const state = datasimReplay.at(day);
  const scene = sceneAt(datasimWorld, state);
  const table = 'Raw_AE';
  const t = datasim.tables[table];
  const p = datasim.participants.find((x) => rowsOf(datasimWorld, table, x.id, day) > 0);
  const model = cardModel(datasimWorld, state, scene, { kind: 'table', id: table }, { follow: p.id });
  assert.equal(model.title, table);
  const text = model.lines.map((l) => l.join(' ')).join('\n');
  assert.match(text, new RegExp(`rows ${fmt(state.counts[table])} by ${state.date}, ${fmt(t.rows.length)} in the study`));
  assert.match(text, new RegExp(`${rowsOf(datasimWorld, table, p.id, day)} of them belong to ${p.id}`));
  assert.match(text, new RegExp(`columns ${t.columns.length}: ${t.columns.join(', ')}`));
  const latest = latestRow(datasimWorld, table, day);
  assert.ok(latest.day <= day);
  assert.ok(t.rows.some((r) => JSON.stringify(r) === JSON.stringify(latest.values)), 'a real row');
  assert.deepEqual(model.row.pairs.map((x) => x[0]), t.columns.slice(0, 12));
  assert.deepEqual(model.row.pairs.map((x) => x[1]), latest.values.slice(0, 12).map((v) => (v == null ? '' : String(v))));
  // marks still in flight are not counted yet
  const arriving = cardModel(datasimWorld, state, scene, { kind: 'table', id: table }, { inFlight: new Map([[table, 2]]) });
  assert.match(arriving.lines[0][1], /\(2 arriving\)/);
  assert.equal(latestRow(datasimWorld, table, 0), null);
});

test('every card kind builds from the study, and place and node cards say only general things', () => {
  const state = datasimReplay.at(250);
  const scene = sceneAt(datasimWorld, state);
  const hits = [
    { kind: 'person', id: datasim.participants[0].id },
    ...datasimWorld.placeKeys.map((id) => ({ kind: 'place', id })),
    { kind: 'visits', id: 'visits' },
    ...OUTCOME_BLOCKS.map((id) => ({ kind: 'block', id })),
    ...PASS_NODES.map((n) => ({ kind: 'node', id: n.key })),
  ];
  const doc = createFakeDocument();
  const { h } = createDom(doc);
  for (const hit of hits) {
    const model = cardModel(datasimWorld, state, scene, hit);
    assert.ok(model && model.title, `${hit.kind} ${hit.id}`);
    const nodes = cardNodes(h, model);
    assert.ok(nodes.length >= 2);
  }
  assert.equal(cardModel(datasimWorld, state, scene, { kind: 'node', id: 'nope' }), null);
  assert.equal(cardModel(datasimWorld, state, scene, { kind: 'weird', id: 'x' }), null);
  for (const [k, text] of [...Object.entries(PLACE_TEXT), ...Object.entries(NODE_TEXT)]) {
    assert.doesNotMatch(text, /\d|datasim says|level|calls|appends|generator|illustrative/i, k);
  }
  assert.deepEqual(Object.keys(NODE_TEXT).sort(), PASS_NODES.map((n) => n.key).sort());
  for (const o of OUTCOME_BLOCKS) assert.ok(PLACE_TEXT[o], o);
  const visitCard = cardModel(datasimWorld, state, scene, { kind: 'place', id: 'v5' });
  assert.match(visitCard.lines.map((l) => l.join(' ')).join('\n'), /VISIT 5 \(61\), End of Treatment \(3\)/);
});

// --- the source keeps no made-up values and no HTML strings ------------------------------

test('the view carries none of the design sketch\'s invented values, and builds no markup from strings', () => {
  const dir = fileURLToPath(new URL('../views/flow/', import.meta.url));
  const files = readdirSync(dir).filter((f) => f.endsWith('.js') || f.endsWith('.css'));
  assert.deepEqual(files.sort(), ['cards.js', 'draw.js', 'flow.css', 'index.js', 'world.js']);
  const invented = [
    'AE_TERMS', 'LABS', 'PDS', 'illustrative', 'generator', 'rowValues', 'COLUMNS', 'TABLE_ORDER', 'subjid\\(', 'generateStudy',
    'createLedger', 'SM_DATA', 'StudyMachine', 'StudyFlow', 'studyFlowPage', 'wfInfo', 'wfLabel', 'location', 'visit_schedule',
    'datasim says', 'Nausea', 'Fatigue', 'Headache', 'Ondansetron', 'Filgrastim', 'HGB', 'WBC', 'Visit window',
    'Lab sample missed', 'Dose held', 'Sudden death', 'Lost to Follow-Up', 'Okabe', 'raw_ie', 'raw_lb', 'Math\\.random',
  ];
  for (const f of files) {
    const src = readFileSync(dir + f, 'utf8');
    for (const word of invented) assert.ok(!new RegExp(`\\b${word}`).test(src), `${f} has ${word}`);
    if (f.endsWith('.js')) {
      const code = stripComments(src);
      assert.doesNotMatch(code, /innerHTML|outerHTML|insertAdjacentHTML|createContextualFragment|DOMParser/, `${f} builds markup from strings`);
      assert.doesNotMatch(code, /['"`]\s*<[a-z]/i, `${f} has a string of markup`);
      assert.doesNotMatch(code, /\b(?:setTimeout|setInterval|requestIdleCallback|queueMicrotask)\b/, `${f} uses a timer`);
      assert.doesNotMatch(code, /\.__\w+|\['__|\b__\w+\s*=/, `${f} sets an expando`);
      assert.doesNotMatch(code, /\b(?:document|window|globalThis|localStorage|sessionStorage|fetch|eval)\b/, `${f} reaches the page`);
      assert.doesNotMatch(code, /addEventListener\(\s*['"](?:resize|scroll|keyup)['"]/, `${f} listens to the page`);
    }
  }
});

test('the stylesheet keeps to the view\'s own classes', () => {
  const css = readFileSync(fileURLToPath(new URL('../views/flow/flow.css', import.meta.url)), 'utf8');
  const rules = css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@media[^{]*\{/g, '').split('}');
  for (const rule of rules) {
    const sel = rule.split('{')[0].trim();
    if (!sel) continue;
    for (const part of sel.split(',')) assert.match(part.trim(), /^\.sm-flow-/, `selector ${part.trim()}`);
  }
  assert.doesNotMatch(css, /#[a-z][\w-]*\s*[{,]/i, 'no id selectors');
});

// --- the mount contract ---------------------------------------------------------------

test('the module has the shape of a view and is registered after the subway map', () => {
  assert.deepEqual(checkView(flow), []);
  assert.equal(flow.meta.id, 'flow');
  assert.equal(flow.meta.pixel, false);
  assert.equal(flow.meta.version, 0);
  assert.ok(Object.isFrozen(flow.meta));
  const i = VIEWS.findIndex((v) => v.view === flow);
  assert.equal(i, 3);
  assert.equal(VIEWS[i - 1].view.meta.id, 'subway');
  assert.equal(VIEWS[i].css, 'flow/flow.css');
});

test('mount draws an SVG on a vector stage, and destroy leaves the element as it found it', () => {
  for (const study of [tinyStudy(), datasim]) {
    const env = makeDoc();
    const host = env.doc.createElement('div');
    host.setAttribute('class', 'mine');
    host.appendChild(env.doc.createTextNode('host text'));
    const before = snapshotOf(host);
    const handle = flow.mount(host, study, { reducedMotion: false });
    assert.deepEqual(checkHandle(handle), []);
    assert.equal(host.childNodes.length, 2, 'one frame from the stage');
    assert.equal(host.byClass('sm-stage-vector').length, 1);
    const chart = host.byClass('sm-flow-svg')[0];
    assert.equal(chart.getAttribute('viewBox'), '0 0 960 600');
    assert.equal(chart.namespaceURI, 'http://www.w3.org/2000/svg');
    assert.ok(within(host.byClass('sm-stage')[0], chart), 'inside the stage root');
    assert.equal(host.byClass('sm-flow-table').length, Object.keys(study.tables).length);
    assert.equal(host.byClass('sm-flow-node').length, PASS_NODES.length);
    assert.equal(host.byClass('sm-flow-block').length, OUTCOME_BLOCKS.length);
    assert.equal(host.byClass('sm-flow-person').length, study.participants.length);
    // no ids anywhere, and every focusable thing has a name
    for (const n of host.findAll(() => true)) assert.equal(n.getAttribute('id'), null);
    for (const g of host.byClass('sm-flow-target')) {
      assert.equal(g.getAttribute('tabindex'), '0');
      assert.ok(g.getAttribute('aria-label'));
    }
    const world = buildWorld(study);
    const busy = world.rowsByDay.findIndex((rows, d) => d > 0 && rows.length > 0);
    handle.setDay(busy - 1);
    handle.setDay(busy);
    assert.ok(env.pending.size > 0, `a step forward onto day ${busy} animates`);
    env.advance(16);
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

function within(el, node) {
  for (let n = node; n; n = n.parentNode) if (n === el) return true;
  return false;
}

test('setDay gives the same chart for a day, whatever came before', () => {
  const chartAt = (study, days, options = {}) => {
    const m = mounted(study, options);
    for (const d of days) {
      m.handle.setDay(d);
      m.settle();
    }
    const out = snapshotOf(m.chart);
    m.handle.destroy();
    return out;
  };
  const straight = chartAt(tinyStudy(), [60]);
  assert.deepEqual(chartAt(tinyStudy(), [0, 30, 60]), straight);
  assert.deepEqual(chartAt(tinyStudy(), [120, 5, 60]), straight);
  assert.deepEqual(chartAt(tinyStudy(), [59, 60]), straight);
  assert.notDeepEqual(chartAt(tinyStudy(), [61]), straight);
  const ds = chartAt(datasim, [200]);
  assert.deepEqual(chartAt(datasim, [365, 10, 199, 200]), ds);
  // with motion: once a step's moves and marks arrive, the frames stop and the chart is the day's
  for (const [study, from, to, want] of [[tinyStudy(), 57, 60, straight], [datasim, 197, 200, ds]]) {
    const m = mounted(study, { reducedMotion: false });
    m.handle.setDay(from);
    for (let d = from + 1; d <= to; d++) m.handle.setDay(d);
    assert.ok(m.pending.size > 0);
    const n = m.settle();
    assert.ok(n > 1 && m.pending.size === 0, `settled after ${n} frames`);
    assert.deepEqual(snapshotOf(m.chart), want);
    m.handle.destroy();
  }
  // and the same with a participant followed, stepping or jumping
  const followed = (days, motion) => {
    const m = mounted(datasim, { reducedMotion: !motion });
    m.handle.follow('S0014');
    for (const d of days) m.handle.setDay(d);
    m.settle();
    const out = snapshotOf(m.chart);
    m.handle.destroy();
    return out;
  };
  assert.deepEqual(followed([197, 198, 199, 200], true), followed([200], false));
});

test('a jump places everything at rest; only a step forward of one to three days animates', () => {
  const { handle, pending, settle, advance, host } = mounted(datasim, { reducedMotion: false });
  handle.setDay(100);
  assert.equal(pending.size, 0, 'a jump: nothing moves');
  handle.setDay(101);
  assert.equal(pending.size, 1, 'a step: frames run');
  advance(16);
  assert.ok(host.byClass('sm-flow-mark').length > 0, 'marks fly');
  handle.setDay(101);
  assert.equal(pending.size, 0, 'the same day again: at rest');
  assert.equal(host.byClass('sm-flow-mark').length, 0, 'and no mark left');
  handle.setDay(102);
  handle.setDay(101);
  assert.equal(pending.size, 0, 'a step back: at rest');
  handle.setDay(101 + MAX_STEP_DAYS);
  assert.equal(pending.size, 1, 'a three-day step animates');
  advance(16);
  assert.ok(host.byClass('sm-flow-mark').length <= MAX_MARKS + MAX_MINE_MARKS, 'marks are capped');
  assert.ok(host.byClass('sm-flow-ghost').length <= MAX_GHOSTS, 'ghosts are capped');
  handle.setDay(101 + 2 * MAX_STEP_DAYS + 1);
  assert.equal(pending.size, 0, 'a four-day step places everything at rest');
  handle.setDay(101 + 2 * MAX_STEP_DAYS + 2);
  settle();
  assert.equal(pending.size, 0);
  assert.equal(host.byClass('sm-flow-mark').length, 0, 'every mark has landed');
  handle.destroy();
  // reduced motion and no frame clock: never
  for (const [opts, docOpts] of [[{ reducedMotion: true }, {}], [{ reducedMotion: false }, { frames: false }]]) {
    const m = mounted(datasim, opts, docOpts);
    m.handle.setDay(100);
    m.handle.setDay(101);
    assert.equal(m.pending.size, 0);
    assert.equal(m.host.byClass('sm-flow-mark').length, 0);
    m.handle.destroy();
  }
});

test('bars count the rows that have landed while marks fly, and catch up as they land', () => {
  const day = datasimWorld.rowsByDay.findIndex((rows, d) => d > 100 && rows.length > 20);
  const m = mounted(datasim, { reducedMotion: false });
  m.handle.setDay(day - 1);
  m.handle.setDay(day);
  const state = datasimReplay.at(day);
  const counted = () => new Map(m.host.byClass('sm-flow-table').map((g) => [g.getAttribute('aria-label').split(':')[0].slice(6), g.getAttribute('aria-label')]));
  const flying = m.host.byClass('sm-flow-mark').length;
  assert.ok(flying > 0);
  let behind = 0;
  for (const [table, label] of counted()) {
    const n = Number(label.split(': ')[1].split(' rows')[0].replace(/,/g, ''));
    assert.ok(n <= state.counts[table]);
    behind += state.counts[table] - n;
  }
  assert.equal(behind, flying, 'the rows in flight are the rows not yet counted');
  m.settle();
  for (const [table, label] of counted()) assert.match(label, new RegExp(`: ${fmt(state.counts[table])} rows by`), table);
  m.handle.destroy();
});

test('circles take their status colors, bars their table colors; follow fades the rest and draws the route', () => {
  const m = mounted(datasim);
  m.handle.setDay(200);
  const state = datasimReplay.at(200);
  for (const p of datasim.participants) assert.equal(m.circle(p.id).getAttribute('fill'), statusColor(state.statuses.get(p.id)));
  for (const b of m.host.byClass('sm-flow-bar')) assert.ok(b.getAttribute('fill'));
  assert.equal(m.host.byClass('sm-flow-bar')[0].getAttribute('fill'), tableColor(datasimWorld.bars[0].table));
  const route = m.host.byClass('sm-flow-route-line')[0];
  assert.equal(route.getAttribute('d'), '');
  assert.equal(m.chart.hasClass('sm-flow-following'), false);
  m.handle.follow('S0014');
  assert.equal(m.chart.hasClass('sm-flow-following'), true);
  assert.ok(m.circle('S0014').hasClass('sm-flow-me'));
  assert.equal(m.host.byClass('sm-flow-me').length, 1);
  assert.match(route.getAttribute('d'), new RegExp(`^M40,${LAYOUT.spine}L`));
  const r = routeOf(datasimWorld, 'S0014', 200);
  assert.equal(m.host.byClass('sm-flow-spur').length, r.spurs.filter((sp) => SPUR_NODES.has(sp.node)).length);
  assert.equal(m.host.byClass('sm-flow-theirs').length, r.spurs.length);
  // their share of each bar
  for (const b of datasimWorld.bars) {
    const theirs = rowsOf(datasimWorld, b.table, 'S0014', 200);
    const g = m.target(`Table ${b.table}:`);
    assert.equal(g.hasClass('sm-flow-has-mine'), theirs > 0, b.table);
    assert.match(g.getAttribute('aria-label'), new RegExp(`, ${fmt(theirs)} of them S0014's,`));
  }
  m.handle.follow(null);
  assert.equal(m.chart.hasClass('sm-flow-following'), false);
  assert.equal(route.getAttribute('d'), '');
  assert.equal(m.host.byClass('sm-flow-spur').length, 0);
  assert.equal(m.host.byClass('sm-flow-has-mine').length, 0);
  m.handle.follow('nobody');
  assert.equal(m.chart.hasClass('sm-flow-following'), false, 'an unknown id follows nobody');
  m.handle.destroy();
});

test('follow and setDay never send select; clicks on a circle and a bar do; nodes, places and blocks show cards only', () => {
  const s = tinyStudy();
  const m = mounted(s);
  const got = [];
  const off = m.handle.on('select', (p) => got.push(p));
  m.handle.setDay(60);
  m.handle.follow('P003');
  m.handle.setDay(61);
  m.handle.follow(null);
  m.handle.follow('nobody');
  m.handle.setDay(0);
  m.handle.setDay(61);
  assert.equal(got.length, 0);

  m.click(m.circle('P005'));
  assert.deepEqual(got.pop(), { kind: 'participant', id: 'P005' });
  assert.equal(cardShown(m.host), false, 'a circle click shows no card');

  m.click(m.target('Table LB:'));
  assert.deepEqual(got.pop(), { kind: 'table', id: 'LB' });
  assert.ok(cardShown(m.host), 'the table card is pinned');
  assert.match(card(m.host).textContent, /^LB/);
  assert.ok(card(m.host).hasClass('sm-flow-card-pinned'));
  // a click on a child of the bar's group counts as the bar
  m.click(m.target('Table SUBJ:').byClass('sm-flow-bar')[0]);
  assert.deepEqual(got.pop(), { kind: 'table', id: 'SUBJ' });

  for (const [label, what] of [
    ['Event node: Labs', /^Labs/],
    ['Place: Screening', /^Screening/],
    ['Place: Visit 1', /^Visit 1/],
    ['Visits after enrollment', /^Visits/],
    ['Disposition: Completed', /^Completed/],
  ]) {
    m.click(m.target(label));
    assert.equal(got.length, 0, `${label} sends nothing`);
    assert.ok(cardShown(m.host), label);
    assert.match(card(m.host).textContent, what);
  }
  // a second click on the same thing unpins it
  m.click(m.target('Disposition: Completed'));
  assert.equal(cardShown(m.host), false);
  m.click(m.target('Event node: Labs'));
  m.root.dispatch('keydown', { key: 'a' });
  assert.ok(cardShown(m.host), 'other keys leave it');
  m.root.dispatch('keydown', { key: 'Escape' });
  assert.equal(cardShown(m.host), false, 'Escape closes a pinned card');

  m.click(m.chart);
  assert.equal(cardShown(m.host), false, 'empty chart shows nothing');
  m.over(m.target('Table LB:'));
  assert.ok(cardShown(m.host), 'hover shows a card');
  assert.ok(m.host.byClass('sm-flow-hot').length > 0, 'and lights the links into the table');
  m.chart.dispatch('mouseleave', {});
  assert.equal(cardShown(m.host), false);
  assert.equal(m.host.byClass('sm-flow-hot').length, 0);
  m.over(m.circle('P001'));
  assert.match(card(m.host).textContent, /^participant P001/);
  m.chart.dispatch('mouseleave', {});

  // the keyboard: focus shows the card, Enter and Space press
  const node = m.target('Event node: Adverse events');
  m.chart.dispatch('focusin', { target: node });
  assert.match(card(m.host).textContent, /^Adverse events/);
  m.chart.dispatch('focusout', { target: node });
  assert.equal(cardShown(m.host), false);
  const enter = m.chart.dispatch('keydown', { key: 'Enter', target: m.target('Table VISIT:') });
  assert.equal(enter.defaultPrevented, true);
  assert.deepEqual(got.pop(), { kind: 'table', id: 'VISIT' });
  m.chart.dispatch('keydown', { key: ' ', target: node });
  assert.equal(got.length, 0);
  assert.match(card(m.host).textContent, /^Adverse events/);

  for (const p of got) assert.deepEqual(checkSelect(p), []);
  off();
  m.click(m.target('Table LB:'));
  assert.equal(got.length, 0, 'off() stops delivery');
  m.handle.destroy();
  assert.deepEqual(m.doc.forbidden, []);
});

test('snapshot ticks show only when the study has snapshots', () => {
  const ds = mounted(datasim);
  ds.handle.setDay(365);
  assert.deepEqual(datasim.snapshots, []);
  assert.ok(ds.host.byClass('sm-flow-snap').every((l) => l.getAttribute('visibility') === 'hidden'));
  assert.equal(ds.host.byClass('sm-flow-strip-snap').length, 0);
  assert.ok(!ds.host.findAll((n) => n.tagName === 'text' && /snapshot/i.test(n.textContent)).length);
  ds.handle.destroy();
  const fx = mounted(tinyStudy());
  const label = () => fx.host.findAll((n) => n.tagName === 'text' && /snapshot/i.test(n.textContent))[0].textContent;
  fx.handle.setDay(30);
  assert.match(label(), /^No snapshot yet; the first is on day 60$/);
  assert.ok(fx.host.byClass('sm-flow-snap').every((l) => l.getAttribute('visibility') === 'hidden'));
  fx.handle.setDay(90);
  assert.match(label(), /^Ticks: the database at snapshot 1, day 60 \(\d{4}-\d{2}-\d{2}\)$/);
  const lb = fx.target('Table LB:').byClass('sm-flow-snap')[0];
  assert.equal(lb.getAttribute('visibility'), 'visible');
  const atSnap = fixtureReplay.at(60).counts.LB;
  assert.equal(Number(lb.getAttribute('y1')), Math.round((LAYOUT.barBase - barHeight(atSnap, fixtureWorld.totals.get('LB'))) * 10) / 10);
  assert.equal(fx.host.byClass('sm-flow-strip-snap').length, 2);
  fx.handle.destroy();
});

test('a stage given in options must be a vector stage inside el, and stays after destroy', () => {
  const env = makeDoc();
  const host = env.doc.createElement('div');
  const other = env.doc.createElement('div');
  assert.throws(() => flow.mount(host, tinyStudy(), { stage: createStage(other, { pixel: false }) }), /inside el/);
  assert.throws(() => flow.mount(host, tinyStudy(), { stage: createStage(host, { pixel: true }) }), /vector stage/);
  const host2 = env.doc.createElement('div');
  const stage = createStage(host2, { pixel: false });
  const before = snapshotOf(host2);
  const handle = flow.mount(host2, tinyStudy(), { stage, reducedMotion: true });
  assert.equal(host2.byClass('sm-flow-svg').length, 1);
  assert.ok(within(stage.root, host2.byClass('sm-flow-svg')[0]));
  handle.destroy();
  assert.deepEqual(snapshotOf(host2), before, 'the host\'s stage is left as it was');
  assert.throws(() => flow.mount(host, { nope: true }), /invalid study/);
  assert.throws(() => flow.mount(null, tinyStudy()), /needs an element/);
});

test('two mounts on one page are independent', () => {
  const env = makeDoc();
  const a = env.doc.createElement('div');
  const b = env.doc.createElement('div');
  const ha = flow.mount(a, tinyStudy(), { reducedMotion: true });
  const hb = flow.mount(b, tinyStudy(), { reducedMotion: true });
  ha.setDay(60);
  hb.setDay(10);
  ha.follow('P001');
  assert.equal(a.byClass('sm-flow-me').length, 1);
  assert.equal(b.byClass('sm-flow-me').length, 0);
  ha.destroy();
  assert.equal(b.byClass('sm-flow-svg').length, 1);
  hb.destroy();
});

test('the first day can be given, and a day past either end is clamped', () => {
  const m = mounted(tinyStudy(), { day: 60 });
  const at60 = snapshotOf(m.chart);
  m.handle.setDay(0);
  m.handle.setDay(60);
  assert.deepEqual(snapshotOf(m.chart), at60);
  m.handle.setDay(9999);
  const last = snapshotOf(m.chart);
  m.handle.setDay(120);
  assert.deepEqual(snapshotOf(m.chart), last);
  m.handle.setDay(-5);
  assert.match(m.chart.getAttribute('aria-label'), /^Flow chart, day 0 /);
  m.handle.destroy();
});

// --- mends after review ----------------------------------------------------------------

test('a hidden snapshot tick goes back to where it starts, so a day never depends on the days before it', () => {
  const chartAt = (days) => {
    const m = mounted(tinyStudy());
    for (const d of days) m.handle.setDay(d);
    const out = snapshotOf(m.chart);
    m.handle.destroy();
    return out;
  };
  // day 4 is before the fixture's first snapshot; day 100 is after it
  const straight = chartAt([4]);
  assert.deepEqual(chartAt([100, 4]), straight);
  const m = mounted(tinyStudy());
  m.handle.setDay(100);
  m.handle.setDay(4);
  for (const l of m.host.byClass('sm-flow-snap')) {
    assert.equal(l.getAttribute('visibility'), 'hidden');
    assert.equal(l.getAttribute('y1'), String(LAYOUT.barBase));
    assert.equal(l.getAttribute('y2'), String(LAYOUT.barBase));
  }
  m.handle.destroy();
});

test('marks in flight never pass both caps together, even when follow turns some into the followed participant\'s', () => {
  const rows = rowsEntering(datasimWorld, datasimWorld.rowsByDay.reduce((best, r, d) => (r.length > datasimWorld.rowsByDay[best].length ? d : best), 0));
  const caps = { max: MAX_MARKS, maxMine: MAX_MINE_MARKS };
  // 70 of the 200 already in flight became the followed participant's: none more may fly
  assert.equal(marksToSend(rows, MAX_MARKS + MAX_MINE_MARKS, 'nobody', { ...caps, mine: 70 }).length, 0);
  // 70 of 100: at most 100 more
  assert.ok(marksToSend(rows, 100, 'nobody', { ...caps, mine: 70 }).length <= MAX_MARKS + MAX_MINE_MARKS - 100);
  // on the chart: follow the participant with the most rows mid-flight, then step on
  const day = 123;
  const per = new Map();
  for (const r of datasimWorld.rowsByDay[day]) if (r.participant) per.set(r.participant, (per.get(r.participant) || 0) + 1);
  const top = Array.from(per).sort((a, b) => b[1] - a[1])[0][0];
  const m = mounted(datasim, { reducedMotion: false });
  m.handle.setDay(day - 1);
  m.handle.setDay(day);
  m.handle.follow(top);
  m.handle.setDay(day + 1);
  assert.ok(m.host.byClass('sm-flow-mark').length <= MAX_MARKS + MAX_MINE_MARKS, `${m.host.byClass('sm-flow-mark').length} marks in flight`);
  m.handle.destroy();
});

test('ghosts fade by fill-opacity, so the follow fade still applies, and follow re-marks the ghosts in flight', () => {
  const day = datasimWorld.rowsByDay.findIndex((_, d) => d > 50 && ghostsFor(datasimWorld, datasimReplay.at(d).events, MAX_GHOSTS, d).length > 0);
  const who = ghostsFor(datasimWorld, datasimReplay.at(day).events, MAX_GHOSTS, day)[0].participant;
  const m = mounted(datasim, { reducedMotion: false });
  m.handle.setDay(day - 1);
  m.handle.setDay(day);
  m.advance(16);
  m.advance(100);
  const ghosts = m.host.byClass('sm-flow-ghost');
  assert.ok(ghosts.length > 0);
  for (const g of ghosts) {
    assert.equal(g.getAttribute('opacity'), null, 'no opacity attribute for the stylesheet to override');
    assert.ok(Number(g.getAttribute('fill-opacity')) < 1);
  }
  assert.equal(m.host.byClass('sm-flow-ghost-mine').length, 0);
  m.handle.follow(who);
  assert.ok(m.host.byClass('sm-flow-ghost-mine').length > 0, 'their ghosts in flight are marked');
  m.handle.follow(null);
  assert.equal(m.host.byClass('sm-flow-ghost-mine').length, 0);
  m.handle.destroy();
});

test('while marks fly, a table card counts, shares and shows only the rows that have landed', () => {
  const day = 200;
  const state = datasimReplay.at(day);
  const scene = sceneAt(datasimWorld, state);
  const table = 'Raw_AE';
  const p = datasim.participants.find((x) => rowsOf(datasimWorld, table, x.id, day) > 0);
  const all = state.counts[table];
  // everything still in flight: nothing counted, nothing theirs, no row to show
  const none = cardModel(datasimWorld, state, scene, { kind: 'table', id: table }, { follow: p.id, inFlight: new Map([[table, all]]) });
  const text = none.lines.map((l) => l.join(' ')).join('\n');
  assert.match(text, new RegExp(`rows 0 by ${state.date} \\(${fmt(all)} arriving\\)`));
  assert.match(text, new RegExp(`0 of them belong to ${p.id}`));
  assert.equal(none.row, null);
  assert.match(text, /No rows yet\./);
  // two in flight: the row shown is the latest of the rows counted
  const two = cardModel(datasimWorld, state, scene, { kind: 'table', id: table }, { inFlight: new Map([[table, 2]]) });
  const t = datasim.tables[table];
  const want = latestRow(datasimWorld, table, day, 2);
  assert.deepEqual(two.row.pairs.map((x) => x[1]), want.values.slice(0, 12).map((v) => (v == null ? '' : String(v))));
  const index = datasimWorld.tableRows.get(table);
  assert.deepEqual(want.values, t.rows[index.rows[all - 3]]);
});

test('the layout leaves room between the event nodes and the bars, and keeps text readable', () => {
  // the links from the node row fan down over a band, not a sliver
  assert.ok(LAYOUT.barTop - LAYOUT.nodeAnchor >= 80, `${LAYOUT.barTop - LAYOUT.nodeAnchor} units from the node anchors to the bars`);
  assert.ok(LAYOUT.spine <= 130, 'the spine sits high');
  assert.ok(LAYOUT.dispBottom < LAYOUT.node - 12, 'the disposition blocks end above the node row');
  assert.ok(TEXT.name >= 11 && TEXT.small >= 10 && TEXT.heading >= 12 && TEXT.bar >= 9.5);
  // datasim's pool still fits everyone at the full pitch
  assert.equal(datasimWorld.places.get('pool').grid.pitch, 7.5);
  assert.ok(datasimWorld.places.get('pool').grid.cap >= datasim.participants.length);
});

test('every place\'s grid, filled to its cap, stays left of the track\'s riser and clear of the disposition blocks', () => {
  const many = tinyStudy();
  const p = many.participants.find((x) => x.outcome === 'ongoing' && x.enrollDay != null);
  for (let k = 0; k < 12; k++) many.events.push({ id: `XV${k}`, parent: null, type: 'visit', workflow: 'visit', day: p.enrollDay + k, participant: p.id, site: p.site });
  for (const [name, world] of [['datasim', datasimWorld], ['fixture', fixtureWorld], ['many visits', buildWorld(many)]]) {
    for (const pl of world.places.values()) {
      const box = gridBox(pl.grid, pl.radius, pl.grid.cap);
      assert.ok(box.x1 <= LAYOUT.trackEnd - 4, `${name}: ${pl.key} reaches x ${box.x1}`);
      for (const b of world.blocks.values()) assert.ok(box.x1 < b.hit.x, `${name}: ${pl.key} and block ${b.key}`);
    }
  }
});

test('a visit column takes the data\'s own name for its visits when one name covers nine in ten', () => {
  const names = datasimWorld.placeKeys.filter((k) => k.startsWith('v')).map((k) => datasimWorld.places.get(k).name);
  assert.deepEqual(names, ['Visit 1', 'Visit 2', 'Visit 3', 'Visit 4', 'Visit 5', 'End of Treatment', 'Follow-up']);
  assert.deepEqual(['v1', 'v2', 'v3'].map((k) => fixtureWorld.places.get(k).name), ['Visit 1', 'Visit 2', 'End of Treatment']);
  // the long name breaks over two lines, inside its column
  const lines = datasimWorld.labels.filter((l) => l.id.startsWith('placename:v6:')).map((l) => l.text);
  assert.deepEqual(lines, ['End of', 'Treatment']);
  assert.equal(visitColumnName(5, new Map([['VISIT 5', 61], ['End of Treatment', 3]]), false), 'Visit 5');
  assert.equal(visitColumnName(2, new Map([['Week 4', 8], ['Week 5', 2]]), false), 'Visit 2', 'no name covers nine in ten');
  assert.equal(visitColumnName(2, new Map([['Week 4', 9], ['Week 5', 1]]), false), 'Week 4');
  assert.equal(visitColumnName(8, new Map([['Week 4', 9]]), true), 'Visit 8+');
  assert.equal(visitColumnName(3, null, false), 'Visit 3');
  assert.deepEqual(nameLines('End of Treatment', 10), ['End of', 'Treatment']);
  assert.deepEqual(nameLines('Unscheduled visit number nine', 10), ['Unschedul.', 'visit num.']);
  // the card still says which visit since enrolling the column is
  const state = datasimReplay.at(300);
  const model = cardModel(datasimWorld, state, sceneAt(datasimWorld, state), { kind: 'place', id: 'v6' });
  assert.equal(model.title, 'End of Treatment');
  assert.match(model.lines.map((l) => l.join(' ')).join('\n'), /visit since enrolling 6/);
});

test('bar names use the room two rows give them, and many tables drop counts rather than overlap', () => {
  const label = (t) => datasimWorld.barByTable.get(t).label;
  assert.equal(label('Raw_Randomization'), 'Randomization');
  assert.equal(label('Raw_OverallResponse'), 'OverallRespo.');
  assert.equal(barLabel('Raw_OverallResponse', 13), 'OverallRespo.');
  assert.equal(barLabel('Raw_AE', 1), '');
  const s = fromDatasimPrebuilt(prebuilt);
  for (let i = 0; i < 40; i++) s.tables[`Raw_EXTRA${i}_SOMETHING`] = { ...s.tables.Raw_VS, rows: s.tables.Raw_VS.rows.slice(0, 5) };
  const w = buildWorld(s);
  assert.equal(w.bars.length, 63);
  const boxes = w.labels.map((l) => ({ l, b: labelBox(l) }));
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) assert.ok(!overlaps(boxes[i].b, boxes[j].b), `${boxes[i].l.id} and ${boxes[j].l.id} overlap`);
  }
  assert.ok(w.bars.every((b) => b.count === null && b.mine === null), 'no counts under bars this narrow');
  const m = mounted(s);
  m.handle.setDay(200);
  m.over(m.target('Table Raw_AE:'));
  assert.match(card(m.host).textContent, /rows: /, 'the card still gives the count');
  m.handle.destroy();
});

test('the track\'s riser reaches every disposition block, above and below the spine', () => {
  const d = trackPath(datasimWorld);
  const m = d.match(/M[\d.]+,[\d.]+H([\d.]+)M([\d.]+),([\d.]+)V([\d.]+)/);
  assert.ok(m, d);
  assert.equal(Number(m[1]), LAYOUT.trackEnd);
  const ys = OUTCOME_BLOCKS.map((o) => trackPoint(datasimWorld, o)[1]);
  assert.equal(Number(m[3]), Math.min(...ys));
  assert.equal(Number(m[4]), Math.max(LAYOUT.spine, ...ys));
});

test('a followed participant gets dashed spurs only to the nodes on the way out, and a key says what yellow is', () => {
  const m = mounted(datasim);
  m.handle.setDay(datasimReplay.lastDay);
  const key = () => m.host.findAll((n) => n.tagName === 'text' && n.hasClass('sm-flow-text-mine') && /^In yellow/.test(n.textContent));
  assert.equal(key().length, 0);
  for (const p of datasim.participants) {
    m.handle.follow(p.id);
    const r = routeOf(datasimWorld, p.id, datasimReplay.lastDay);
    const spurs = m.host.byClass('sm-flow-spur');
    assert.ok(spurs.length <= SPUR_NODES.size, `${p.id}: ${spurs.length} spurs`);
    assert.equal(spurs.length, r.spurs.filter((sp) => SPUR_NODES.has(sp.node)).length, p.id);
    assert.equal(m.host.byClass('sm-flow-theirs').length, r.spurs.length, `${p.id}: every node reached keeps its ring`);
  }
  m.handle.follow('S0014');
  assert.equal(key().length, 1);
  assert.equal(key()[0].textContent, barKeyText('S0014'));
  m.handle.follow(null);
  assert.equal(m.host.findAll((n) => n.tagName === 'text' && /^In yellow/.test(n.textContent)).length, 0);
  m.handle.destroy();
});

test('hover lights the links and their far ends: the writers and the bars', () => {
  const m = mounted(datasim);
  m.handle.setDay(300);
  m.over(m.target('Event node: Data entry'));
  const lit = datasimWorld.links.filter((l) => l.source === 'entry');
  assert.ok(lit.length > 0);
  for (const l of lit) assert.ok(m.target(`Table ${l.table}:`).hasClass('sm-flow-hot'), l.table);
  assert.ok(m.target('Event node: Data entry').hasClass('sm-flow-hot'));
  m.over(m.target('Table Raw_AE:'));
  for (const l of datasimWorld.links.filter((x) => x.table === 'Raw_AE')) {
    const name = datasimWorld.nodes.has(l.source) ? `Event node: ${datasimWorld.nodes.get(l.source).name}` : l.source === 'visits' ? 'Visits after enrollment' : `Place: ${datasimWorld.places.get(l.source).name}`;
    assert.ok(m.target(name).hasClass('sm-flow-hot'), name);
  }
  assert.equal(m.target('Event node: Data entry').hasClass('sm-flow-hot'), datasimWorld.links.some((x) => x.table === 'Raw_AE' && x.source === 'entry'));
  m.chart.dispatch('mouseleave', {});
  assert.equal(m.host.byClass('sm-flow-hot').length, 0);
  m.handle.destroy();
});

test('cards open where they do not cover the links they light, with room for the tallest', () => {
  const W = CARD.width;
  const rectOf = (pl) => {
    const x0 = pl.left !== undefined ? pl.left : FIG.width - pl.right - W;
    const y0 = pl.top !== undefined ? pl.top : FIG.height - pl.bottom - pl.maxHeight;
    return { x0, x1: x0 + W, y0, y1: y0 + pl.maxHeight };
  };
  const inside = (r, [x, y]) => x > r.x0 && x < r.x1 && y > r.y0 && y < r.y1;
  const pointsOf = (l) => {
    const c = linkCurve(datasimWorld.sources.get(l.source).anchor, datasimWorld.barByTable.get(l.table).intake);
    return Array.from({ length: 21 }, (_, i) => onCurve(c, i / 20));
  };
  for (const [name, , world] of BOTH) {
    for (const hit of [...world.bars.map((b) => ({ kind: 'table', id: b.table })), ...PASS_NODES.map((n) => ({ kind: 'node', id: n.key }))]) {
      const pl = cardPlacement(world, hit);
      const r = rectOf(pl);
      assert.ok(r.x0 >= CARD.margin - 0.5 && r.x1 <= FIG.width - CARD.margin + 0.5 && r.y0 >= CARD.margin - 0.5 && r.y1 <= FIG.height - CARD.margin + 0.5, `${name}: ${hit.id} card on the stage`);
      if (hit.kind === 'table') {
        const b = world.barByTable.get(hit.id);
        assert.ok(r.x1 <= b.hit.x || r.x0 >= b.hit.x + b.hit.w, `${name}: ${hit.id} card beside its bar`);
        assert.ok(pl.maxHeight >= 420, `${name}: room for a long table card`);
      } else {
        const n = world.nodes.get(hit.id);
        assert.ok(r.y1 <= n.hit.y, `${name}: ${hit.id} card above its node`);
        assert.ok(pl.maxHeight >= 180, `${name}: ${hit.id} room for a node card`);
      }
    }
  }
  // datasim: a node's card covers none of its links; a table's card none of its main writer's link
  for (const n of PASS_NODES) {
    const r = rectOf(cardPlacement(datasimWorld, { kind: 'node', id: n.key }));
    for (const l of datasimWorld.links.filter((x) => x.source === n.key)) {
      for (const pt of pointsOf(l)) assert.ok(!inside(r, pt), `${n.key} card over its link to ${l.table}`);
    }
  }
  for (const b of datasimWorld.bars) {
    const r = rectOf(cardPlacement(datasimWorld, { kind: 'table', id: b.table }));
    const main = datasimWorld.links.filter((x) => x.table === b.table).sort((x, y) => y.rows - x.rows)[0];
    for (const pt of pointsOf(main)) assert.ok(!inside(r, pt), `${b.table} card over its link from ${main.source}`);
  }
  // places, the visits and blocks open from the top; a participant's beside their circle
  for (const hit of [{ kind: 'place', id: 'screening' }, { kind: 'visits', id: 'visits' }, { kind: 'block', id: 'completed' }]) {
    const pl = cardPlacement(datasimWorld, hit);
    assert.equal(pl.top, CARD.margin, hit.id);
  }
  assert.equal(cardPlacement(datasimWorld, { kind: 'person', id: 'S0001' }), null, 'a participant needs their circle');
  assert.ok(cardPlacement(datasimWorld, { kind: 'person', id: 'S0001' }, [100, 80]).top > 80);
  assert.equal(cardPlacement(datasimWorld, { kind: 'node', id: 'nope' }), null);
  // and on the chart: the style carries the placement
  const m = mounted(datasim);
  m.handle.setDay(300);
  m.over(m.target('Event node: Data entry'));
  const pl = cardPlacement(datasimWorld, { kind: 'node', id: 'entry' });
  assert.equal(card(m.host).style.props.get('bottom'), `${pl.bottom}px`);
  assert.equal(card(m.host).style.props.get('top'), 'auto');
  m.handle.destroy();
});

test('the now line is not the follow yellow, and hover draws no box outline', () => {
  const css = readFileSync(fileURLToPath(new URL('../views/flow/flow.css', import.meta.url)), 'utf8');
  const rule = (sel) => {
    const i = css.indexOf(`${sel} {`);
    return i < 0 ? '' : css.slice(i, css.indexOf('}', i));
  };
  assert.doesNotMatch(rule('.sm-flow-now'), /#ffe14d/i);
  assert.doesNotMatch(rule('.sm-flow-now-dot'), /#ffe14d/i);
  assert.match(rule('.sm-flow-target:focus-visible .sm-flow-hit'), /stroke: #/);
  assert.doesNotMatch(rule('.sm-flow-target:hover .sm-flow-hit'), /stroke: #/);
});
