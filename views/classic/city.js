/*
 * The classic city: layout, projection, rules and hit test. No drawing here,
 * so all of it runs and tests without a browser.
 *
 * Ported from Sim Study (https://github.com/jwildfire/sim.study), tag v0.7.2,
 * commit 57737d1fef7c0abd0bd9ea64dbc6a543912e8074, file ui.js. Licensed under
 * the Apache License, Version 2.0. Modified for study.machine: the city's
 * module-level state became pure functions; the grid is projected onto the fixed
 * 960 x 600 stage; buildings light from the replay's phase; site height comes
 * from the replay's enrollment; the head-office building is labelled
 * "Headquarters"; departments get ids for `select`; vans leave the sites that
 * have events on the days passed; a site's roof color is its risk flag on the
 * day (`study.sites[].flags`).
 * PROVENANCE.md lists the lines ported and every change.
 */

import { siteFlagAt } from '../../core/study.js';

/**
 * The city is a square grid of this many tiles a side.
 * @type {number}
 */
export const GRID = 18;

/**
 * Site slots on a ring around the campus, used when there are 12 sites or fewer.
 * @type {ReadonlyArray<ReadonlyArray<number>>}
 */
export const RING = Object.freeze(
  [[2, 2], [6, 1], [11, 1], [15, 2], [16, 6], [16, 11], [15, 15], [11, 16], [6, 16], [2, 15], [1, 11], [1, 6]].map((p) => Object.freeze(p)),
);

/**
 * The sponsor's campus: seven buildings in the middle of the city, each a
 * department. `key` names the building's slot (Sim Study's key) and decides
 * when it is lit; `id` is the default department id sent with `select`;
 * `name` is the default label. Sizes are in tiles; `h` is the height in
 * Sim Study's units (multiplied by `tileWidth / 40` when drawn).
 * @type {ReadonlyArray<Readonly<{key: string, id: string, name: string, x: number, y: number, w: number, d: number, h: number, color: string}>>}
 */
export const CAMPUS = Object.freeze(
  [
    { key: 'sponsor', id: 'headquarters', name: 'Headquarters', x: 9.05, y: 9.8, w: 1.15, d: 1.1, h: 36, color: '#3d4a5c' },
    { key: 'hub', id: 'data-hub', name: 'Data hub', x: 8.25, y: 7.75, w: 1.5, d: 1.5, h: 64, color: '#5c7fb8' },
    { key: 'dm', id: 'data-cleaning', name: 'Data cleaning', x: 6.4, y: 7.2, w: 1.2, d: 1.2, h: 24, color: '#b8865c' },
    { key: 'rbqm', id: 'monitoring', name: 'Monitoring', x: 6.4, y: 9.3, w: 1.2, d: 1.2, h: 40, color: '#8a6bb0' },
    { key: 'safety', id: 'safety', name: 'Safety', x: 10.4, y: 7.2, w: 1.2, d: 1.2, h: 44, color: '#b85c5c' },
    { key: 'stats', id: 'statistics', name: 'Statistics', x: 10.4, y: 9.3, w: 1.2, d: 1.2, h: 28, color: '#4f9c94' },
    { key: 'reg', id: 'regulatory', name: 'Regulatory', x: 7.7, y: 9.8, w: 1.15, d: 1.1, h: 52, color: '#c9a23a' },
  ].map((b) => Object.freeze(b)),
);

/**
 * The city's own colors (Sim Study's), for ground, roads, trees, sites, vans and labels.
 * @type {Readonly<Record<string, string>>}
 */
export const CITY_COLORS = Object.freeze({
  ground: '#3b5a3a',
  road: '#8b8f94',
  plazaA: '#bdb8a8',
  plazaB: '#b5b0a0',
  grassA: '#5c9b4f',
  grassB: '#569348',
  trunk: '#5b3d22',
  leafLow: '#2f6d2c',
  leafHigh: '#3a8136',
  unlit: '#8f949a',
  lot: '#a68a5b',
  lotEdge: '#6e5a38',
  site: '#e6dfcb',
  siteRoof: '#cfcfcf',
  roofGreen: '#4fae49',
  roofAmber: '#e0a526',
  roofRed: '#d2443a',
  cross: '#ffffff',
  van: '#ffffff',
  mast: '#222222',
  light: '#ff4b3e',
  edge: 'rgba(0,0,0,.35)',
  floors: 'rgba(0,0,0,.22)',
  selectFill: 'rgba(255,255,255,.25)',
  select: '#ffffff',
  labelBg: 'rgba(21,23,26,.82)',
  labelLit: 'rgba(31,58,110,.9)',
  labelUnlit: 'rgba(60,62,66,.75)',
  labelLot: 'rgba(60,62,66,.7)',
  labelText: '#ffffff',
  labelPicked: '#ffffff',
  labelPickedText: '#15171a',
  bannerBg: 'rgba(0,0,0,.55)',
  bannerText: '#ffe36b',
});

/**
 * A site roof's color by risk flag, as Sim Study's `ROOF`. A site with no flag
 * on the day has the neutral `siteRoof`.
 * @type {Readonly<Record<'green'|'amber'|'red', string>>}
 */
export const ROOF_COLORS = Object.freeze({
  green: CITY_COLORS.roofGreen,
  amber: CITY_COLORS.roofAmber,
  red: CITY_COLORS.roofRed,
});

/** True for a tile in the campus plaza (the middle 6 x 6). */
function inPlaza(x, y) {
  return x > 5 && x < 12 && y > 5 && y < 12;
}

/**
 * Lay out a city for `n` sites: a slot per site, the roads from each slot to
 * the campus, and the trees. The same `n` always gives the same city.
 *
 * - Up to 12 sites sit on the ring, spread evenly.
 * - More sites sit along the grid's edge (46 slots). Sites beyond that have no
 *   slot and are not drawn.
 * - Trees come from a fixed-seed generator (Park and Miller's, seed 9), as in Sim Study.
 *
 * @param {number} n  Number of sites.
 * @returns {{spots: number[][], roads: Set<string>, trees: number[][]}}
 *   `spots[i]` is `[x, y]` for site i; `roads` holds `"x,y"` tile keys;
 *   `trees` holds `[x, y, size]`.
 */
export function layoutCity(n) {
  const count = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  let spots;
  if (count <= 12) {
    spots = Array.from({ length: count }, (_, i) => RING[Math.floor((i * 12) / count)].slice());
  } else {
    const edge = [];
    for (let x = 1; x <= 16; x++) if (x < 8 || x > 10) edge.push([x, 1]);
    for (let y = 2; y <= 15; y++) if (y < 7 || y > 10) edge.push([16, y]);
    for (let x = 16; x >= 1; x--) if (x < 8 || x > 10) edge.push([x, 16]);
    for (let y = 15; y >= 2; y--) if (y < 7 || y > 10) edge.push([1, y]);
    const m = Math.min(count, edge.length);
    spots = Array.from({ length: m }, (_, i) => edge[Math.floor((i * edge.length) / m)].slice());
  }
  const roads = new Set();
  for (const [sx, sy] of spots) {
    for (let x = Math.min(sx, 9); x <= Math.max(sx, 9); x++) roads.add(x + ',' + sy);
    for (let y = Math.min(sy, 9); y <= Math.max(sy, 9); y++) roads.add('9,' + y);
  }
  const trees = [];
  let a = 9;
  const r = () => (a = (a * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 70; i++) {
    const x = Math.floor(r() * GRID);
    const y = Math.floor(r() * GRID);
    if (!roads.has(x + ',' + y) && !inPlaza(x, y) && !spots.some((s) => s[0] === x && s[1] === y)) {
      trees.push([x + 0.2 + r() * 0.6, y + 0.2 + r() * 0.6, 0.7 + r() * 0.6]);
    }
  }
  return { spots, roads, trees };
}

/**
 * The isometric projection for a stage of the given size, as Sim Study sized
 * it for its canvas: tiles as wide as fit, the grid centered and nudged down.
 *
 * @param {number} [width=960]
 * @param {number} [height=600]
 * @returns {{width: number, height: number, tileWidth: number, tileHeight: number, ox: number, oy: number, k: number,
 *   P: (gx: number, gy: number, z?: number) => number[]}}
 *   `P` turns grid coordinates and a height in pixels into stage pixels. `k` is
 *   `tileWidth / 40`, the factor from Sim Study's height units to pixels.
 */
export function projection(width = 960, height = 600) {
  const tileWidth = Math.min(width / (GRID + 1), (height - 60) / (GRID / 2 + 1.2));
  const tileHeight = tileWidth / 2;
  const ox = width / 2;
  const oy = (height - GRID * tileHeight) / 2 + 22;
  const P = (gx, gy, z) => [ox + ((gx - gy) * tileWidth) / 2, oy + ((gx + gy) * tileHeight) / 2 - (z || 0)];
  return { width, height, tileWidth, tileHeight, ox, oy, k: tileWidth / 40, P };
}

/**
 * How many enrolled participants make one floor of a site building: a quarter
 * of the per-site share of the target, and at least 2.
 *
 * @param {number} target  Participants the study enrolls in all.
 * @param {number} sites   Number of sites.
 * @returns {number}
 */
export function perFloorFor(target, sites) {
  const t = Number.isFinite(target) && target > 0 ? target : 0;
  const s = Number.isFinite(sites) && sites > 0 ? sites : 1;
  return Math.max(2, Math.ceil(t / s / 4));
}

/**
 * How many participants each site enrolls by the end of the study (the most its
 * building will ever show).
 *
 * @param {{sites: {id: string}[], participants: {site: string, enrollDay: ?number}[]}} study
 * @returns {number[]}  One count per site, in the order of `study.sites`.
 */
export function peakEnrolled(study) {
  const counts = new Map(study.sites.map((s) => [s.id, 0]));
  for (const p of study.participants) {
    if (p.enrollDay != null && counts.has(p.site)) counts.set(p.site, counts.get(p.site) + 1);
  }
  return study.sites.map((s) => counts.get(s.id));
}

/**
 * Raises `perFloor` just enough that the tallest site building, with its roof
 * and label, stays inside the top of the stage. A site that enrolls far more
 * than its share would rise out of the picture otherwise. The number is the same
 * for every site, so buildings stay comparable. A study whose buildings already
 * fit keeps `perFloor` as it was. Labels that the view moves up, off another
 * label, are not counted here.
 *
 * @param {number} perFloor            From {@link perFloorFor}.
 * @param {number[]} peaks             Per site, from {@link peakEnrolled}.
 * @param {number[][]} spots           Per site, its `[x, y]` slot (from `layoutCity`).
 * @param {ReturnType<typeof projection>} proj
 * @returns {number}
 */
export function fitPerFloor(perFloor, peaks, spots, proj) {
  const label = Math.max(13, proj.tileWidth * 0.36) + proj.tileWidth * 0.14;
  const room = (spot) => (proj.P(spot[0] + 0.5, spot[1] + 0.5, 0)[1] - label) / proj.k;
  let fitted = perFloor;
  peaks.forEach((peak, i) => {
    if (!spots[i]) return;
    const limit = room(spots[i]);
    while (siteHeight(true, peak, fitted) > limit && fitted < peak) fitted++;
  });
  return fitted;
}

/**
 * The height of a site building, in Sim Study's units: nothing while the site
 * is not open, else a base and one floor per `perFloor` enrolled (at least one
 * floor). There is no cap here; the view keeps the tallest building on the stage
 * by choosing `perFloor` with {@link fitPerFloor}.
 *
 * @param {boolean} open
 * @param {number} enrolled
 * @param {number} perFloor
 * @returns {number}
 */
export function siteHeight(open, enrolled, perFloor) {
  if (!open) return 0;
  const floors = 1 + Math.floor(Math.max(0, enrolled) / Math.max(1, perFloor));
  return 12 + floors * 8;
}

/**
 * Where a van is, `u` of the way (0 to 1) from a site's slot to the campus:
 * along the site's row to the main road, then along the main road to the hub.
 *
 * @param {number[]} spot  The site's `[x, y]`.
 * @param {number} u       0 at the site, 1 at the campus.
 * @returns {number[]}     Grid `[x, y]`.
 */
export function pathPoint(spot, u) {
  const [sx, sy] = spot;
  const l1 = Math.abs(9 - sx);
  const l2 = Math.abs(8 - sy);
  const at = Math.min(1, Math.max(0, u)) * (l1 + l2);
  if (at <= l1) return [sx + 0.5 + (9 - sx) * (l1 ? at / l1 : 1), sy + 0.5];
  return [9.5, sy + 0.5 + (8 - sy) * (l2 ? (at - l1) / l2 : 1)];
}

/**
 * Whether a campus building is lit, from the study phase and a few facts of the day.
 *
 * - Headquarters: always.
 * - Data hub: once the study is past start-up.
 * - Data cleaning: while the study runs (enrolling, treatment, follow-up), if
 *   the study has data cleaning at all (as Sim Study does for a built study).
 * - Monitoring: while the study runs and once there is a snapshot.
 * - Safety: while the study runs and once there is an adverse event.
 * - Statistics and Regulatory: once the study is closed.
 *
 * @param {string} key    The building's slot key (see {@link CAMPUS}).
 * @param {string} phase  One of the replay's phases.
 * @param {{cleaning?: boolean, snapshot?: boolean, adverseEvents?: boolean}} [facts]
 * @returns {boolean}
 */
export function campusLit(key, phase, facts = {}) {
  const running = phase === 'enrolling' || phase === 'treatment' || phase === 'follow-up';
  switch (key) {
    case 'sponsor':
      return true;
    case 'hub':
      return phase !== 'start-up';
    case 'dm':
      return running && Boolean(facts.cleaning);
    case 'rbqm':
      return running && Boolean(facts.snapshot);
    case 'safety':
      return running && Boolean(facts.adverseEvents);
    case 'stats':
    case 'reg':
      return phase === 'closed';
    default:
      return phase !== 'start-up';
  }
}

/**
 * The keys of the buildings lit on a day.
 *
 * @param {string} phase
 * @param {{cleaning?: boolean, snapshot?: boolean, adverseEvents?: boolean}} [facts]
 * @returns {string[]}  Keys, in {@link CAMPUS} order.
 */
export function litBuildings(phase, facts = {}) {
  return CAMPUS.filter((b) => campusLit(b.key, phase, facts)).map((b) => b.key);
}

const CLEANING_TYPES = new Set(['data_entry', 'data_query', 'data_change', 'entry', 'query', 'datachg']);
const CLEANING_TABLES = new Set(['QUERY', 'DATAENT', 'DATACHG', 'Raw_QUERY', 'Raw_DATAENT', 'Raw_DATACHG']);

/**
 * The facts about a whole study that light buildings:
 *
 * - `cleaning`: whether the study has data cleaning at all: any event of type
 *   `data_entry`, `data_query` or `data_change` (datasim's `entry`, `query` or
 *   `datachg`), or a `QUERY`, `DATAENT` or `DATACHG` table (datasim's `Raw_QUERY`,
 *   `Raw_DATAENT` or `Raw_DATACHG`). Sim Study lights Data cleaning for a built study when it
 *   has those tables, from the first day it runs.
 * - `adverseEvents`: the first day with an adverse event (an event of type
 *   `adverse_event` or datasim's `ae`, or a row in `Raw_AE`), or `Infinity`.
 *
 * @param {object} study
 * @returns {{cleaning: boolean, adverseEvents: number}}
 */
export function studyFacts(study) {
  let cleaning = Object.keys(study.tables || {}).some((name) => CLEANING_TABLES.has(name));
  let adverseEvents = Infinity;
  const dayOf = new Map();
  for (const e of study.events || []) {
    dayOf.set(e.id, e.day);
    if (CLEANING_TYPES.has(e.type)) cleaning = true;
    if (e.type === 'adverse_event' || e.type === 'ae') adverseEvents = Math.min(adverseEvents, e.day);
  }
  const ae = study.tables && Object.hasOwn(study.tables, 'Raw_AE') ? study.tables.Raw_AE : null;
  if (ae) {
    const col = ae.columns.indexOf(ae.eventIdColumn);
    for (const row of ae.rows) {
      const d = dayOf.get(row[col]);
      if (d !== undefined) adverseEvents = Math.min(adverseEvents, d);
    }
  }
  return { cleaning, adverseEvents };
}

/**
 * The sites that send data on each day: for day `d`, the ids of the sites
 * with an event on that day (the event's site, else its participant's site),
 * in the order of `study.sites`. Sim Study sent a van from each of them.
 *
 * @param {object} study
 * @returns {string[][]}  One list per day, `0 .. meta.endDay`.
 */
export function sendersByDay(study) {
  const last = study.meta.endDay;
  const siteOf = new Map(study.participants.map((p) => [p.id, p.site]));
  const order = new Map(study.sites.map((s, i) => [s.id, i]));
  const sets = Array.from({ length: last + 1 }, () => new Set());
  for (const e of study.events) {
    const site = e.site ?? (e.participant != null ? siteOf.get(e.participant) : null);
    if (site != null && order.has(site) && e.day >= 0 && e.day <= last) sets[e.day].add(site);
  }
  return sets.map((set) => Array.from(set).sort((a, b) => order.get(a) - order.get(b)));
}

/**
 * The campus for a study: Sim Study's seven buildings, with ids and names
 * taken from `study.departments` when it has them.
 *
 * - A department whose id is a building's default id, or its Sim Study key,
 *   names that building (and takes that id).
 * - Other departments take the remaining buildings in order.
 * - Departments beyond seven, and repeated ids, are left out.
 * - A building no department claims keeps its default id and name.
 *
 * @param {Array<{id: string, name?: string}>} [departments]
 * @returns {Array<{key: string, id: string, name: string, x: number, y: number, w: number, d: number, h: number, color: string}>}
 */
export function campusFor(departments) {
  const list = CAMPUS.map((b) => ({ ...b }));
  if (!Array.isArray(departments)) return list;
  const claimed = new Set();
  const seen = new Set();
  const rest = [];
  for (const d of departments) {
    if (!d || typeof d.id !== 'string' || d.id === '' || seen.has(d.id)) continue;
    seen.add(d.id);
    const b = list.find((x) => !claimed.has(x.key) && (x.id === d.id || x.key === d.id));
    if (b) {
      b.id = d.id;
      if (typeof d.name === 'string' && d.name !== '') b.name = d.name;
      claimed.add(b.key);
    } else {
      rest.push(d);
    }
  }
  for (const d of rest) {
    const b = list.find((x) => !claimed.has(x.key));
    if (!b) break;
    b.id = d.id;
    b.name = typeof d.name === 'string' && d.name !== '' ? d.name : d.id;
    claimed.add(b.key);
  }
  return list;
}

/**
 * Everything drawn and hit-tested for one day, in stage pixels.
 *
 * @param {object} args
 * @param {object} args.study
 * @param {object} args.state         `replay.at(day)`.
 * @param {ReturnType<typeof layoutCity>} args.layout
 * @param {ReturnType<typeof projection>} args.proj
 * @param {ReturnType<typeof campusFor>} args.campus
 * @param {number} args.perFloor
 * @param {{cleaning: boolean, adverseEvents: number}} args.facts  From {@link studyFacts}.
 * @param {?string} [args.site]        The outlined site's id.
 * @param {?string} [args.department]  The picked department's id.
 * @returns {{sites: object[], buildings: object[], lit: string[], closed: boolean}}
 */
export function cityScene({ study, state, layout, proj, campus, perFloor, facts: whole, site = null, department = null }) {
  const { P, k, tileWidth } = proj;
  const facts = {
    cleaning: Boolean(whole.cleaning),
    adverseEvents: whole.adverseEvents <= state.day,
    snapshot: state.snapshot != null,
  };
  const sites = [];
  study.sites.forEach((s, index) => {
    const spot = layout.spots[index];
    if (!spot) return;
    const open = state.openSites.has(s.id);
    const mode = open ? 'open' : state.day < s.openDay ? 'before' : 'closed';
    const enrolled = state.enrolledBySite.get(s.id) || 0;
    const flag = siteFlagAt(s, state.day);
    const h = siteHeight(open, enrolled, perFloor);
    const hPx = h * k;
    let label;
    if (mode === 'open') label = `${s.id} · ${enrolled}`;
    else if (mode === 'before') label = `${s.id} opens day ${s.openDay}`;
    else label = `${s.id} closed day ${s.closeDay}`;
    sites.push({
      id: s.id,
      name: s.name,
      index,
      spot: spot.slice(),
      mode,
      enrolled,
      flag,
      roof: flag ? ROOF_COLORS[flag] : CITY_COLORS.siteRoof,
      h,
      hPx,
      label,
      picked: site === s.id,
      hit: P(spot[0] + 0.5, spot[1] + 0.5, hPx / 2),
      z: spot[0] + spot[1] + 1,
    });
  });
  const lit = [];
  const buildings = campus.map((b) => {
    const on = campusLit(b.key, state.phase, facts);
    if (on) lit.push(b.key);
    const hPx = b.h * k;
    const cx = b.x + b.w / 2;
    const cy = b.y + b.d / 2;
    return {
      ...b,
      lit: on,
      hPx,
      picked: department === b.id,
      at: P(cx, cy, hPx / 2),
      reach: Math.max(tileWidth * 0.75, hPx * 0.6),
      labelAt: P(cx, cy, hPx + tileWidth * 0.12),
      z: cx + cy,
    };
  });
  return { sites, buildings, lit, closed: state.phase === 'closed' };
}

/**
 * What a point on the stage hits, as Sim Study decided it: the nearest site
 * within 0.9 tile widths of the middle of its building; failing that, the
 * nearest campus building within its reach of the middle of the building.
 *
 * @param {ReturnType<typeof cityScene>} scene
 * @param {number} x  Stage x.
 * @param {number} y  Stage y.
 * @param {number} tileWidth
 * @returns {?{kind: 'site'|'department', id: string}}
 */
export function hitTest(scene, x, y, tileWidth) {
  let best = null;
  let bestDistance = tileWidth * 0.9;
  for (const s of scene.sites) {
    const d = Math.hypot(s.hit[0] - x, s.hit[1] - y);
    if (d < bestDistance) {
      bestDistance = d;
      best = s;
    }
  }
  if (best) return { kind: 'site', id: best.id };
  let dept = null;
  let deptDistance = Infinity;
  for (const b of scene.buildings) {
    const d = Math.hypot(b.at[0] - x, b.at[1] - y);
    if (d < b.reach && d < deptDistance) {
      deptDistance = d;
      dept = b;
    }
  }
  return dept ? { kind: 'department', id: dept.id } : null;
}
