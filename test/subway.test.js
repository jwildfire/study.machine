// The subway map view: its pure parts (layout, station mapping, rows by day,
// the scene for a day, ticket paths, lit routes, hit test, cards) and its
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
import { tableColor, statusColor, laneColor, UI_COLORS } from '../core/palette.js';
import { fromDatasimPrebuilt } from '../adapter/datasim.js';
import * as subway from '../views/subway/index.js';
import { MAX_TICKETS, MAX_MINE_TICKETS, MAX_STEP_DAYS, ticketsToSend, fairOrder, paceFactor, ride } from '../views/subway/index.js';
import {
  MAP,
  RING,
  STATIONS,
  TERMINI,
  YARDS,
  LOC,
  TYPE_STATION,
  stationForType,
  stationsOfEvents,
  platformLabel,
  tableOrder,
  layoutPlatforms,
  layoutLamps,
  yardSlot,
  yardBox,
  termSlot,
  terminus,
  pathBetween,
  lapPoints,
  buildWorld,
  platformLevel,
  placeOf,
  sceneAt,
  rowsEntering,
  ticketPath,
  pointAt,
  dayStops,
  routeLines,
  hitTest,
  selectFor,
  latestRow,
  rowsOf,
  hash01,
} from '../views/subway/world.js';
import { cardModel, cardNodes, STATION_TEXT } from '../views/subway/cards.js';
import { mapLines } from '../views/subway/draw.js';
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
  function advance(ms) {
    now += ms;
    const due = Array.from(pending.values());
    pending.clear();
    for (const fn of due) fn(now);
  }
  return {
    doc,
    pending,
    canvases,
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

/** Mount on a fresh host; the stage root is shown at 2x, at 0,0, so a client pixel is half a map pixel. */
function mounted(study, options = {}, docOptions = {}) {
  const env = makeDoc(docOptions);
  const host = env.doc.createElement('div');
  const handle = subway.mount(host, study, { reducedMotion: true, ...options });
  const root = host.byClass('sm-stage')[0];
  root.rect = { left: 0, top: 0, width: 960, height: 600 };
  const click = (x, y) => stageCanvas(host).dispatch('click', { clientX: x * 2, clientY: y * 2 });
  const move = (x, y) => stageCanvas(host).dispatch('mousemove', { clientX: x * 2, clientY: y * 2 });
  return { ...env, host, handle, root, click, move };
}

const card = (host) => host.byClass('sm-subway-card')[0];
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

// --- layout ---------------------------------------------------------------------------

test('the 23 datasim platforms fit inside 480 px, about 20 px apart, without overlapping', () => {
  const pl = datasimWorld.platforms;
  assert.equal(pl.length, 23);
  assert.equal(Object.keys(datasim.tables).length, 23);
  for (let i = 0; i < pl.length; i++) {
    const p = pl[i];
    assert.ok(p.x >= 0 && p.x + p.w <= MAP.width, `${p.table} inside`);
    assert.ok(p.w >= 14, `${p.table} width ${p.w}`);
    if (i > 0) assert.ok(pl[i - 1].x + pl[i - 1].w + 2 <= p.x, `${p.table} clear of the one before`);
  }
  const pitch = (pl[22].x - pl[0].x) / 22;
  assert.ok(pitch > 19 && pitch < 22, `pitch ${pitch}`);
  for (let n = 1; n <= 40; n++) {
    const list = layoutPlatforms(Array.from({ length: n }, (_, i) => `T${i}`));
    assert.equal(list.length, n);
    for (let i = 0; i < n; i++) {
      assert.ok(list[i].x >= 0 && list[i].x + list[i].w <= MAP.width && list[i].w >= 3, `n=${n}`);
      if (i > 0) assert.ok(list[i - 1].x + list[i - 1].w < list[i].x, `n=${n} #${i} clear`);
    }
  }
  assert.deepEqual(layoutPlatforms([]), []);
});

test('platforms are labeled by table name, shortened when long, in the palette order', () => {
  assert.equal(platformLabel('Raw_AE'), 'AE');
  assert.equal(platformLabel('Raw_OverallResponse'), 'OverallResp.');
  assert.equal(platformLabel('SUBJ'), 'SUBJ');
  assert.equal(platformLabel('Raw_'), 'Raw_');
  for (const p of datasimWorld.platforms) assert.ok(p.label.length <= 12, p.label);
  assert.deepEqual(datasimWorld.platforms.slice(0, 4).map((p) => p.table), ['Raw_STUDY', 'Raw_SITE', 'Raw_SUBJ', 'Raw_IE']);
  assert.deepEqual(tableOrder(['zeta', 'Raw_AE', 'LB', 'SUBJ', 'alpha']), ['SUBJ', 'LB', 'Raw_AE', 'alpha', 'zeta']);
});

test('one lamp per site, left of the trunk and above the depot, for any number of sites', () => {
  assert.equal(datasimWorld.lamps.length, 10);
  for (let n = 1; n <= 60; n++) {
    const lamps = layoutLamps(Array.from({ length: n }, (_, i) => ({ id: `X${i}` })));
    assert.equal(lamps.length, n);
    const seen = new Set();
    for (const l of lamps) {
      assert.ok(l.x >= 0 && l.x + l.size <= 20, `n=${n} x`);
      assert.ok(l.y > MAP.trunk + 4 && l.y + l.size < MAP.depotTop, `n=${n} y ${l.y}`);
      const key = `${l.x},${l.y}`;
      assert.ok(!seen.has(key), `n=${n} lamps do not share a place`);
      seen.add(key);
    }
  }
});

test('stations, yards and termini sit on the map, above the depot, clear of each other', () => {
  for (const s of STATIONS) {
    assert.ok(s.x >= 4 && s.x <= MAP.width - 4 && s.y >= 4 && s.y < MAP.depotTop, s.key);
    assert.ok(s.drop >= 0 && s.drop < MAP.width, `${s.key} drop`);
  }
  const keys = STATIONS.map((s) => s.key);
  assert.equal(new Set(keys).size, keys.length);
  for (let i = 0; i < STATIONS.length; i++) {
    for (let j = i + 1; j < STATIONS.length; j++) {
      const a = STATIONS[i];
      const b = STATIONS[j];
      assert.ok(Math.abs(a.x - b.x) >= 10 || Math.abs(a.y - b.y) >= 10, `${a.key} and ${b.key} apart`);
    }
  }
  const boxes = [...Object.keys(YARDS).map((k) => ({ id: k, ...yardBox(k) })), ...TERMINI.map((o, b) => ({ id: o, ...terminus(b) }))];
  for (let i = 0; i < boxes.length; i++) {
    const a = boxes[i];
    assert.ok(a.x >= 0 && a.x + a.w <= MAP.width && a.y + a.h < MAP.depotTop, a.id);
    for (let j = i + 1; j < boxes.length; j++) {
      const b = boxes[j];
      assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, `${a.id} and ${b.id} apart`);
    }
  }
  // every map line has its lane's color, from the palette
  const colors = new Set(mapLines().map((l) => l.color));
  for (const k of ['visit', 'lab_panel', 'adverse_event', 'deviation', 'data_entry', 'treatment_end', 'study_end']) assert.ok(colors.has(laneColor(k)), k);
});

// --- which station handles which event -------------------------------------------------

test('datasim event types go to the stations the map names for them', () => {
  const of = stationsOfEvents(datasim);
  const byType = new Map();
  for (const e of datasim.events) {
    if (!byType.has(e.type)) byType.set(e.type, new Set());
    byType.get(e.type).add(of.get(e.id));
  }
  const one = (type) => Array.from(byType.get(type)).sort().join(' ');
  const want = {
    study: 'study',
    site: 'site',
    participant: 'participant',
    ie: 'screening',
    baseline: 'screening',
    enrollment: 'enrollment',
    randomization: 'enrollment',
    visit: 'screening visit',
    lab_panel: 'lab_panel',
    lab: 'lab_panel',
    pk: 'lab_panel',
    ae: 'adverse_event',
    conmed: 'conmed',
    anticancer: 'conmed',
    pd: 'deviation',
    entry: 'data_entry',
    datachg: 'data_change',
    query: 'data_query',
    treatment_end: 'treatment_end',
    study_end: 'study_end',
    consent: 'study_end',
    death: 'death',
  };
  assert.deepEqual(Array.from(byType.keys()).sort(), Object.keys(want).sort(), 'every datasim type is mapped here');
  for (const [type, key] of Object.entries(want)) assert.equal(one(type), key, type);
  // a visit before the participant's enrollment day (or by someone never enrolled) is a screening visit
  const people = new Map(datasim.participants.map((p) => [p.id, p]));
  for (const e of datasim.events) {
    if (e.type !== 'visit') continue;
    const p = people.get(e.participant);
    const screeningVisit = p.enrollDay == null || e.day < p.enrollDay;
    assert.equal(of.get(e.id), screeningVisit ? 'screening' : 'visit', e.id);
  }
  // palette aliases, and types with no station of their own
  assert.equal(stationForType('ae'), 'adverse_event');
  assert.equal(stationForType('entry'), 'data_entry');
  assert.equal(stationForType('consent'), null, 'consent follows its parent');
  assert.equal(stationForType('toString'), null, 'no inherited names');
  for (const key of Object.values(TYPE_STATION)) assert.ok(LOC[key], `${key} is a station on the map`);
  // the fixture uses the palette's own lane names
  const fx = tinyStudy();
  const fxOf = stationsOfEvents(fx);
  for (const e of fx.events) assert.equal(fxOf.get(e.id), e.type, e.id);
  // an unknown type with no parent: the participant's station, or the study's
  const odd = tinyStudy();
  odd.events.push({ id: 'X1', parent: null, type: 'mystery', workflow: 'w', day: 3, participant: null, site: null });
  odd.events.push({ id: 'X2', parent: 'E104', type: 'mystery', workflow: 'w', day: 20, participant: 'P001', site: 'S01' });
  odd.events.push({ id: 'X3', parent: null, type: 'mystery', workflow: 'w', day: 20, participant: 'P001', site: 'S01' });
  const oddOf = stationsOfEvents(odd);
  assert.equal(oddOf.get('X1'), 'study');
  assert.equal(oddOf.get('X2'), 'visit');
  assert.equal(oddOf.get('X3'), 'participant');
});

// --- rows, scene and paths ----------------------------------------------------------

test('platform counts equal the replay totals, every day, on both studies', () => {
  for (const [study, world, replay] of [[datasim, datasimWorld, datasimReplay], [tinyStudy(), null, null]]) {
    const w = world || buildWorld(study);
    const r = replay || createReplay(study);
    const sum = {};
    for (let d = 0; d <= r.lastDay; d++) {
      for (const e of rowsEntering(w, d)) sum[e.table] = (sum[e.table] || 0) + 1;
      const state = r.at(d);
      const scene = sceneAt(w, state);
      for (const pl of scene.platforms) {
        assert.equal(pl.count, state.counts[pl.table], `${pl.table} on day ${d}`);
        assert.equal(sum[pl.table] || 0, state.counts[pl.table], `${pl.table} rows entering by day ${d}`);
        assert.equal(pl.total, state.totals[pl.table]);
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
  const ds = sceneAt(datasimWorld, datasimReplay.at(200));
  for (const d of [365, 0, 199, 201]) sceneAt(datasimWorld, datasimReplay.at(d));
  assert.deepEqual(sceneAt(datasimWorld, datasimReplay.at(200)), ds);
});

test('every participant rests in the terminus of their outcome on the last day, and in none before their end day', () => {
  for (const [study, world, replay] of [[datasim, datasimWorld, datasimReplay], [tinyStudy(), null, null]]) {
    const w = world || buildWorld(study);
    const r = replay || createReplay(study);
    const scenes = Array.from({ length: r.lastDay + 1 }, (_, d) => sceneAt(w, r.at(d)));
    const last = scenes[r.lastDay];
    assert.equal(last.people.length, study.participants.length - r.at(r.lastDay).statusCounts.waiting);
    for (const p of study.participants) {
      const at = last.people.find((x) => x.id === p.id);
      if (!at) {
        assert.ok(p.screenDay > r.lastDay, `${p.id} never screened`);
        continue;
      }
      // the last day: the terminus of their outcome (ongoing: on study at the close)
      assert.equal(at.place, p.outcome, `${p.id} on the last day`);
      const t = terminus(TERMINI.indexOf(p.outcome));
      assert.ok(at.x >= t.x && at.x < t.x + t.w && at.y >= t.y && at.y < t.y + t.h, `${p.id} inside its terminus box`);
      // before their end day (or, still on study, before the last day): never in a terminus
      const end = p.endDay ?? r.lastDay;
      for (let d = 0; d < end; d++) {
        const q = scenes[d].people.find((x) => x.id === p.id);
        if (q) assert.ok(!TERMINI.includes(q.place), `${p.id} in ${q.place} on day ${d}, before ${end}`);
      }
      // from their end day on: in that terminus every day
      for (let d = end; d <= r.lastDay; d++) {
        assert.equal(scenes[d].people.find((x) => x.id === p.id).place, p.outcome, `${p.id} on day ${d}`);
      }
    }
    for (const [b, o] of TERMINI.entries()) {
      assert.equal(last.termini[b].count, study.participants.filter((p) => p.outcome === o && p.screenDay <= r.lastDay).length, o);
    }
  }
});

test('people wait in the screening yard while screening and in the hub yard while on study', () => {
  for (const d of [60, 120, 200, 300]) {
    const state = datasimReplay.at(d);
    const scene = sceneAt(datasimWorld, state);
    assert.equal(scene.people.length + scene.crowd, datasim.participants.length);
    for (const p of scene.people) {
      assert.equal(p.status, state.statuses.get(p.id));
      if (p.status === 'screening') assert.equal(p.place, 'screening', p.id);
      if (p.status === 'enrolled' || p.status === 'on-treatment') assert.equal(p.place, 'hub', p.id);
      if (p.place === 'screening' || p.place === 'hub') {
        const b = yardBox(p.place);
        assert.ok(p.x > b.x && p.x < b.x + b.w && p.y > b.y && p.y < b.y + b.h, `${p.id} inside its yard`);
      }
    }
    assert.equal(scene.yards.screening, state.statusCounts.screening);
    assert.equal(scene.yards.hub, state.statusCounts.enrolled + state.statusCounts['on-treatment']);
    // no two dots share a slot
    const slots = new Set(scene.people.map((p) => `${p.x},${p.y}`));
    assert.equal(slots.size, scene.people.length, `day ${d}`);
  }
  assert.equal(placeOf({ outcome: 'ongoing' }, 'on-treatment', 10, 10), 'ongoing');
  assert.equal(placeOf({ outcome: 'ongoing' }, 'on-treatment', 9, 10), 'hub');
  assert.equal(placeOf({ outcome: 'completed' }, 'waiting', 0, 10), 'waiting');
  assert.deepEqual(yardSlot('hub', 9999).pos, yardSlot('hub', YARDS.hub.cols * YARDS.hub.rows - 1).pos, 'a full yard reuses its last slot');
});

test('lamps are red until their site opens, then green; the crowd counts those not yet screened', () => {
  const fx = tinyStudy();
  const w = buildWorld(fx);
  const r = createReplay(fx);
  for (const d of [0, 4, 5, 12, 109, 110, 120]) {
    const state = r.at(d);
    const scene = sceneAt(w, state);
    assert.deepEqual(scene.lamps.map((l) => l.open), fx.sites.map((s) => state.openSites.has(s.id)), `day ${d}`);
    assert.equal(scene.crowd, state.statusCounts.waiting);
  }
  assert.deepEqual(sceneAt(w, r.at(4)).lamps.map((l) => l.open), [true, false, false]);
  assert.deepEqual(sceneAt(w, r.at(110)).lamps.map((l) => l.open), [true, false, true], 'S02 closes on day 110');
});

test('platforms fill by the log of their rows against the largest table', () => {
  const depth = MAP.platformBottom - MAP.platformTop - 4;
  assert.equal(platformLevel(0, 100), 0);
  assert.equal(platformLevel(100, 100), depth);
  assert.equal(platformLevel(1, 1e30), 1, 'at least a pixel');
  assert.ok(platformLevel(10, 1000) > depth / 4, 'small tables still show');
  const last = sceneAt(datasimWorld, datasimReplay.at(datasimReplay.lastDay));
  assert.equal(datasimWorld.maxTotal, Math.max(...last.platforms.map((p) => p.total)));
  for (const p of last.platforms) assert.equal(p.level, platformLevel(p.count, datasimWorld.maxTotal));
  // snapshot levels only when the study has snapshots
  const fx = tinyStudy();
  const fs = sceneAt(buildWorld(fx), createReplay(fx).at(90));
  assert.equal(fs.snapshot.day, 60);
  assert.deepEqual(fs.platforms.map((p) => p.snap), fs.platforms.map((p) => createReplay(fx).at(60).counts[p.table]));
  assert.ok(last.platforms.every((p) => p.snap === null));
});

test('every ticket drops from its writing station down its drop line to the conveyor and onto its platform', () => {
  const seen = new Set();
  for (let d = 0; d <= datasimReplay.lastDay; d++) {
    for (const e of rowsEntering(datasimWorld, d)) {
      const key = `${e.station}|${e.table}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const path = ticketPath(datasimWorld, e, 230);
      const pts = path.points;
      const st = datasimWorld.stations.get(e.station);
      const pl = datasimWorld.platformByTable.get(e.table);
      assert.deepEqual(pts[0], [st.x, st.y], key);
      assert.ok(pts.some(([x, y]) => x === st.drop && y === MAP.conveyor), `${key} reaches the conveyor on its drop line`);
      const end = pts[pts.length - 1];
      assert.ok(end[0] >= pl.x && end[0] < pl.x + pl.w && end[1] === 230, `${key} lands on its platform`);
      for (let i = 1; i < pts.length; i++) assert.ok(pts[i][0] === pts[i - 1][0] || pts[i][1] === pts[i - 1][1], `${key} straight segments`);
      assert.deepEqual(pointAt(path, -10), pts[0]);
      assert.deepEqual(pointAt(path, path.len + 10), end);
    }
  }
  assert.ok(seen.size >= 23, `${seen.size} station and table pairs`);
  // the landing spot is a hash of the row, so it never changes
  const e = rowsEntering(datasimWorld, 139)[0];
  assert.deepEqual(ticketPath(datasimWorld, e).points, ticketPath(datasimWorld, e).points);
  assert.equal(hash01('a'), hash01('a'));
});

test('tickets: at most 140 on their way, shared fairly, except the followed participant\'s', () => {
  const day = rowsEntering(datasimWorld, 139);
  assert.ok(day.length > MAX_TICKETS, `${day.length} rows on day 139`);
  assert.equal(ticketsToSend(day, 0, null).length, MAX_TICKETS);
  assert.equal(ticketsToSend(day, 100, null).length, 40);
  const order = fairOrder(day, 139);
  assert.equal(order.length, day.length);
  assert.deepEqual(new Set(order), new Set(day), 'the same rows, reordered');
  const sent = ticketsToSend(day, 0, null, { turn: 139 }).map((t) => t.entry);
  for (const key of new Set(day.map((e) => e.station))) assert.ok(sent.some((e) => e.station === key), `station ${key}`);
  for (const t of new Set(day.map((e) => e.table))) assert.ok(sent.some((e) => e.table === t), `table ${t}`);
  const someone = day.find((e) => e.participant).participant;
  const theirs = day.filter((e) => e.participant === someone).length;
  const mine = ticketsToSend(day, MAX_TICKETS, someone);
  assert.equal(mine.length, Math.min(theirs, MAX_MINE_TICKETS));
  assert.ok(mine.every((t) => t.mine));
  assert.deepEqual(ticketsToSend([], 0, null), []);
  assert.deepEqual(fairOrder([], 5), []);
});

test('dots ride along x, then y, and paths run along the lines', () => {
  const a = { x: 0, y: 0, route: [{ x: 3, y: 2 }, { x: 3, y: 5 }] };
  assert.equal(ride(a, 1), true);
  assert.deepEqual([a.x, a.y], [1, 0]);
  ride(a, 3);
  assert.deepEqual([a.x, a.y], [3, 1]);
  assert.equal(ride(a, 100), false);
  assert.deepEqual([a.x, a.y], [3, 5]);
  // between two stops on the trunk: along the trunk
  assert.deepEqual(pathBetween(LOC.participant, LOC.visit), [[40, MAP.trunk], [206, MAP.trunk]]);
  // from a yard slot down to the trunk and out along a branch
  const slot = yardSlot('hub', 0);
  assert.deepEqual(pathBetween(slot, LOC.adverse_event), [[slot.pos[0], MAP.trunk], [160, MAP.trunk], [160, MAP.branch]]);
  // from the death stop straight on into the died terminus
  const died = termSlot(TERMINI.indexOf('died'), 0);
  const p = pathBetween(LOC.death, died);
  assert.deepEqual(p[p.length - 1], died.pos);
  assert.ok(p.every(([, y]) => y > MAP.trunk), 'without going back up to the trunk');
  // a lap of the loop starts and ends at the visit stop
  const lap = lapPoints();
  assert.deepEqual(lap[lap.length - 1], [RING.x, RING.y + RING.r]);
  assert.equal(RING.y + RING.r, MAP.trunk);
});

test('dots visit the stations of their real events, with a lap for each visit', () => {
  const w = datasimWorld;
  const p = datasim.participants.find((x) => x.outcome === 'died');
  assert.deepEqual(dayStops(w, p.id, p.endDay), ['study_end', 'death']);
  const screen = dayStops(w, p.id, p.screenDay);
  assert.equal(screen[0], 'participant');
  assert.ok(screen.includes('screening'));
  assert.deepEqual(dayStops(w, p.id, p.enrollDay).slice(0, 1), ['enrollment']);
  const visit = datasim.events.find((e) => e.participant === p.id && w.stationOf.get(e.id) === 'visit');
  assert.ok(dayStops(w, p.id, visit.day).join(' ').includes('visit lap'));
  // only trunk and branch events move a dot: never a lab, a medication or a data event
  const moving = new Set(['participant', 'screening', 'enrollment', 'visit', 'lap', 'adverse_event', 'deviation', 'treatment_end', 'study_end', 'death']);
  const seen = new Set();
  for (const e of datasim.events) {
    const key = `${e.participant}|${e.day}`;
    if (e.participant == null || seen.has(key)) continue;
    seen.add(key);
    for (const k of dayStops(w, e.participant, e.day)) assert.ok(moving.has(k), `${key} stops at ${k}`);
  }
  assert.ok(seen.size > 1000);
});

test('a followed participant\'s route runs through the stations of their events so far, into their terminus', () => {
  const w = datasimWorld;
  const p = datasim.participants.find((x) => x.outcome === 'died');
  const end = routeLines(w, sceneAt(w, datasimReplay.at(datasimReplay.lastDay)), p.id);
  assert.equal(end.stops[0], 'site');
  for (const k of ['participant', 'screening', 'enrollment', 'visit', 'study_end', 'death']) assert.ok(end.stops.includes(k), k);
  const visits = datasim.events.filter((e) => e.participant === p.id && w.stationOf.get(e.id) === 'visit').length;
  assert.equal(end.visits, visits);
  assert.equal(end.lines.length, end.stops.length, 'one line between each pair of stops, and one into the terminus');
  const into = end.lines[end.lines.length - 1];
  const slot = sceneAt(w, datasimReplay.at(datasimReplay.lastDay)).people.find((x) => x.id === p.id);
  assert.deepEqual(into[into.length - 1], [slot.x, slot.y]);
  // earlier, only the stops reached by then
  const mid = routeLines(w, sceneAt(w, datasimReplay.at(p.enrollDay)), p.id);
  assert.ok(mid.stops.includes('enrollment'));
  assert.ok(!mid.stops.includes('study_end'));
  assert.equal(mid.visits, datasim.events.filter((e) => e.participant === p.id && e.day <= p.enrollDay && w.stationOf.get(e.id) === 'visit').length);
  // before they are screened: nothing
  assert.deepEqual(routeLines(w, sceneAt(w, datasimReplay.at(0)), p.id), { stops: [], lines: [], visits: 0 });
});

// --- hits, selects and cards --------------------------------------------------------------

test('the hit test finds dots first, then lamps, stations, platforms, termini and yards', () => {
  const w = datasimWorld;
  const scene = sceneAt(w, datasimReplay.at(200));
  const p = scene.people[0];
  assert.deepEqual(hitTest(w, scene.people, p.x, p.y), { kind: 'person', id: p.id });
  for (const l of w.lamps) assert.deepEqual(hitTest(w, [], l.x + 1, l.y + 1), { kind: 'lamp', id: l.id });
  for (const s of STATIONS) assert.deepEqual(hitTest(w, [], s.x, s.y), { kind: 'station', id: s.key });
  assert.deepEqual(hitTest(w, [], RING.x, RING.y - RING.r), { kind: 'station', id: 'visit' }, 'the loop is the visit station');
  for (const pl of w.platforms) assert.deepEqual(hitTest(w, [], pl.cx, MAP.platformTop + 20), { kind: 'platform', id: pl.table });
  for (const [b, o] of TERMINI.entries()) assert.deepEqual(hitTest(w, [], terminus(b).cx, MAP.termBottom - 10), { kind: 'terminus', id: o });
  for (const k of Object.keys(YARDS)) assert.deepEqual(hitTest(w, [], YARDS[k].x, YARDS[k].y - 8), { kind: 'yard', id: k });
  assert.equal(hitTest(w, [], 470, 4), null, 'empty paper');
  assert.equal(hitTest(w, [], 2, 296), null, 'depot floor');
  assert.equal(hitTest(w, [], NaN, 5), null);
});

test('selects: a dot is a participant, a lamp a site, a platform a table; nothing else sends one', () => {
  assert.deepEqual(selectFor({ kind: 'person', id: 'S0001' }), { kind: 'participant', id: 'S0001' });
  assert.deepEqual(selectFor({ kind: 'lamp', id: '0X001' }), { kind: 'site', id: '0X001' });
  assert.deepEqual(selectFor({ kind: 'platform', id: 'Raw_LB' }), { kind: 'table', id: 'Raw_LB' });
  for (const kind of ['station', 'yard', 'terminus']) assert.equal(selectFor({ kind, id: 'x' }), null, kind);
  assert.equal(selectFor(null), null);
});

test('a platform card shows real columns, the latest row by the day, the count, and the followed participant\'s share', () => {
  const w = datasimWorld;
  const day = 150;
  const state = datasimReplay.at(day);
  const scene = sceneAt(w, state);
  const t = datasim.tables.Raw_AE;
  const latest = latestRow(w, 'Raw_AE', day);
  assert.ok(latest && latest.day <= day);
  assert.ok(t.rows.some((r) => r.every((v, i) => v === latest.values[i])), 'one of the table\'s own rows');
  const someone = datasim.events.find((e) => e.type === 'ae' && e.day < 100).participant;
  const model = cardModel(w, state, scene, { kind: 'platform', id: 'Raw_AE' }, { follow: someone });
  assert.equal(model.title, 'Raw_AE');
  assert.deepEqual(model.row.pairs, t.columns.slice(0, 12).map((c, i) => [c, latest.values[i] == null ? '' : String(latest.values[i])]));
  assert.equal(model.row.more, Math.max(0, t.columns.length - 12));
  assert.ok(model.lines.some(([k, v]) => k === 'rows' && v === `${state.counts.Raw_AE} by ${state.date}, ${state.totals.Raw_AE} in the study`));
  assert.ok(model.lines.some(([k, v]) => k === 'columns' && v === `${t.columns.length}: ${t.columns.join(', ')}`));
  const col = t.columns.indexOf('event_id');
  const mineByHand = t.rows.filter((r) => {
    const e = w.eventsById.get(r[col]);
    return e.participant === someone && countUpTo1(w, 'Raw_AE', r) <= day;
  }).length;
  assert.equal(rowsOf(w, 'Raw_AE', someone, day), mineByHand);
  assert.ok(mineByHand > 0);
  assert.ok(model.lines.some(([, v]) => v === `${mineByHand} of them belong to ${someone}, the participant followed.`));
  assert.ok(!cardModel(w, state, scene, { kind: 'platform', id: 'Raw_AE' }).lines.some(([, v]) => /belong to/.test(v)), 'no share without a follow');
  assert.equal(latestRow(w, 'Raw_AE', 0), null);
  assert.equal(latestRow(w, 'nope', 10), null);
});

/** The day a row enters, worked out by hand from its entered_dt or its event. */
function countUpTo1(world, table, row) {
  const t = world.study.tables[table];
  const entered = row[t.columns.indexOf('entered_dt')];
  if (entered != null) return Math.round((Date.parse(entered) - Date.parse(world.study.meta.startDate)) / 86400000);
  return world.eventsById.get(row[t.columns.indexOf('event_id')]).day;
}

test('every card kind builds from the study, and station cards say only general things', () => {
  const s = tinyStudy();
  const w = buildWorld(s);
  const state = createReplay(s).at(60);
  const scene = sceneAt(w, state);
  const hits = [
    { kind: 'person', id: 'P004' },
    { kind: 'lamp', id: 'S02' },
    ...STATIONS.map((x) => ({ kind: 'station', id: x.key })),
    { kind: 'platform', id: 'LB' },
    ...TERMINI.map((o) => ({ kind: 'terminus', id: o })),
    { kind: 'yard', id: 'screening' },
    { kind: 'yard', id: 'hub' },
  ];
  const { h } = createDom(createFakeDocument());
  for (const hit of hits) {
    const m = cardModel(w, state, scene, hit);
    assert.ok(m && m.title, `${hit.kind} ${hit.id} card`);
    assert.ok(cardNodes(h, m).length >= 2);
  }
  assert.equal(cardModel(w, state, scene, { kind: 'person', id: 'nobody' }), null);
  assert.equal(cardModel(w, state, scene, { kind: 'weird', id: 'x' }), null);
  assert.equal(cardModel(w, state, scene, { kind: 'yard', id: 'nowhere' }), null);
  assert.match(cardModel(w, state, scene, { kind: 'station', id: 'site' }).lines.find(([k]) => k === 'sites open')[1], /^\d+ of 3$/);
  assert.ok(cardModel(w, state, scene, { kind: 'station', id: 'lab_panel' }).lines.some(([k, v]) => k === 'writes to' && v === 'LB'));
  assert.equal(cardModel(w, state, scene, { kind: 'terminus', id: 'withdrew' }).lines.find(([k]) => k === 'here')[1], '1 so far');
  // the station texts are general: no counts of anything, no quotes, no level badges
  for (const [k, text] of Object.entries(STATION_TEXT)) {
    assert.doesNotMatch(text, /\b(?:one|two|three|four|five|six|seven|eight|nine|ten)\b(?! (?:lap|row|stop|terminus)\b)/i, k);
    assert.doesNotMatch(text, /\d|datasim says|level|calls|appends/i, k);
  }
  assert.deepEqual(Object.keys(STATION_TEXT).sort(), STATIONS.map((x) => x.key).sort());
});

// --- the source keeps no made-up values and no HTML strings ------------------------------

test('the view carries none of the design sketch\'s invented values, and builds no markup from strings', () => {
  const dir = fileURLToPath(new URL('../views/subway/', import.meta.url));
  const files = readdirSync(dir).filter((f) => f.endsWith('.js') || f.endsWith('.css'));
  assert.deepEqual(files.sort(), ['cards.js', 'draw.js', 'index.js', 'subway.css', 'world.js']);
  const invented = [
    'AE_TERMS', 'LABS', 'PDS', 'illustrative', 'illus', 'rowValues', 'COLUMNS', 'subjid\\(', 'generateStudy', 'createLedger',
    'SM_DATA', 'StudyMachine', 'SubwayMap', 'location.hash', 'visit_schedule', 'datasim says', 'six sites', 'six lamps',
    'Nausea', 'Fatigue', 'Headache', 'Ondansetron', 'Filgrastim', 'HGB', 'WBC', 'Visit window', 'Lab sample missed',
    'Dose held', 'Sudden death', 'Lost to Follow-Up', 'Math\\.random',
  ];
  for (const f of files) {
    const src = readFileSync(dir + f, 'utf8');
    for (const word of invented) assert.ok(!new RegExp(`\\b${word}`).test(src), `${f} has ${word}`);
    if (f.endsWith('.js')) {
      const code = stripComments(src);
      assert.doesNotMatch(code, /innerHTML|outerHTML|insertAdjacentHTML|createContextualFragment|DOMParser/, `${f} builds markup from strings`);
      assert.doesNotMatch(code, /['"`]\s*<[a-z]/i, `${f} has a string of markup`);
    }
  }
});

test('the stylesheet keeps to the view\'s own classes', () => {
  const css = readFileSync(fileURLToPath(new URL('../views/subway/subway.css', import.meta.url)), 'utf8');
  const rules = css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@media[^{]*\{/g, '').split('}');
  for (const rule of rules) {
    const sel = rule.split('{')[0].trim();
    if (!sel) continue;
    for (const part of sel.split(',')) assert.match(part.trim(), /^\.sm-subway-/, `selector ${part.trim()}`);
  }
  assert.doesNotMatch(css, /#[a-z][\w-]*\s*[{,]/i, 'no id selectors');
});

// --- the mount contract ---------------------------------------------------------------

test('the module has the shape of a view and is registered after under the city', () => {
  assert.deepEqual(checkView(subway), []);
  assert.equal(subway.meta.id, 'subway');
  assert.equal(subway.meta.pixel, true);
  assert.equal(subway.meta.version, 0);
  assert.ok(Object.isFrozen(subway.meta));
  const i = VIEWS.findIndex((v) => v.view === subway);
  assert.equal(VIEWS[i - 1].view.meta.id, 'under-city');
  assert.equal(VIEWS[i].css, 'subway/subway.css');
});

test('mount draws on a pixel stage, and destroy leaves the element as it found it', () => {
  for (const study of [tinyStudy(), datasim]) {
    const env = makeDoc();
    const host = env.doc.createElement('div');
    host.setAttribute('class', 'mine');
    host.appendChild(env.doc.createTextNode('host text'));
    const before = snapshotOf(host);
    const handle = subway.mount(host, study, { reducedMotion: false });
    assert.deepEqual(checkHandle(handle), []);
    assert.equal(host.childNodes.length, 2, 'one frame from the stage');
    assert.equal(host.byClass('sm-stage-pixel').length, 1);
    const log = ctxLog(host);
    assert.ok(log.some((c) => c[0] === 'drawImage'), 'the static layer');
    assert.ok(log.some((c) => c[0] === 'fillRect'), 'the day');
    assert.equal(host.byClass('sm-subway-plate-platform').length, Object.keys(study.tables).length);
    assert.equal(host.byClass('sm-subway-plate-station').length, STATIONS.length);
    assert.equal(host.byClass('sm-subway-plate-term').length, 5);
    assert.equal(host.byClass('sm-subway-plate-yard').length, 2);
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
    const out = { log: log.slice(), plates: host.byClass('sm-subway-plates')[0].textContent };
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
  // with motion: once a step's rides and tickets arrive, the frames stop and the picture is the day's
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
    assert.equal(host.byClass('sm-subway-plates')[0].textContent, want.plates);
    handle.destroy();
  }
});

test('a jump places everyone at rest; only a step forward of one to three days animates', () => {
  const { handle, pending, settle, advance } = mounted(datasim, { reducedMotion: false });
  handle.setDay(100);
  assert.equal(pending.size, 0, 'a jump: nothing moves');
  handle.setDay(101);
  assert.equal(pending.size, 1, 'a step: frames run');
  handle.setDay(101);
  assert.equal(pending.size, 0, 'the same day again: at rest');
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
  // reduced motion and no frame clock: never
  for (const [opts, docOpts] of [[{ reducedMotion: true }, {}], [{ reducedMotion: false }, { frames: false }]]) {
    const m = mounted(datasim, opts, docOpts);
    m.handle.setDay(100);
    m.handle.setDay(101);
    assert.equal(m.pending.size, 0);
    m.handle.destroy();
  }
});

test('a newly screened participant rides from the site stop through their stations to the screening yard', () => {
  const p = datasim.participants.find((x) => x.screenDay > 100 && x.screenDay < 200);
  const m = mounted(datasim, { reducedMotion: false });
  m.handle.setDay(p.screenDay - 1);
  m.handle.setDay(p.screenDay);
  const rest = sceneAt(datasimWorld, datasimReplay.at(p.screenDay)).people.find((x) => x.id === p.id);
  let seenAtParticipant = false;
  let seenMoving = false;
  for (let i = 0; i < 200 && m.pending.size > 0; i++) {
    m.advance(20);
    m.move(LOC.participant.pos[0], LOC.participant.pos[1]);
    const text = card(m.host).textContent;
    if (/^participant /.test(text)) seenAtParticipant = true;
    m.move(rest.x, rest.y);
    if (!/^participant /.test(card(m.host).textContent)) seenMoving = true;
  }
  m.settle();
  m.move(rest.x, rest.y);
  assert.match(card(m.host).textContent, new RegExp(`^participant ${p.id}`), 'resting in their yard slot at the end');
  assert.ok(seenAtParticipant, 'a dot passed the participant stop');
  assert.ok(seenMoving, 'the slot was empty while they rode');
  m.handle.destroy();
});

test('platform labels count the rows that have landed, and catch up as tickets land', () => {
  const m = mounted(datasim, { reducedMotion: false });
  m.handle.setDay(138);
  m.handle.setDay(139);
  const counts = datasimReplay.at(139).counts;
  const plates = m.host.byClass('sm-subway-plate-platform');
  const shown = () => plates.map((p) => Number(p.byClass('sm-subway-plate-count')[0].textContent));
  const early = shown();
  datasimWorld.platforms.forEach((t, i) => assert.ok(early[i] <= counts[t.table], t.table));
  assert.ok(early.some((n, i) => n < counts[datasimWorld.platforms[i].table]), 'some rows still on their way');
  m.settle();
  assert.deepEqual(shown(), datasimWorld.platforms.map((t) => counts[t.table]));
  m.handle.destroy();
});

test('dots are drawn in their status colors, platforms in their table colors; follow fades the rest and lights the route', () => {
  const s = tinyStudy();
  const { host, handle } = mounted(s, { day: 60 });
  const fills = () => new Set(ctxLog(host).filter((c) => c[0] === 'set' && c[1] === 'fillStyle').map((c) => c[2]));
  handle.setDay(60);
  const state = createReplay(s).at(60);
  let f = fills();
  for (const status of new Set(state.statuses.values())) if (status !== 'waiting') assert.ok(f.has(statusColor(status)), status);
  for (const t of Object.keys(s.tables)) if (state.counts[t] > 0) assert.ok(f.has(tableColor(t)), t);
  assert.ok(!f.has(UI_COLORS.focus), 'no yellow before a follow');
  ctxLog(host).length = 0;
  handle.follow('P004');
  f = fills();
  assert.ok(f.has(UI_COLORS.focus), 'the route and ring in yellow');
  const alphas = ctxLog(host).filter((c) => c[0] === 'set' && c[1] === 'globalAlpha').map((c) => c[2]);
  assert.ok(alphas.includes(0.25), 'everyone else dimmed');
  ctxLog(host).length = 0;
  handle.follow(null);
  assert.ok(!fills().has(UI_COLORS.focus), 'null stops following');
  handle.destroy();
});

test('follow and setDay never send select; clicks on a dot, a lamp and a platform do', () => {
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
  click(person.x, person.y);
  assert.deepEqual(got.pop(), { kind: 'participant', id: 'P005' });
  assert.equal(cardShown(host), false, 'a dot click shows no card');

  const lamp = world.lamps.find((l) => l.id === 'S02');
  click(lamp.x + 1, lamp.y + 1);
  assert.deepEqual(got.pop(), { kind: 'site', id: 'S02' });
  assert.ok(cardShown(host), 'the lamp card is pinned');
  assert.match(card(host).textContent, /site S02/);

  const pl = world.platformByTable.get('LB');
  click(pl.cx, MAP.platformTop + 20);
  assert.deepEqual(got.pop(), { kind: 'table', id: 'LB' });
  assert.match(card(host).textContent, /^LB/);

  for (const [x, y, what] of [
    [LOC.visit.pos[0], LOC.visit.pos[1], /^visits/],
    [terminus(1).cx, MAP.termBottom - 30, /^Completed/],
    [YARDS.hub.x + 40, YARDS.hub.y - 30, /^On study, between visits/],
  ]) {
    click(x, y);
    assert.equal(got.length, 0, `${what} sends nothing`);
    assert.ok(cardShown(host));
    assert.match(card(host).textContent, what);
  }
  root.dispatch('keydown', { key: 'a' });
  assert.ok(cardShown(host), 'other keys leave it');
  root.dispatch('keydown', { key: 'Escape' });
  assert.equal(cardShown(host), false, 'Escape closes a pinned card');

  click(470, 4);
  assert.equal(cardShown(host), false, 'empty paper shows nothing');
  move(pl.cx, MAP.platformTop + 20);
  assert.ok(cardShown(host), 'hover shows a card');
  stageCanvas(host).dispatch('mouseleave', {});
  assert.equal(cardShown(host), false);
  for (const p of got) assert.deepEqual(checkSelect(p), []);
  off();
  click(pl.cx, MAP.platformTop + 20);
  assert.equal(got.length, 0, 'off() stops delivery');
  handle.destroy();
});

test('plates work like the things they name, and say the full table name', () => {
  const s = tinyStudy();
  const { host, handle } = mounted(s, { day: 60 });
  const got = [];
  handle.on('select', (p) => got.push(p));
  const plate = host.byClass('sm-subway-plate-platform').find((b) => b.byClass('sm-subway-plate-name')[0].textContent === 'AE');
  assert.match(plate.getAttribute('aria-label'), /^Table Raw_AE: \d+ rows by \d{4}-\d{2}-\d{2}, 6 in the study$/);
  assert.equal(plate.byClass('sm-subway-plate-count')[0].textContent, String(createReplay(s).at(60).counts.Raw_AE));
  plate.dispatch('click', {});
  assert.deepEqual(got.pop(), { kind: 'table', id: 'Raw_AE' });
  assert.ok(cardShown(host));
  assert.match(card(host).textContent, /^Raw_AE/, 'the card has the full name');
  plate.dispatch('click', {});
  assert.equal(cardShown(host), false, 'a second click closes it');
  assert.deepEqual(got.pop(), { kind: 'table', id: 'Raw_AE' }, 'and selects the table again');
  const station = host.byClass('sm-subway-plate-station')[0];
  station.dispatch('mouseenter', {});
  assert.ok(cardShown(host));
  station.dispatch('mouseleave', {});
  assert.equal(cardShown(host), false);
  const term = host.byClass('sm-subway-plate-term')[0];
  term.dispatch('click', {});
  assert.equal(got.length, 0, 'a terminus plate sends nothing');
  handle.destroy();
});

test('the snapshot stamp shows only when the study has snapshots', () => {
  const fx = mounted(tinyStudy());
  const stamp = fx.host.byClass('sm-subway-stamp')[0];
  fx.handle.setDay(59);
  assert.ok(stamp.hasAttribute('hidden'));
  fx.handle.setDay(60);
  assert.equal(stamp.hasAttribute('hidden'), false);
  assert.match(stamp.textContent, /^SNAPSHOT 1 · as_of \d{4}-\d{2}-\d{2}$/);
  assert.ok(stamp.hasClass('sm-subway-stamp-fresh'));
  fx.handle.setDay(90);
  assert.equal(stamp.hasClass('sm-subway-stamp-fresh'), false);
  fx.handle.destroy();
  const ds = mounted(datasim);
  for (const d of [0, 100, 365]) {
    ds.handle.setDay(d);
    assert.ok(ds.host.byClass('sm-subway-stamp')[0].hasAttribute('hidden'), `datasim day ${d}`);
  }
  ds.handle.destroy();
});

test('a stage given in options must be a pixel stage inside el, and stays after destroy', () => {
  const { doc } = makeDoc();
  const host = doc.createElement('div');
  const elsewhere = doc.createElement('div');
  assert.throws(() => subway.mount(host, tinyStudy(), { stage: createStage(elsewhere, { pixel: true }) }), /must sit inside el/);
  assert.throws(() => subway.mount(host, tinyStudy(), { stage: createStage(host, { pixel: false }) }), /pixel stage/);
  host.removeChild(host.childNodes[0]);
  const stage = createStage(host, { pixel: true });
  stage.root.rect = { left: 0, top: 0, width: 960, height: 600 };
  stage.canvas.style.setProperty('cursor', 'crosshair');
  const handle = subway.mount(host, tinyStudy(), { stage, reducedMotion: true });
  assert.equal(host.childNodes.length, 1, 'no second frame');
  assert.equal(stage.root.byClass('sm-subway-layer').length, 1);
  stage.canvas.dispatch('mousemove', { clientX: 4, clientY: 4 });
  handle.destroy();
  assert.equal(host.childNodes.length, 1, 'the stage stays');
  assert.equal(stage.root.byClass('sm-subway-layer').length, 0, 'the layer goes');
  assert.equal(stage.root.listeners.get('keydown').size, 0, 'the key listener goes');
  assert.equal(stage.canvas.listeners.get('click').size, 0, 'the click listener goes');
  assert.equal(stage.canvas.style.getPropertyValue('cursor'), 'crosshair', 'the host\'s cursor is back');
  stage.destroy();
  assert.throws(() => subway.mount(null, tinyStudy()), TypeError);
  const bad = tinyStudy();
  bad.meta.endDay = -1;
  const h2 = doc.createElement('div');
  assert.throws(() => subway.mount(h2, bad), TypeError);
  assert.throws(() => subway.mount(h2, tinyStudy(), { day: '5' }), TypeError);
  assert.equal(h2.childNodes.length, 0, 'nothing added before the throw');
});

test('two mounts on one page are independent', () => {
  const { doc } = makeDoc();
  const a = doc.createElement('div');
  const b = doc.createElement('div');
  const ha = subway.mount(a, tinyStudy(), { reducedMotion: true });
  const hb = subway.mount(b, tinyStudy(), { reducedMotion: true });
  const before = ctxLog(b).length;
  ha.setDay(70);
  ha.follow('P001');
  assert.equal(ctxLog(b).length, before);
  ha.destroy();
  assert.equal(a.childNodes.length, 0);
  assert.equal(b.childNodes.length, 1);
  hb.destroy();
});

test('tickets and rides speed up with the pace the host steps at', () => {
  assert.equal(paceFactor(0), 1);
  assert.equal(paceFactor(4), 1);
  assert.equal(paceFactor(16), 2);
  assert.equal(paceFactor(1000), 3);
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

// --- mended after review -----------------------------------------------------------------

/** How many fillRect calls of a size were made in a color, from a recording context's log. */
function rectsIn(log, color, w, h) {
  let n = 0;
  let cur = null;
  for (const c of log) {
    if (c[0] === 'set' && c[1] === 'fillStyle') cur = c[2];
    if (c[0] === 'fillRect' && cur === color && c[3] === w && c[4] === h) n += 1;
  }
  return n;
}

/** True when a one-pixel fillRect at x, y was made in a color. */
function pixelIn(log, color, x, y) {
  let cur = null;
  for (const c of log) {
    if (c[0] === 'set' && c[1] === 'fillStyle') cur = c[2];
    if (c[0] === 'fillRect' && cur === color && c[1] === x && c[2] === y && c[3] === 1 && c[4] === 1) return true;
  }
  return false;
}

test('the followed participant\'s tickets never use up the room of everyone else\'s', () => {
  const day = rowsEntering(datasimWorld, 139);
  const someone = day.find((e) => e.participant).participant;
  const others = day.filter((e) => e.participant !== someone).length;
  assert.ok(others > MAX_TICKETS);
  // 40 of theirs already on their way, nobody else's: everyone else still gets the full 140
  const sent = ticketsToSend(day, MAX_MINE_TICKETS, someone, { mine: MAX_MINE_TICKETS });
  assert.equal(sent.filter((t) => !t.mine).length, MAX_TICKETS);
  assert.equal(sent.filter((t) => t.mine).length, 0, 'their own cap is full');
  // 140 others and 40 of theirs: the 180 in all is never passed
  assert.equal(ticketsToSend(day, MAX_TICKETS + MAX_MINE_TICKETS, someone, { mine: MAX_MINE_TICKETS }).length, 0);
  // 100 others and 40 of theirs: 40 more others
  assert.equal(ticketsToSend(day, 100 + MAX_MINE_TICKETS, someone, { mine: MAX_MINE_TICKETS }).length, 40);
});

test('a ticket is framed only while its participant is followed', () => {
  const p = 'S0001';
  const day = datasimWorld.rowsByDay.findIndex((rows) => rows.filter((r) => r.participant === p).length > 2);
  const m = mounted(datasim, { reducedMotion: false });
  m.handle.follow(p);
  m.handle.setDay(day - 1);
  m.handle.setDay(day);
  const log = ctxLog(m.host);
  m.advance(16);
  log.length = 0;
  for (let i = 0; i < 6; i++) m.advance(100);
  assert.ok(rectsIn(log, UI_COLORS.focus, 7, 5) > 0, `${p}'s tickets are framed on day ${day}`);
  log.length = 0;
  m.handle.follow(null);
  m.advance(16);
  assert.ok(m.pending.size > 0, 'tickets still on their way');
  assert.equal(rectsIn(log, UI_COLORS.focus, 7, 5), 0, 'no frame once nobody is followed');
  log.length = 0;
  const other = datasim.participants.find((x) => x.id !== p).id;
  m.handle.follow(other);
  m.advance(16);
  assert.equal(rectsIn(log, UI_COLORS.focus, 7, 5), 0, 'nor while someone else is followed');
  m.handle.destroy();
});

test('a row dated before the study starts counts from day 0, as the replay counts it', () => {
  const s = tinyStudy();
  s.tables.LB.dayColumn = 'lb_dt';
  const date = s.tables.LB.columns.indexOf('lb_dt');
  s.tables.LB.rows[0][date] = '2026-11-30';
  // a valid study has no such row (the replay refuses it), so the world is built directly
  assert.throws(() => createReplay(s), /lb_dt must be a date within the study/);
  const w = buildWorld(s);
  assert.deepEqual(rowsEntering(w, 0).filter((e) => e.table === 'LB').map((e) => e.row), [0]);
  assert.equal(w.tableRows.get('LB').days.length, s.tables.LB.rows.length, 'every row is tracked');
  assert.equal(latestRow(w, 'LB', 0).values[date], '2026-11-30');
  assert.equal(rowsOf(w, 'LB', 'P001', 0), 1);
});

test('a platform card counts the rows that have landed, as its plate does, while tickets are on their way', () => {
  const state = datasimReplay.at(139);
  const scene = sceneAt(datasimWorld, state);
  const hit = { kind: 'platform', id: 'Raw_LB' };
  const rows = (model) => model.lines.find(([k]) => k === 'rows')[1];
  const n = state.counts.Raw_LB;
  assert.equal(rows(cardModel(datasimWorld, state, scene, hit, { inFlight: { Raw_LB: 3 } })), `${n - 3} by ${state.date} (3 arriving), ${state.totals.Raw_LB} in the study`);
  assert.equal(rows(cardModel(datasimWorld, state, scene, hit, { inFlight: { Raw_LB: 0 } })), `${n} by ${state.date}, ${state.totals.Raw_LB} in the study`);
  // in the mounted view, the card and the plate agree on every frame
  const m = mounted(datasim, { reducedMotion: false });
  m.handle.setDay(138);
  m.handle.setDay(139);
  const pl = datasimWorld.platformByTable.get('Raw_LB');
  m.move(pl.cx, MAP.platformTop + 20);
  const plate = m.host.byClass('sm-subway-plate-platform').find((b) => b.getAttribute('aria-label').startsWith('Table Raw_LB:'));
  const plateCount = () => plate.byClass('sm-subway-plate-count')[0].textContent;
  const cardCount = () => /rows: (\d+) by/.exec(card(m.host).textContent)[1];
  assert.ok(Number(plateCount()) < n, 'rows still on their way');
  for (let i = 0; i < 400 && m.pending.size > 0; i++) {
    assert.equal(cardCount(), plateCount(), `frame ${i}`);
    m.advance(20);
  }
  assert.equal(cardCount(), String(n));
  assert.doesNotMatch(card(m.host).textContent, /arriving/);
  m.handle.destroy();
});

test('a dot reaching a marked point of its route makes that station pulse', () => {
  const a = { x: 0, y: 0, route: [{ x: 4, y: 0 }, { x: 8, y: 0, flash: 'screening' }, { x: 8, y: 4 }] };
  const got = [];
  ride(a, 6, (k) => got.push(k));
  assert.deepEqual(got, []);
  ride(a, 2, (k) => got.push(k));
  assert.deepEqual(got, ['screening']);
  ride(a, 10, (k) => got.push(k));
  assert.deepEqual(got, ['screening'], 'once');
  assert.equal(ride({ x: 0, y: 0, route: [{ x: 1, y: 0, flash: 'x' }] }, 5), false, 'no callback needed');
});

test('a station a dot rides to pulses when the dot arrives, not when the day steps', () => {
  // a participant screened on a quiet day rides from the site stop to the screening stop: about 0.8 s
  const p = datasim.participants.find((x) => x.screenDay > 100 && datasim.participants.filter((y) => y.screenDay === x.screenDay).length === 1);
  const m = mounted(datasim, { reducedMotion: false });
  m.handle.setDay(p.screenDay - 1);
  m.handle.setDay(p.screenDay);
  const log = ctxLog(m.host);
  const screening = STATIONS.find((s) => s.key === 'screening');
  const seen = [];
  for (let i = 1; i <= 200 && m.pending.size > 0; i++) {
    log.length = 0;
    m.advance(20);
    if (pixelIn(log, UI_COLORS.focus, screening.x + 7, screening.y)) seen.push(i * 20);
  }
  // a step-time pulse is over by 350 ms; the new dot reaches the stop after about 780 ms
  assert.ok(seen.some((t) => t >= 600), `the stop pulsed when the new dot got there (${seen.join(', ')} ms)`);
  m.handle.destroy();
});

test('platform labels stand in one row when they all fit, and the lower row hangs from its platforms', () => {
  const fx = buildWorld(tinyStudy());
  assert.ok(fx.platforms.every((p) => p.row === 0), 'the fixture\'s six fit in one row');
  assert.deepEqual(datasimWorld.platforms.map((p) => p.row), datasimWorld.platforms.map((_, i) => i % 2), 'datasim\'s 23 alternate');
  // the leader: a 1 x 12 line under each lower-row platform, in the static layer
  const env = makeDoc();
  const host = env.doc.createElement('div');
  const handle = subway.mount(host, datasim, { reducedMotion: true });
  const bg = env.canvases.find((c) => c !== stageCanvas(host));
  const log = bg.getContext('2d').log;
  for (const p of datasimWorld.platforms) {
    const leader = log.some((c) => c[0] === 'fillRect' && c[1] === p.cx && c[2] === MAP.platformBottom + 3 && c[3] === 1 && c[4] === 12);
    assert.equal(leader, p.row === 1, p.table);
  }
  handle.destroy();
});

test('plates near the screen-failure split and on the data line stand clear of each other and of the lines', () => {
  const at = (k) => STATIONS.find((s) => s.key === k);
  const span = (s) => {
    const w = s.name.length * 2.7 + 4;
    const [x, , a] = s.label;
    return a === 'l' ? [x, x + w] : a === 'r' ? [x - w, x] : [x - w / 2, x + w / 2];
  };
  const [e0, e1] = span(at('enrollment'));
  assert.ok(e0 > at('enrollment').x + 1, 'the enrollment plate starts right of the spur and its ink edge');
  assert.ok(e1 < at('adverse_event').x - 2, 'and ends left of the adverse event line and its ink edge');
  assert.ok(span(at('screening'))[1] < e0, 'clear of the screening plate');
  const data = ['data_entry', 'data_change', 'data_query'].map((k) => span(at(k)));
  for (let i = 1; i < data.length; i++) assert.ok(data[i - 1][1] + 1 <= data[i][0], `data plates ${i - 1} and ${i} do not touch`);
});
