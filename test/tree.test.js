// The Christmas tree view: its pure parts (tiers, the event mapping, the
// scene for a day, presents, the foot of the tree, paths, hit test, cards,
// label layout) and its mount contract, on the fixture and on the vendored
// datasim study, with a stand-in document and a recording canvas.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { checkView, checkHandle, checkSelect } from '../core/contract.js';
import { createReplay } from '../core/replay.js';
import { createStage } from '../core/stage.js';
import { statusColor, statusName, tableColor, UI_COLORS } from '../core/palette.js';
import { fromDatasimPrebuilt } from '../adapter/datasim.js';
import * as tree from '../views/tree/index.js';
import { plateSpots, rowsToDrop, fairOrder, paceFactor, snowClock, SNOW_DAY, MAX_FALLING, MAX_MINE_FALLING } from '../views/tree/index.js';
import {
  TREE,
  DRIFT,
  GROUPS,
  ORNAMENT_KINDS,
  MAX_VISIT_TIERS,
  TYPE_ROLE,
  roleForType,
  rolesOfEvents,
  tierNames,
  layoutTiers,
  layoutPresents,
  presentLabel,
  presentLevel,
  presentDepth,
  plateWidth,
  presentPlateWidth,
  PRESENT_PLATE_HEIGHT,
  PLATE_HEIGHT,
  PRESENT_LABEL_CHARS,
  groupBox,
  groupCapacity,
  DRIFT_CAPACITY,
  buildWorld,
  sceneAt,
  rowsEntering,
  pathOf,
  hitTest,
  selectFor,
  latestRow,
  fitUnits,
  followMarks,
  countUpTo,
} from '../views/tree/world.js';
import { cardModel, cardNodes } from '../views/tree/cards.js';
import { SHAPES } from '../views/tree/draw.js';
import { VIEWS } from '../views/index.js';
import { createDom } from '../core/dom.js';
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
  return { doc, pending, advance, run: (n, ms = 50) => { for (let i = 0; i < n; i++) advance(ms); } };
}

const stageCanvas = (host) => host.byTag('canvas')[0];
const ctxLog = (host) => stageCanvas(host).getContext('2d').log;

/** Mount on a fresh host; the stage root is shown at 2x, at 0,0, so a client pixel is half a stage pixel. */
function mounted(study, options = {}, docOptions = {}) {
  const env = makeDoc(docOptions);
  const host = env.doc.createElement('div');
  const handle = tree.mount(host, study, { reducedMotion: true, ...options });
  const root = host.byClass('sm-stage')[0];
  root.rect = { left: 0, top: 0, width: 960, height: 600 };
  const click = (x, y) => stageCanvas(host).dispatch('click', { clientX: x * 2, clientY: y * 2 });
  const move = (x, y) => stageCanvas(host).dispatch('mousemove', { clientX: x * 2, clientY: y * 2 });
  return { ...env, host, handle, root, click, move };
}

const card = (host) => host.byClass('sm-tree-card')[0];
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

/** Every element under a node, itself first. */
function elementsOf(node, out = []) {
  if (node.nodeType !== 1) return out;
  out.push(node);
  for (const k of node.childNodes) elementsOf(k, out);
  return out;
}

const studies = () => [
  ['fixture', tinyStudy()],
  ['datasim', datasim],
];

// --- layout ---------------------------------------------------------------------------

test('the tree, its lights, hooks, groups, drift and presents fit inside 480 x 300', () => {
  for (const [label, study] of studies()) {
    const world = label === 'datasim' ? datasimWorld : buildWorld(study);
    assert.equal(world.tiers.length, 2 + world.visitTiers, label);
    for (const t of world.tiers) {
      assert.ok(t.top >= TREE.top && t.bottom <= TREE.bottom && t.top < t.mid && t.mid < t.bottom, `${label} ${t.key} band`);
      assert.ok(TREE.cx - t.halfAt(t.bottom) >= 0 && TREE.cx + t.halfAt(t.bottom) < TREE.width, `${label} ${t.key} width`);
      for (const [x, y] of t.slots) {
        assert.ok(y > t.top && y < t.bottom, `${label} ${t.key} slot y ${y}`);
        assert.ok(Math.abs(x - TREE.cx) <= t.halfAt(y) - 2, `${label} ${t.key} slot ${x},${y} inside the outline`);
      }
      for (const [x, y] of t.hooks) assert.ok(Math.abs(x - TREE.cx) <= t.halfAt(t.bottom) - 3 && y < t.bottom + 2, `${label} ${t.key} hook`);
      assert.equal(new Set(t.slots.map((s) => s.join())).size, t.slots.length, 'slots do not share a place');
    }
    for (const g of GROUPS) {
      const b = groupBox(g);
      assert.ok(b.x >= 0 && b.x + b.w <= TREE.width && b.y + b.h < TREE.bowTop, `${label} ${g} box`);
    }
    for (const p of world.presents) assert.ok(p.x >= 0 && p.x + p.w <= TREE.width && p.w >= 3, `${label} ${p.table}`);
    for (let i = 1; i < world.presents.length; i++) assert.ok(world.presents[i - 1].x + world.presents[i - 1].w + 2 <= world.presents[i].x);
  }
  assert.equal(datasimWorld.presents.length, 23);
  // the tree has room for the busiest day on every tier, so no light shares a slot
  for (let d = 0; d <= datasimReplay.lastDay; d += 1) assert.equal(sceneAt(datasimWorld, datasimReplay.at(d)).overflow, 0, `day ${d}`);
  for (let n = 1; n <= 2 + MAX_VISIT_TIERS; n++) {
    const tiers = layoutTiers(n);
    assert.equal(tiers.length, n);
    assert.equal(tiers[0].top, TREE.top);
    assert.equal(tiers[n - 1].bottom, TREE.bottom);
  }
  for (let n = 1; n <= 40; n++) {
    const list = layoutPresents(Array.from({ length: n }, (_, i) => `T${i}`));
    for (let i = 0; i < n; i++) {
      assert.ok(list[i].x >= 0 && list[i].x + list[i].w <= TREE.width, `n=${n}`);
      if (i > 0) assert.ok(list[i - 1].x + list[i - 1].w < list[i].x, `n=${n} #${i} clear`);
    }
  }
  assert.ok(groupCapacity('completed') >= 56 && groupCapacity('withdrew') >= 10 && DRIFT_CAPACITY >= 32, 'datasim fits at the foot');
});

test('labels stand inside the stage and clear of each other, with their longest counts', () => {
  for (const [label, study] of studies()) {
    const world = label === 'datasim' ? datasimWorld : buildWorld(study);
    const replay = label === 'datasim' ? datasimReplay : createReplay(study);
    const last = replay.at(replay.lastDay);
    const digits = (n) => String(n).length;
    const most = (kind, id) => {
      if (kind === 'present') return last.totals[id] || 0;
      if (kind === 'tier' || kind === 'group' || kind === 'drift') return study.participants.length;
      return 99999;
    };
    const spots = plateSpots(world, (g) => (g === 'ongoing' ? 'on study' : statusName(g).toLowerCase()));
    assert.equal(spots.length, ORNAMENT_KINDS.length + world.tiers.length + GROUPS.length + 1 + world.presents.length);
    const boxes = spots.map((s) => {
      const n = digits(most(s.hit.kind, s.hit.id));
      const column = s.kind === 'present';
      const w = column ? presentPlateWidth(Math.max(s.name.length, n + 1)) : plateWidth(s.name.length + 1 + n);
      const h = column ? PRESENT_PLATE_HEIGHT : PLATE_HEIGHT;
      if (column) assert.ok(s.name.length <= PRESENT_LABEL_CHARS, `${label} ${s.name} is short`);
      const x = s.anchor === 'l' ? s.x : s.anchor === 'r' ? s.x - w : s.x - w / 2;
      return { id: `${s.hit.kind}:${s.hit.id}`, x, y: s.y, w, h };
    });
    for (const a of boxes) assert.ok(a.x >= 0 && a.x + a.w <= TREE.width && a.y >= 0 && a.y + a.h <= TREE.height, `${label} ${a.id} inside`);
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i];
        const b = boxes[j];
        const apart = a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
        assert.ok(apart, `${label}: ${a.id} and ${b.id} overlap`);
      }
    }
    // tier labels stand left of the tree's outline at their own height
    for (const s of spots.filter((x) => x.kind === 'tier')) {
      const t = world.tiers.find((x) => x.key === s.hit.id);
      assert.ok(s.x < TREE.cx - t.halfAt(s.y + 6), `${label} ${t.key} label clear of the tree`);
    }
  }
  assert.equal(presentLabel('Raw_OverallResponse'), 'OverallResp.');
  assert.equal(presentLabel('Raw_OverallResponse', PRESENT_LABEL_CHARS), 'Overa.');
  assert.equal(presentLabel('LB'), 'LB');
  assert.ok(datasimWorld.presents.every((p) => p.row === 0), 'datasim\'s 23 present labels stand on one row');
  assert.deepEqual(tierNames(3, false).map((t) => t.name), ['screening', 'enrollment', 'visit 1', 'visit 2', 'visit 3']);
  assert.equal(tierNames(2, true).slice(-1)[0].name, 'visit 2+');
});

test('each ornament kind has its own shape and lane color', () => {
  const shapes = new Set(ORNAMENT_KINDS.map((k) => k.shape));
  const lanes = new Set(ORNAMENT_KINDS.map((k) => k.lane));
  assert.equal(shapes.size, ORNAMENT_KINDS.length);
  assert.equal(lanes.size, ORNAMENT_KINDS.length);
  for (const k of ORNAMENT_KINDS) assert.ok(SHAPES[k.shape], k.shape);
  const drawn = new Set(ORNAMENT_KINDS.map((k) => JSON.stringify(SHAPES[k.shape])));
  assert.equal(drawn.size, ORNAMENT_KINDS.length, 'no two kinds share a bitmap');
});

// --- which tier handles which event -------------------------------------------------

test('every datasim event type has a place on the tree', () => {
  const of = rolesOfEvents(datasim);
  const byType = new Map();
  for (const e of datasim.events) {
    if (!byType.has(e.type)) byType.set(e.type, new Set());
    byType.get(e.type).add(of.get(e.id));
  }
  const want = {
    study: 'star',
    site: 'star',
    participant: 'screening',
    ie: 'screening',
    baseline: 'screening',
    enrollment: 'enrollment',
    randomization: 'enrollment',
    visit: 'screening visit',
    lab_panel: 'lab',
    lab: 'lab',
    pk: 'lab',
    ae: 'ae',
    conmed: 'medication',
    anticancer: 'medication',
    pd: 'deviation',
    entry: 'entry',
    datachg: 'entry',
    query: 'query',
    treatment_end: 'foot',
    study_end: 'foot',
    consent: 'foot',
    death: 'foot',
  };
  assert.deepEqual(Array.from(byType.keys()).sort(), Object.keys(want).sort(), 'every datasim type is mapped here');
  for (const [type, role] of Object.entries(want)) assert.equal(Array.from(byType.get(type)).sort().join(' '), role, type);
  for (const e of datasim.events) assert.ok(of.has(e.id), `${e.id} has a role`);
  // a visit before enrollment (or by someone never enrolled) is a screening visit
  const people = new Map(datasim.participants.map((p) => [p.id, p]));
  for (const e of datasim.events) {
    if (e.type !== 'visit') continue;
    const p = people.get(e.participant);
    assert.equal(of.get(e.id), p.enrollDay == null || e.day < p.enrollDay ? 'screening' : 'visit', e.id);
  }
  // every ornament kind and tier role is one the tree draws
  const roles = new Set([...Object.values(TYPE_ROLE), ...ORNAMENT_KINDS.map((k) => k.key)]);
  for (const r of new Set(of.values())) assert.ok(roles.has(r), r);
  assert.equal(roleForType('ae'), 'ae', 'palette aliases');
  assert.equal(roleForType('datachg'), 'entry');
  assert.equal(roleForType('consent'), null, 'consent follows its parent');
  assert.equal(roleForType('toString'), null, 'no inherited names');
  // unknown types: the parent's role, else the participant's place, else the star
  const odd = tinyStudy();
  odd.events.push({ id: 'X1', parent: null, type: 'mystery', workflow: 'w', day: 3, participant: null, site: null });
  odd.events.push({ id: 'X2', parent: odd.events.find((e) => e.type === 'adverse_event').id, type: 'mystery', workflow: 'w', day: 20, participant: 'P001', site: 'S01' });
  odd.events.push({ id: 'X3', parent: null, type: 'mystery', workflow: 'w', day: 20, participant: 'P001', site: 'S01' });
  const oddOf = rolesOfEvents(odd);
  assert.equal(oddOf.get('X1'), 'star');
  assert.equal(oddOf.get('X2'), 'ae');
  assert.equal(oddOf.get('X3'), 'here');
});

test('ornaments stand for real events: units fit each tier, and every event is counted once', () => {
  for (const [label, study] of studies()) {
    const world = label === 'datasim' ? datasimWorld : buildWorld(study);
    const roles = rolesOfEvents(study);
    const kinds = new Set(ORNAMENT_KINDS.map((k) => k.key));
    const want = new Map();
    for (const e of study.events) if (kinds.has(roles.get(e.id)) && e.participant != null) want.set(roles.get(e.id), (want.get(roles.get(e.id)) || 0) + 1);
    const got = new Map();
    for (const o of world.ornaments) {
      got.set(o.kind, (got.get(o.kind) || 0) + o.eventDays.length);
      assert.ok(o.eventDays.length <= world.units.get(o.kind), `${label} ${o.id} holds at most its unit`);
      assert.equal(o.firstDay, o.eventDays[0]);
    }
    assert.deepEqual(new Map([...got].sort()), new Map([...want].sort()), label);
    world.tiers.forEach((t, i) => {
      const n = world.ornaments.filter((o) => o.tier === i).length;
      assert.ok(n <= t.hooks.length, `${label} ${t.key}: ${n} ornaments on ${t.hooks.length} hooks`);
    });
  }
  for (const k of ORNAMENT_KINDS) assert.equal(buildWorld(tinyStudy()).units.get(k.key), 1, 'the fixture: one ornament an event');
  const units = fitUnits([new Map([['ae', 30], ['lab', 400]])], [10]);
  assert.ok(Math.ceil(30 / units.get('ae')) + Math.ceil(400 / units.get('lab')) <= 10);
});

// --- the scene ----------------------------------------------------------------------

test('present counts equal the replay counts, every day, on both studies', () => {
  for (const [label, study] of studies()) {
    const w = label === 'datasim' ? datasimWorld : buildWorld(study);
    const r = label === 'datasim' ? datasimReplay : createReplay(study);
    const sum = Object.create(null);
    for (let d = 0; d <= r.lastDay; d++) {
      for (const e of rowsEntering(w, d)) sum[e.table] = (sum[e.table] || 0) + 1;
      const state = r.at(d);
      const scene = sceneAt(w, state);
      for (const pr of scene.presents) {
        assert.equal(pr.count, state.counts[pr.table], `${label} ${pr.table} day ${d}`);
        assert.equal(sum[pr.table] || 0, state.counts[pr.table], `${label} ${pr.table} rows entering by day ${d}`);
        assert.equal(pr.total, state.totals[pr.table]);
        const geo = w.presentByTable.get(pr.table);
        assert.equal(pr.level, presentLevel(pr.count, geo.total, presentDepth(geo)));
        // every present is full on the last day, and not before its last row
        if (d === r.lastDay) assert.equal(pr.level, presentDepth(geo), `${label} ${pr.table} full at the close`);
      }
    }
  }
  assert.equal(presentLevel(0, 100), 0);
  assert.ok(presentLevel(1, 3000) >= 1);
  assert.equal(presentLevel(3000, 3000), presentDepth());
  assert.ok(presentDepth() <= TREE.presentBottom - TREE.presentTop);
  // filling against its own total: a small table is not full early, and a big one keeps rising
  assert.ok(presentLevel(100, 189) < presentDepth() * 0.6);
  const mid = sceneAt(datasimWorld, datasimReplay.at(200));
  const full = mid.presents.filter((pr) => pr.level === presentDepth(datasimWorld.presentByTable.get(pr.table)));
  assert.ok(full.length <= 8, `${full.length} presents full on day 200`);
  for (const p of datasimWorld.presents) assert.ok(p.top >= TREE.presentTop && TREE.presentBottom - p.top >= 15, `${p.table} height`);
  assert.ok(new Set(datasimWorld.presents.map((p) => p.top)).size >= 2, 'presents come in more than one height');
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

test('every participant rests in the group of their outcome on the last day, and in none before their end day', () => {
  const placeFor = (outcome) => (outcome === 'screen-failed' ? 'drift' : outcome);
  for (const [label, study] of studies()) {
    const w = label === 'datasim' ? datasimWorld : buildWorld(study);
    const r = label === 'datasim' ? datasimReplay : createReplay(study);
    const scenes = Array.from({ length: r.lastDay + 1 }, (_, d) => sceneAt(w, r.at(d)));
    const last = scenes[r.lastDay];
    for (const p of study.participants) {
      const at = last.people.find((x) => x.id === p.id);
      if (!at) {
        assert.ok(p.screenDay > r.lastDay, `${p.id} never screened`);
        continue;
      }
      assert.equal(at.place, placeFor(p.outcome), `${label} ${p.id} on the last day`);
      const box = at.place === 'drift' ? DRIFT : groupBox(at.place);
      assert.ok(at.x >= box.x && at.x < box.x + box.w && at.y >= box.y && at.y < box.y + box.h, `${label} ${p.id} inside its place`);
      const end = p.endDay ?? r.lastDay;
      for (let d = 0; d < end; d++) {
        const q = scenes[d].people.find((x) => x.id === p.id);
        if (q) assert.equal(q.place, 'tier', `${label} ${p.id} on the tree on day ${d}, before ${end}`);
      }
      for (let d = end; d <= r.lastDay; d++) assert.equal(scenes[d].people.find((x) => x.id === p.id).place, placeFor(p.outcome));
    }
    // no two people share a resting place
    for (const s of [last, scenes[Math.floor(r.lastDay / 2)]]) {
      const spots = s.people.map((p) => `${p.x},${p.y}`);
      assert.equal(new Set(spots).size, spots.length, `${label} day ${s.day}: one place each`);
    }
  }
  const last = sceneAt(datasimWorld, datasimReplay.at(365));
  assert.equal(last.drift, 32);
  assert.deepEqual(
    Object.fromEntries(last.groups.map((g) => [g.group, g.count])),
    { completed: 56, withdrew: 10, died: 1, ongoing: 1 },
  );
  assert.equal(last.people.filter((p) => p.place === 'tier').length, 0, 'the tree is empty at the close');
});

test('lights step down one tier at each visit after enrollment, the later ones folding into the last', () => {
  const r = datasimReplay;
  for (const p of datasim.participants.filter((x) => x.enrollDay != null).slice(0, 30)) {
    const visits = datasimWorld.info.get(p.id).visits;
    for (const d of [p.screenDay, p.enrollDay, ...visits]) {
      if (d > (p.endDay ?? r.lastDay) - 1) continue;
      const me = sceneAt(datasimWorld, r.at(d)).people.find((x) => x.id === p.id);
      const want = d < p.enrollDay ? 0 : 1 + Math.min(datasimWorld.visitTiers, visits.filter((v) => v <= d).length);
      assert.equal(me.tier, want, `${p.id} on day ${d}`);
    }
  }
  assert.equal(datasimWorld.visitTiers, 7);
});

test('a followed participant\'s path runs from the star down each tier they reached, to where they are', () => {
  const p = datasim.participants.find((x) => x.outcome === 'completed');
  const scene = sceneAt(datasimWorld, datasimReplay.at(365));
  const path = pathOf(datasimWorld, scene, p.id);
  assert.deepEqual(path.points[0], [TREE.cx, TREE.starY + 3]);
  const me = scene.people.find((x) => x.id === p.id);
  assert.deepEqual(path.points[path.points.length - 1], [me.x, me.y]);
  assert.ok(path.tiers.length >= 3 && path.tiers[0] === 0 && path.tiers[1] === 1);
  for (let i = 1; i < path.tiers.length; i++) assert.ok(path.tiers[i] > path.tiers[i - 1]);
  assert.deepEqual(pathOf(datasimWorld, sceneAt(datasimWorld, datasimReplay.at(0)), p.id), { points: [], tiers: [] });
});

test('the hit test finds lights first, then ornaments, presents, the foot, the star and the tiers', () => {
  const s = tinyStudy();
  const world = buildWorld(s);
  const scene = sceneAt(world, createReplay(s).at(60));
  const light = scene.people.find((p) => p.place === 'tier');
  assert.deepEqual(hitTest(world, scene.people, scene.ornaments, light.x, light.y), { kind: 'person', id: light.id });
  const o = world.ornaments[scene.ornaments[0]];
  const far = scene.people.every((p) => Math.abs(p.x - o.x) + Math.abs(p.y - o.y - 2) >= 3);
  if (far) assert.deepEqual(hitTest(world, scene.people, scene.ornaments, o.x, o.y + 2), { kind: 'ornament', id: o.id });
  const pr = world.presentByTable.get('LB');
  assert.deepEqual(hitTest(world, scene.people, scene.ornaments, pr.cx, TREE.presentBottom - 4), { kind: 'present', id: 'LB' });
  const g = groupBox('ongoing');
  assert.deepEqual(hitTest(world, [], [], g.x + 2, g.y + 2), { kind: 'group', id: 'ongoing' });
  assert.deepEqual(hitTest(world, [], [], DRIFT.x + 4, DRIFT.y + DRIFT.h - 3), { kind: 'drift', id: 'screen-failed' });
  assert.deepEqual(hitTest(world, [], [], TREE.cx, TREE.starY), { kind: 'star', id: 'star' });
  const t = world.tiers[1];
  assert.deepEqual(hitTest(world, [], [], TREE.cx, t.mid), { kind: 'tier', id: t.key });
  assert.equal(hitTest(world, [], [], 470, 100), null);
  assert.equal(hitTest(world, [], [], NaN, 1), null);
  assert.deepEqual(selectFor({ kind: 'person', id: 'P1' }), { kind: 'participant', id: 'P1' });
  assert.deepEqual(selectFor({ kind: 'present', id: 'LB' }), { kind: 'table', id: 'LB' });
  for (const kind of ['tier', 'ornament', 'group', 'drift', 'star', 'kind']) assert.equal(selectFor({ kind, id: 'x' }), null, kind);
});

test('cards build from the study for every kind of thing, and a present card shows real columns', () => {
  const s = tinyStudy();
  const world = buildWorld(s);
  const state = createReplay(s).at(60);
  const scene = sceneAt(world, state);
  const { h } = createDom(createFakeDocument());
  const hits = [
    { kind: 'person', id: scene.people[0].id },
    { kind: 'tier', id: world.tiers[0].key },
    { kind: 'ornament', id: world.ornaments[scene.ornaments[0]].id },
    { kind: 'kind', id: 'ae' },
    { kind: 'present', id: 'LB' },
    { kind: 'group', id: 'withdrew' },
    { kind: 'drift', id: 'screen-failed' },
    { kind: 'star', id: 'star' },
  ];
  for (const hit of hits) {
    const model = cardModel(world, state, scene, hit, { follow: 'P001' });
    assert.ok(model && model.title, hit.kind);
    const nodes = cardNodes(h, model);
    assert.ok(nodes.length >= 2, hit.kind);
  }
  const lb = cardModel(world, state, scene, { kind: 'present', id: 'LB' }, {});
  const latest = latestRow(world, 'LB', 60);
  assert.deepEqual(lb.row.pairs.map((p) => p[0]), s.tables.LB.columns.slice(0, lb.row.pairs.length));
  assert.deepEqual(lb.row.pairs.map((p) => p[1]), latest.values.slice(0, lb.row.pairs.length).map((v) => (v == null ? '' : String(v))));
  assert.match(lb.lines[0][1], new RegExp(`^${state.counts.LB} by `));
  assert.equal(cardModel(world, state, scene, { kind: 'present', id: 'nope' }), null);
  assert.equal(cardModel(world, state, scene, { kind: 'what', id: 'x' }), null);
});

test('rows to drop are capped, shared fairly, and the followed participant\'s keep their own room', () => {
  const entries = Array.from({ length: 400 }, (_, i) => ({ table: `T${i % 4}`, row: i, source: i % 3, participant: `P${i % 20}` }));
  const all = rowsToDrop(entries, 0, null);
  assert.equal(all.length, MAX_FALLING);
  const tables = new Map();
  for (const { entry } of all) tables.set(entry.table, (tables.get(entry.table) || 0) + 1);
  for (const n of tables.values()) assert.ok(Math.abs(n - MAX_FALLING / 4) <= 2, 'shared across tables');
  assert.equal(rowsToDrop(entries, MAX_FALLING, null).length, 0, 'no room left');
  const mine = rowsToDrop(entries, MAX_FALLING, 'P3', { mine: 0 });
  assert.ok(mine.length > 0 && mine.length <= MAX_MINE_FALLING && mine.every((x) => x.entry.participant === 'P3'));
  assert.equal(fairOrder([]).length, 0);
  assert.equal(paceFactor(2), 1);
  assert.ok(paceFactor(16) > 1 && paceFactor(1000) <= 3);
});

// --- source rules -------------------------------------------------------------------

test('the view builds no markup from strings, invents nothing, and keeps to its own classes', () => {
  const dir = fileURLToPath(new URL('../views/tree/', import.meta.url));
  const files = readdirSync(dir).filter((f) => f.endsWith('.js') || f.endsWith('.css'));
  assert.deepEqual(files.sort(), ['cards.js', 'draw.js', 'index.js', 'tree.css', 'world.js']);
  for (const f of files) {
    const src = readFileSync(dir + f, 'utf8');
    assert.doesNotMatch(src, /\bMath\.random/, `${f} uses Math.random`);
    if (f.endsWith('.js')) {
      const code = stripComments(src);
      assert.doesNotMatch(code, /innerHTML|outerHTML|insertAdjacentHTML|createContextualFragment|DOMParser/, `${f} builds markup from strings`);
      assert.doesNotMatch(code, /['"`]\s*<[a-z]/i, `${f} has a string of markup`);
      assert.doesNotMatch(code, /\bsetTimeout\b|\bsetInterval\b|\blocalStorage\b|\bsessionStorage\b|\bdocument\.cookie\b/, `${f} timers or storage`);
      assert.doesNotMatch(code, /from '\.\.\/(classic|under-city|subway)\//, `${f} imports another view`);
    }
  }
  const css = readFileSync(dir + 'tree.css', 'utf8');
  const rules = css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@media[^{]*\{/g, '').split('}');
  for (const rule of rules) {
    const sel = rule.split('{')[0].trim();
    if (!sel) continue;
    for (const part of sel.split(',')) assert.match(part.trim(), /^\.sm-tree-/, `selector ${part.trim()}`);
  }
  assert.doesNotMatch(css, /#[a-z][\w-]*\s*[{,]/i, 'no id selectors');
});

// --- the mount contract ---------------------------------------------------------------

test('the module has the shape of a view and is registered after the factory', () => {
  assert.deepEqual(checkView(tree), []);
  assert.equal(tree.meta.id, 'tree');
  assert.equal(tree.meta.name, 'Christmas tree');
  assert.equal(tree.meta.pixel, true);
  assert.equal(tree.meta.version, 0);
  assert.ok(Object.isFrozen(tree.meta));
  const i = VIEWS.findIndex((v) => v.view === tree);
  assert.equal(i, 5);
  assert.equal(VIEWS[i - 1].view.meta.id, 'factory');
  assert.equal(VIEWS[i].css, 'tree/tree.css');
});

test('mount draws on a pixel stage, and destroy leaves the element as it found it', () => {
  for (const [, study] of studies()) {
    const env = makeDoc();
    const host = env.doc.createElement('div');
    host.setAttribute('class', 'mine');
    host.appendChild(env.doc.createTextNode('host text'));
    const before = snapshotOf(host);
    const handle = tree.mount(host, study, { reducedMotion: false });
    assert.deepEqual(checkHandle(handle), []);
    assert.equal(host.childNodes.length, 2, 'one frame from the stage');
    assert.equal(host.byClass('sm-stage-pixel').length, 1);
    const log = ctxLog(host);
    assert.ok(log.some((c) => c[0] === 'drawImage'), 'the static layer');
    assert.ok(log.some((c) => c[0] === 'fillRect'), 'the day');
    assert.equal(host.byClass('sm-tree-plate-present').length, Object.keys(study.tables).length);
    assert.equal(host.byClass('sm-tree-plate-tier').length, buildWorld(study).tiers.length);
    assert.equal(host.byClass('sm-tree-plate-group').length, 5);
    assert.equal(host.byClass('sm-tree-plate-kind').length, ORNAMENT_KINDS.length);
    assert.equal(env.pending.size, 0, 'no frames while nothing moves');
    env.run(3);
    handle.setDay(60);
    assert.equal(env.pending.size, 0, 'a jump rests at once');
    handle.setDay(61);
    assert.ok(env.pending.size > 0, 'a step runs frames');
    env.run(3);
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

test('the view adds no properties of its own to the elements it makes', () => {
  const m = mounted(datasim, { day: 120 });
  m.move(TREE.cx, 60);
  m.click(TREE.cx, TREE.starY);
  for (const b of m.host.byClass('sm-tree-plate').slice(0, 4)) b.dispatch('focus', {});
  const fresh = new Map();
  for (const el of elementsOf(m.host)) {
    const tag = el.tagName.toLowerCase();
    if (!fresh.has(tag)) fresh.set(tag, new Set(Object.keys(m.doc.createElement(tag))));
    const extra = Object.keys(el).filter((k) => !fresh.get(tag).has(k) && !['rect', 'getContext'].includes(k));
    assert.deepEqual(extra, [], `${tag}.${extra.join(',')}`);
  }
  for (const el of elementsOf(m.host)) assert.equal(el.hasAttribute('id'), false, 'no ids');
  m.handle.destroy();
});

test('setDay gives the same picture and the same labels for a day, whatever came before', () => {
  const draws = (study, days) => {
    const { host, handle } = mounted(study);
    for (const d of days) handle.setDay(d);
    const log = ctxLog(host);
    log.length = 0;
    handle.setDay(days[days.length - 1]);
    const out = { log: log.slice(), plates: host.byClass('sm-tree-plates')[0].textContent };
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
  // with motion: once a step's lights and rows arrive, the picture at a moment is the day's, however it got there
  for (const [study, from, to] of [[tinyStudy(), 57, 60], [datasim, 197, 200]]) {
    const frameAt = (steps) => {
      const m = mounted(study, { reducedMotion: false });
      for (const d of steps) {
        m.handle.setDay(d);
        m.run(2);
      }
      m.run(240 - 2 * steps.length);
      const log = ctxLog(m.host);
      const last = log.lastIndexOf(log.findLast((c) => c[0] === 'setTransform'));
      const out = { log: log.slice(last), plates: m.host.byClass('sm-tree-plates')[0].textContent };
      m.handle.destroy();
      return out;
    };
    const stepped = frameAt(Array.from({ length: to - from + 1 }, (_, i) => from + i));
    const jumped = frameAt([0, 0, 0, to]);
    assert.deepEqual(stepped.plates, jumped.plates);
    assert.deepEqual(stepped.log, jumped.log);
  }
});

test('a jump places everyone at rest; a step forward of one to three days sends lights and rows on their way', () => {
  const m = mounted(datasim, { reducedMotion: false });
  const p = datasim.participants.find((x) => x.screenDay > 100 && x.screenDay < 200);
  m.handle.setDay(p.screenDay - 1);
  m.run(1);
  m.handle.setDay(p.screenDay);
  m.run(1);
  const rest = sceneAt(datasimWorld, datasimReplay.at(p.screenDay)).people.find((x) => x.id === p.id);
  m.move(rest.x, rest.y);
  assert.doesNotMatch(card(m.host).textContent, new RegExp(`^participant ${p.id}`), 'still on the way from the star');
  m.run(120);
  m.move(rest.x, rest.y);
  assert.match(card(m.host).textContent, new RegExp(`^participant ${p.id}`), 'resting in their slot');
  // a step: the present labels lag while rows fall, then catch up
  const d = 139;
  m.handle.setDay(d - 1);
  m.run(1);
  m.handle.setDay(d);
  const counts = datasimReplay.at(d).counts;
  const plates = m.host.byClass('sm-tree-plate-present');
  const shown = () => plates.map((x) => Number(x.byClass('sm-tree-plate-count')[0].textContent));
  const early = shown();
  datasimWorld.presents.forEach((t, i) => assert.ok(early[i] <= counts[t.table], t.table));
  assert.ok(early.some((n, i) => n < counts[datasimWorld.presents[i].table]), 'some rows still falling');
  m.run(120);
  assert.deepEqual(shown(), datasimWorld.presents.map((t) => counts[t.table]));
  // a jump: at once
  m.handle.setDay(300);
  assert.deepEqual(shown(), datasimWorld.presents.map((t) => datasimReplay.at(300).counts[t.table]));
  m.handle.destroy();
});

test('lights are drawn in their status colors, presents in their table colors; follow lights the path in gold', () => {
  const s = tinyStudy();
  const { host, handle } = mounted(s, { day: 60 });
  const fills = () => new Set(ctxLog(host).filter((c) => c[0] === 'set' && c[1] === 'fillStyle').map((c) => c[2]));
  handle.setDay(60);
  const state = createReplay(s).at(60);
  let f = fills();
  for (const status of new Set(state.statuses.values())) if (status !== 'waiting') assert.ok(f.has(statusColor(status)), status);
  for (const t of Object.keys(s.tables)) if (state.counts[t] > 0) assert.ok(f.has(tableColor(t)), t);
  assert.ok(!f.has(UI_COLORS.focus), 'no gold before a follow');
  ctxLog(host).length = 0;
  handle.follow('P004');
  f = fills();
  assert.ok(f.has(UI_COLORS.focus), 'the path in gold');
  const alphas = ctxLog(host).filter((c) => c[0] === 'set' && c[1] === 'globalAlpha').map((c) => c[2]);
  assert.ok(alphas.includes(0.3), 'everyone else faded');
  ctxLog(host).length = 0;
  handle.follow(null);
  assert.ok(!fills().has(UI_COLORS.focus), 'null stops following');
  handle.follow('nobody');
  assert.ok(!fills().has(UI_COLORS.focus), 'an unknown id follows no one');
  handle.destroy();
});

test('follow and setDay never send select; a click on a light or a present does, and nothing else', () => {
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
  assert.equal(cardShown(host), false, 'a light click shows no card');

  const pr = world.presentByTable.get('LB');
  click(pr.cx, TREE.presentBottom - 4);
  assert.deepEqual(got.pop(), { kind: 'table', id: 'LB' });
  assert.ok(cardShown(host), 'the present card is pinned');
  assert.match(card(host).textContent, /^LB/);

  const o = world.ornaments[scene.ornaments.find((i) => scene.people.every((p) => Math.abs(p.x - world.ornaments[i].x) + Math.abs(p.y - world.ornaments[i].y - 2) >= 3))];
  const g = groupBox('withdrew');
  for (const [x, y, what] of [
    [TREE.cx, world.tiers[0].mid + 6, /^the screening tier/],
    [o.x, o.y + 2, /on the visit \d tier/],
    [g.x + 1, g.y + 2, /^Withdrew/],
    [DRIFT.x + 4, DRIFT.y + DRIFT.h - 3, /^Screen fail/i],
    [TREE.cx, TREE.starY, new RegExp(`^${s.meta.title}`)],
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

  click(470, 150);
  assert.equal(cardShown(host), false, 'the night sky shows nothing');
  move(pr.cx, TREE.presentBottom - 4);
  assert.ok(cardShown(host), 'hover shows a card');
  stageCanvas(host).dispatch('mouseleave', {});
  assert.equal(cardShown(host), false);
  for (const p of got) assert.deepEqual(checkSelect(p), []);
  off();
  click(pr.cx, TREE.presentBottom - 4);
  assert.equal(got.length, 0, 'off() stops delivery');
  handle.destroy();
});

test('tiers and presents are reachable by keyboard; their labels work like the things they name', () => {
  const s = tinyStudy();
  const { host, handle, root } = mounted(s, { day: 60 });
  const got = [];
  handle.on('select', (p) => got.push(p));
  const tiers = host.byClass('sm-tree-plate-tier');
  for (const b of [...tiers, ...host.byClass('sm-tree-plate-present')]) assert.equal(b.tagName.toLowerCase(), 'button');
  tiers[0].dispatch('focus', {});
  assert.ok(cardShown(host));
  assert.match(card(host).textContent, /^the screening tier/);
  tiers[0].dispatch('blur', {});
  assert.equal(cardShown(host), false);
  tiers[0].dispatch('click', {});
  assert.equal(got.length, 0, 'a tier sends nothing');
  assert.ok(cardShown(host));
  root.dispatch('keydown', { key: 'Escape' });
  assert.equal(cardShown(host), false);
  const plate = host.byClass('sm-tree-plate-present').find((b) => b.byClass('sm-tree-plate-name')[0].textContent === 'AE');
  assert.match(plate.getAttribute('aria-label'), /^Present for table Raw_AE: \d+ rows by \d{4}-\d{2}-\d{2}, \d+ in the study$/);
  assert.equal(plate.byClass('sm-tree-plate-count')[0].textContent, String(createReplay(s).at(60).counts.Raw_AE));
  plate.dispatch('click', {});
  assert.deepEqual(got.pop(), { kind: 'table', id: 'Raw_AE' });
  assert.match(card(host).textContent, /^Raw_AE/, 'the card has the full name');
  plate.dispatch('click', {});
  assert.equal(cardShown(host), false, 'a second click closes it');
  assert.deepEqual(got.pop(), { kind: 'table', id: 'Raw_AE' });
  for (const b of [...host.byClass('sm-tree-plate-group'), ...host.byClass('sm-tree-plate-kind')]) {
    b.dispatch('click', {});
    assert.equal(got.length, 0, 'groups and the legend send nothing');
  }
  handle.destroy();
});

test('the snow and twinkles move only while a day steps, and a day at rest always draws the same', () => {
  const lastPaint = (m) => {
    const log = ctxLog(m.host);
    const last = log.lastIndexOf(log.findLast((c) => c[0] === 'setTransform'));
    return log.slice(last);
  };
  // mounted at rest: no frames, and the picture is the day's own
  const a = mounted(tinyStudy(), { day: 60, reducedMotion: false });
  assert.equal(a.pending.size, 0, 'no frames at rest');
  const rest60 = lastPaint(a);
  a.handle.setDay(61);
  a.run(1);
  const moving = lastPaint(a);
  a.run(1);
  assert.notDeepEqual(lastPaint(a), moving, 'the snow moves while the day steps');
  a.run(200);
  assert.equal(a.pending.size, 0, 'frames stop once everything has arrived');
  const settled = lastPaint(a);
  a.handle.follow(null);
  assert.deepEqual(lastPaint(a), settled, 'a repaint at rest draws the same');
  const b = mounted(tinyStudy(), { day: 61, reducedMotion: false });
  assert.deepEqual(lastPaint(b), settled, 'the same picture as a fresh mount on that day');
  assert.notDeepEqual(rest60, settled, 'another day, another moment of the snow');
  a.handle.destroy();
  b.handle.destroy();
  assert.equal(snowClock(60, SNOW_DAY), snowClock(60, 99), 'the snow\'s clock stops at the day\'s own moment');
  assert.equal(snowClock(61, 0), snowClock(60, SNOW_DAY), 'and goes on from there when the next day steps in');
  const still = mounted(tinyStudy(), { day: 60 });
  still.handle.setDay(61);
  assert.equal(still.pending.size, 0, 'no frames under reduced motion');
  still.handle.destroy();
});

test('a stage given in options must be a pixel stage inside el, and stays after destroy', () => {
  const { doc } = makeDoc();
  const host = doc.createElement('div');
  const elsewhere = doc.createElement('div');
  assert.throws(() => tree.mount(host, tinyStudy(), { stage: createStage(elsewhere, { pixel: true }) }), /must sit inside el/);
  assert.throws(() => tree.mount(host, tinyStudy(), { stage: createStage(host, { pixel: false }) }), /pixel stage/);
  host.removeChild(host.childNodes[0]);
  const stage = createStage(host, { pixel: true });
  stage.root.rect = { left: 0, top: 0, width: 960, height: 600 };
  stage.canvas.style.setProperty('cursor', 'crosshair');
  const handle = tree.mount(host, tinyStudy(), { stage, reducedMotion: true });
  assert.equal(host.childNodes.length, 1, 'no second frame');
  assert.equal(stage.root.byClass('sm-tree-layer').length, 1);
  stage.canvas.dispatch('mousemove', { clientX: 4, clientY: 4 });
  handle.destroy();
  assert.equal(host.childNodes.length, 1, 'the stage stays');
  assert.equal(stage.root.byClass('sm-tree-layer').length, 0, 'the layer goes');
  assert.equal(stage.root.listeners.get('keydown').size, 0, 'the key listener goes');
  assert.equal(stage.canvas.listeners.get('click').size, 0, 'the click listener goes');
  assert.equal(stage.canvas.style.getPropertyValue('cursor'), 'crosshair', 'the host\'s cursor is back');
  stage.destroy();
  assert.throws(() => tree.mount(null, tinyStudy()), TypeError);
});

test('two mounts on one page are independent', () => {
  const { doc } = makeDoc();
  const a = doc.createElement('div');
  const b = doc.createElement('div');
  const ha = tree.mount(a, tinyStudy(), { reducedMotion: true });
  const hb = tree.mount(b, tinyStudy(), { reducedMotion: true });
  const before = ctxLog(b).length;
  ha.setDay(70);
  ha.follow('P001');
  assert.equal(ctxLog(b).length, before);
  ha.destroy();
  assert.equal(a.childNodes.length, 0);
  assert.equal(b.childNodes.length, 1);
  hb.destroy();
});

// --- mended: follow marks, candle clicks, same-day steps, frames at rest, stable slots, the last day -------

/** The 1 x 1 pixels a paint drew in one color, replayed from a recording log. */
function pixelsIn(log, color) {
  const out = new Set();
  let fill = null;
  for (const c of log) {
    if (c[0] === 'set' && c[1] === 'fillStyle') fill = c[2];
    else if (c[0] === 'fillRect' && fill === color && c[3] === 1 && c[4] === 1) out.add(`${c[1]},${c[2]}`);
  }
  return out;
}

test('following rings only ornaments with one of the participant\'s events by the day, and twinkles only their own', () => {
  // checked against the events themselves, not the view's own index
  const hasBy = (o, id, day) => o.eventDays.some((d, j) => d <= day && o.eventPeople[j] === id);
  const ownToday = (o, id, day) => o.eventDays.some((d, j) => d === day && o.eventPeople[j] === id);
  let rings = 0;
  for (const day of [60, 122, 200, 300]) {
    const scene = sceneAt(datasimWorld, datasimReplay.at(day));
    for (const p of datasim.participants) {
      const marks = followMarks(datasimWorld, scene, p.id);
      const want = scene.ornaments.filter((i) => hasBy(datasimWorld.ornaments[i], p.id, day));
      assert.deepEqual(marks.ringed, want, `${p.id} day ${day} rings`);
      const twinkle = scene.twinkle.filter((i) => ownToday(datasimWorld.ornaments[i], p.id, day));
      assert.deepEqual(marks.twinkling, twinkle, `${p.id} day ${day} twinkles`);
      rings += want.length;
    }
  }
  assert.ok(rings > 1000, 'the check covers many rings');
  assert.deepEqual(followMarks(datasimWorld, sceneAt(datasimWorld, datasimReplay.at(60)), null), { ringed: [], twinkling: [] });

  // drawn: S0001's first event in enrollment|entry|0 is on day 122, so on day 60 it has no ring
  const o = datasimWorld.ornamentById.get('enrollment|entry|0');
  assert.ok(o.firstDay <= 60, 'hung by day 60');
  const ringAt = (day) => {
    const m = mounted(datasim, { day });
    m.handle.follow('S0001');
    const gold = pixelsIn(ctxLog(m.host), UI_COLORS.focus);
    m.handle.destroy();
    return [[4, 2], [-4, 2], [0, 6], [0, -2]].every(([dx, dy]) => gold.has(`${o.x + dx},${o.y + dy}`));
  };
  assert.equal(ringAt(60), false, 'no ring before their event');
  assert.equal(ringAt(122), true, 'a ring from the day of their event');
});

test('a candle is clicked anywhere on its body or flame, not only at its foot', () => {
  for (const [label, study] of studies()) {
    const world = label === 'datasim' ? datasimWorld : buildWorld(study);
    const replay = label === 'datasim' ? datasimReplay : createReplay(study);
    const scene = sceneAt(world, replay.at(replay.lastDay));
    const drawn = scene.people.map((p) => ({ ...p, look: p.place === 'drift' ? 'flake' : p.place === 'tier' ? 'light' : 'candle' }));
    const candles = drawn.filter((p) => p.look === 'candle');
    assert.ok(candles.length > 5, label);
    for (const c of candles) {
      for (const dy of [-1, -4, -6, -9]) {
        assert.deepEqual(hitTest(world, drawn, scene.ornaments, c.x, c.y + dy), { kind: 'person', id: c.id }, `${label} ${c.id} at ${dy}`);
      }
    }
  }
  // through the view: a click on the middle of a candle's body selects its participant
  const m = mounted(datasim, { day: 365 });
  const got = [];
  m.handle.on('select', (p) => got.push(p));
  const c = sceneAt(datasimWorld, datasimReplay.at(365)).people.find((p) => p.place === 'completed');
  m.click(c.x, c.y - 4);
  assert.deepEqual(got.pop(), { kind: 'participant', id: c.id });
  m.handle.destroy();
});

test('setDay to the day already shown drops nothing in flight', () => {
  const m = mounted(datasim, { reducedMotion: false });
  const d = 139;
  m.handle.setDay(d - 1);
  m.run(1);
  m.handle.setDay(d);
  const counts = datasimReplay.at(d).counts;
  const plates = m.host.byClass('sm-tree-plate-present');
  const shown = () => plates.map((x) => Number(x.byClass('sm-tree-plate-count')[0].textContent));
  const lagging = () => shown().some((n, i) => n < counts[datasimWorld.presents[i].table]);
  assert.ok(lagging(), 'rows falling');
  m.handle.setDay(d);
  assert.ok(lagging(), 'still falling after the same day again');
  assert.ok(m.pending.size > 0, 'and still moving');
  m.run(200);
  assert.deepEqual(shown(), datasimWorld.presents.map((t) => counts[t.table]));
  assert.equal(m.pending.size, 0, 'then at rest');
  m.handle.destroy();
});

test('a light keeps its slot for as long as it rests on a tier', () => {
  let prev = null;
  let stays = 0;
  for (let d = 0; d <= datasimReplay.lastDay; d++) {
    const scene = sceneAt(datasimWorld, datasimReplay.at(d));
    const now = new Map(scene.people.map((p) => [p.id, p]));
    if (prev) {
      for (const p of scene.people) {
        const q = prev.get(p.id);
        if (!q || p.place !== 'tier' || q.place !== 'tier' || q.tier !== p.tier) continue;
        stays += 1;
        assert.deepEqual([p.x, p.y], [q.x, q.y], `${p.id} on day ${d}`);
      }
    }
    prev = now;
  }
  assert.ok(stays > 10000, `${stays} light-days checked`);
  // and a followed path runs down the tree: its steps sideways stay small on the whole
  let across = 0;
  let steps = 0;
  for (const p of datasim.participants.filter((x) => x.outcome === 'completed')) {
    const pts = pathOf(datasimWorld, sceneAt(datasimWorld, datasimReplay.at((p.endDay ?? 365) - 1)), p.id).points.slice(1);
    for (let i = 1; i < pts.length; i++) {
      across += Math.abs(pts[i][0] - pts[i - 1][0]);
      steps += 1;
    }
  }
  assert.ok(across / steps < 25, `mean sideways step ${(across / steps).toFixed(1)} px`);
});

test('the last day shines: the star glows and the lit candles have a warm halo', () => {
  const alphas = (day) => {
    const m = mounted(datasim, { day });
    const set = ctxLog(m.host).filter((c) => c[0] === 'set' && c[1] === 'globalAlpha').map((c) => c[2]);
    m.handle.destroy();
    return set;
  };
  const glowAlpha = (a) => Math.abs(a - 0.22) < 1e-9;
  assert.ok(alphas(365).some(glowAlpha), 'halo on the last day');
  assert.ok(!alphas(364).some(glowAlpha), 'none the day before');
});

test('a present card says when its latest row is still falling', () => {
  const s = tinyStudy();
  const world = buildWorld(s);
  const replay = createReplay(s);
  const day = world.tableRows.get('LB').days.find((d) => d > 0);
  const state = replay.at(day);
  const scene = sceneAt(world, state);
  const falling = cardModel(world, state, scene, { kind: 'present', id: 'LB' }, { inFlight: new Map([['LB', 1]]) });
  assert.match(falling.row.caption, /still falling$/);
  const landed = cardModel(world, state, scene, { kind: 'present', id: 'LB' }, { inFlight: new Map() });
  assert.doesNotMatch(landed.row.caption, /falling/);
  assert.equal(countUpTo(world.tableRows.get('LB').days, day) > 0, true);
});
