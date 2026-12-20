/*
 * The "under the city" world: layout, stations, tanks, the scene for a day,
 * cartridge paths and the hit test. No drawing and no DOM here, so all of it
 * runs and tests without a browser.
 *
 * Original to study.machine. Ported from an earlier unpublished design sketch
 * of the same project; the sketch's made-up generator, row values and page
 * chrome were left out. Everything here is read from the study object.
 */

import { TABLES, LANE_ORDER, LANE_ALIASES } from '../../core/palette.js';
import { dayOfDate, dateOf } from '../../core/study.js';

/**
 * The world's fixed lines, in pixel-stage units (480 x 300). Above `ground`
 * is the street with its buildings; below the road is the basement: the bus
 * pipe, the stations, the collector, the header pipe and the tanks.
 * @type {Readonly<Record<string, number>>}
 */
export const WORLD = Object.freeze({
  width: 480,
  height: 300,
  ground: 100,
  roadTop: 110,
  walkY: 111,
  basementTop: 123,
  bus: 130,
  dataFeed: 133,
  stationTop: 137,
  stationHeight: 18,
  collector: 178,
  drain: 301,
  header: 188,
  tankTop: 194,
  tankBottom: 254,
});

/**
 * The final outcomes, one park area each, left to right. They are the
 * replay's statuses a participant keeps once their outcome is final.
 * @type {ReadonlyArray<'screen-failed'|'completed'|'withdrew'|'died'>}
 */
export const FINAL_OUTCOMES = Object.freeze(['screen-failed', 'completed', 'withdrew', 'died']);

/**
 * The buildings that are not sites: the sponsor, the lab and data management,
 * with their place on the street. `key` names the building in hits and cards.
 * @type {ReadonlyArray<Readonly<{key: string, name: string, x: number, w: number, top: number, door: number}>>}
 */
export const BUILDINGS = Object.freeze(
  [
    { key: 'sponsor', name: 'sponsor', x: 4, w: 36, top: 44, door: 22 },
    { key: 'lab', name: 'lab', x: 266, w: 32, top: 50, door: 282 },
    { key: 'dm', name: 'data management', x: 304, w: 52, top: 26, door: 330 },
  ].map((b) => Object.freeze(b)),
);

/** Stations under the lab: rows from them come down the lab's shaft. */
const LAB_STATIONS = new Set(['lab_panel']);
/** Stations under data management: rows from them come down its shaft. */
const DATA_STATIONS = new Set(['data_entry', 'data_query', 'data_change']);
/** The extra station shown under data management when the study has snapshots. */
const SNAPSHOT_STATION = 'snapshot';

/** The street from the sponsor to the lab, where the site buildings stand. */
const SITE_ZONE = Object.freeze({ x0: 44, x1: 260 });
/** The basement under the sponsor and the sites, where the upper stations stand. */
const UPPER_ZONE = Object.freeze({ x0: 4, x1: 262 });
/** The park, one area per final outcome. */
const PARK = Object.freeze({ x0: 358, x1: 480, top: 48 });

/** Windows a site lights for each of its participants at the site now. */
const WINDOWS_PER_PERSON = 2;

/** How many rows of people stand in front of a site, and in a park area, before the rest overlap. */
const CROWD_ROWS = 4;
const AREA_ROWS = 10;

/**
 * A number in [0, 1) from a piece of text (FNV-1a with a final mix). Used
 * only for scenery that must not change between runs: building heights, the
 * far skyline and the order windows light in.
 *
 * @param {string} text
 * @returns {number}
 */
export function hash01(text) {
  let h = 2166136261 >>> 0;
  const s = String(text);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d) >>> 0;
  h ^= h >>> 12;
  h = Math.imul(h, 0x297a2d39) >>> 0;
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

/**
 * How many items of a sorted array are at or below a value (a binary search).
 *
 * @param {ReadonlyArray<number>} sorted  Numbers in ascending order.
 * @param {number} value
 * @returns {number}
 */
export function countUpTo(sorted, value) {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (sorted[mid] <= value) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * The station key of an event type: datasim's own names (`ae`, `entry`,
 * `query`, `datachg`, `pd`, `lab`) are read through the palette's
 * `LANE_ALIASES`, so they share a station with the names they stand for.
 *
 * @param {string} type
 * @returns {string}
 */
export function stationKey(type) {
  return Object.hasOwn(LANE_ALIASES, type) ? LANE_ALIASES[type] : String(type);
}

/**
 * Which station handles each event. A datasim leaf workflow (one whose name
 * starts with `raw_`) only appends rows for the workflow that called it, so
 * its event goes to its parent's station; every other event goes to the
 * station of its own type.
 *
 * @param {object} study  A valid study.
 * @returns {Map<string, string>}  Event id to station key.
 */
export function stationsOfEvents(study) {
  const byId = new Map(study.events.map((e) => [e.id, e]));
  const out = new Map();
  for (const e of study.events) {
    if (out.has(e.id)) continue;
    // walk up through leaf workflows to the first event that is not one
    const chain = [];
    let cur = e;
    let key = null;
    while (cur) {
      if (out.has(cur.id)) {
        key = out.get(cur.id);
        break;
      }
      chain.push(cur);
      const leaf = typeof cur.workflow === 'string' && cur.workflow.startsWith('raw_');
      const parent = leaf && cur.parent != null ? byId.get(cur.parent) : null;
      if (!parent || chain.includes(parent)) {
        key = stationKey(cur.type);
        break;
      }
      cur = parent;
    }
    for (const c of chain) out.set(c.id, key);
  }
  return out;
}

/**
 * A raw table's name as short as its tank label needs: datasim's `Raw_`
 * prefix dropped, and names over 12 characters cut to 11 and a dot.
 *
 * @param {string} name
 * @returns {string}
 */
export function tankLabel(name) {
  const s = String(name).startsWith('Raw_') && String(name).length > 4 ? String(name).slice(4) : String(name);
  return s.length > 12 ? s.slice(0, 11) + '.' : s;
}

/**
 * Put table names in the palette's order (`Raw_` names by the name without
 * the prefix), then any others alphabetically.
 *
 * @param {string[]} names
 * @returns {string[]}
 */
export function tableOrder(names) {
  const rank = (n) => {
    let i = TABLES.indexOf(n);
    if (i < 0 && n.startsWith('Raw_')) i = TABLES.indexOf(n.slice(4));
    return i < 0 ? TABLES.length : i;
  };
  return names.slice().sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : a > b ? 1 : 0));
}

/**
 * Lay out one tank per table along the bottom of the world: as wide as fit
 * (at most 27 px, with at least 2 px between), centered, labels on two
 * alternating rows.
 *
 * @param {string[]} names  Table names, in the order to draw them.
 * @param {number} [width=480]
 * @returns {Array<{table: string, label: string, x: number, w: number, cx: number, row: number}>}
 */
export function layoutTanks(names, width = WORLD.width) {
  const n = names.length;
  if (n === 0) return [];
  const margin = 4;
  const pitch = Math.min(33.5, (width - 2 * margin) / n);
  const w = Math.max(3, Math.min(27, Math.floor(pitch) - 3));
  const start = (width - pitch * n) / 2;
  return names.map((table, i) => {
    const x = Math.round(start + i * pitch + (pitch - w) / 2);
    return { table, label: tankLabel(table), x, w, cx: x + Math.floor(w / 2), row: i % 2 };
  });
}

/**
 * Lay out the stations: lab stations under the lab, data stations (and the
 * snapshot station, when there are snapshots) under data management, and
 * every other station along the basement under the sponsor and the sites, in
 * the palette's lane order and then alphabetically.
 *
 * @param {string[]} keys          Station keys the study uses.
 * @param {boolean} [snapshots]    Whether to add the snapshot station.
 * @returns {Map<string, {id: string, zone: 'upper'|'lab'|'data', x: number, w: number, cx: number, row: number}>}
 */
export function layoutStations(keys, snapshots = false) {
  const rank = (k) => {
    const i = LANE_ORDER.indexOf(k);
    return i < 0 ? LANE_ORDER.length : i;
  };
  const sorted = Array.from(new Set(keys)).sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : a > b ? 1 : 0));
  const upper = sorted.filter((k) => !LAB_STATIONS.has(k) && !DATA_STATIONS.has(k));
  const data = sorted.filter((k) => DATA_STATIONS.has(k));
  if (snapshots) data.push(SNAPSHOT_STATION);
  const out = new Map();
  const lab = BUILDINGS[1];
  for (const k of sorted.filter((x) => LAB_STATIONS.has(x))) {
    out.set(k, { id: k, zone: 'lab', x: lab.door - 10, w: 20, cx: lab.door, row: 1 });
  }
  data.forEach((k, i) => {
    const x = 306 + i * 23;
    out.set(k, { id: k, zone: 'data', x, w: 20, cx: x + 10, row: i % 2 });
  });
  if (upper.length > 0) {
    const span = UPPER_ZONE.x1 - UPPER_ZONE.x0;
    const pitch = Math.min(26, span / upper.length);
    const w = Math.max(4, Math.min(20, Math.floor(pitch) - 3));
    const start = UPPER_ZONE.x0 + (span - pitch * upper.length) / 2;
    upper.forEach((k, i) => {
      const x = Math.round(start + i * pitch + (pitch - w) / 2);
      out.set(k, { id: k, zone: 'upper', x, w, cx: x + Math.floor(w / 2), row: i % 2 });
    });
  }
  return out;
}

/** Room, in world pixels, that a site label with words needs (about 120 stage pixels at 10 px type). */
const LONG_LABEL_WIDTH = 64;

/** How many rows of site labels a street with buildings `pitch` world pixels apart needs (1 to 3). */
function labelRows(pitch) {
  if (pitch >= LONG_LABEL_WIDTH) return 1;
  if (pitch * 2 >= LONG_LABEL_WIDTH) return 2;
  return 3;
}

/**
 * The line, in world pixels, that the lowest row of site labels stands on:
 * above the tallest site's roof and its flag, the same for every site, so
 * labels on one row line up whatever the buildings' heights.
 *
 * @param {Array<{top: number}>} sites  From `layoutSites`.
 * @returns {number}
 */
export function siteLabelLine(sites) {
  if (sites.length === 0) return WORLD.ground - 60;
  return Math.min(...sites.map((s) => s.top)) - 13;
}

/**
 * Lay out one building per site along the street, in the study's site
 * order. Heights come from a hash of the site id, so they never change.
 * Each building has a grid of windows, listed in the order they light.
 *
 * Site labels stand on up to three rows above the roofs (`row`), so that
 * labels on one row are at least three buildings apart when the street is
 * crowded. `short` is true when even that leaves too little room for a label
 * with words, so labels show only the site id and its number.
 *
 * @param {Array<{id: string}>} sites
 * @returns {Array<{id: string, index: number, x: number, w: number, top: number, door: number, cols: number,
 *   crowdX: number, row: number, short: boolean, windows: number[][]}>}
 */
export function layoutSites(sites) {
  const n = sites.length;
  if (n === 0) return [];
  const span = SITE_ZONE.x1 - SITE_ZONE.x0;
  const pitch = span / n;
  const w = Math.max(3, Math.min(40, Math.round(pitch) - (pitch >= 12 ? 5 : 1)));
  const rows = labelRows(pitch);
  const short = pitch * rows < LONG_LABEL_WIDTH;
  return sites.map((s, index) => {
    const x = Math.round(SITE_ZONE.x0 + index * pitch + (pitch - w) / 2);
    const top = WORLD.ground - (46 + Math.round(hash01('height|' + s.id) * 22));
    const windows = [];
    for (let y = top + 11; y < WORLD.ground - 12; y += 6) {
      for (let wx = x + 3; wx < x + w - 4; wx += 5) windows.push([wx, y]);
    }
    windows.sort((a, b) => hash01(`${s.id}|${a[0]}|${a[1]}`) - hash01(`${s.id}|${b[0]}|${b[1]}`));
    const crowdX = Math.round(SITE_ZONE.x0 + index * pitch);
    return {
      id: s.id,
      index,
      x,
      w,
      top,
      door: x + Math.floor(w / 2),
      cols: Math.max(1, Math.floor((pitch - 1) / 4)),
      crowdX,
      row: index % rows,
      short,
      windows,
    };
  });
}

/**
 * Lay out the park: one area per final outcome.
 *
 * @returns {Array<{outcome: string, index: number, x: number, w: number, cx: number, cols: number}>}
 */
export function layoutAreas() {
  const n = FINAL_OUTCOMES.length;
  const pitch = (PARK.x1 - PARK.x0) / n;
  const w = Math.floor(pitch) - 1;
  return FINAL_OUTCOMES.map((outcome, index) => {
    const x = Math.round(PARK.x0 + 1 + index * pitch);
    return { outcome, index, x, w, cx: x + Math.floor(w / 2), cols: Math.max(1, Math.floor((w - 1) / 4)) };
  });
}

/**
 * Build the world for a study: the layout and the indexes the scene, the
 * cartridges and the cards read. Everything comes from the study object.
 *
 * - `rowsByDay[d]`: the rows that enter the study on day `d`, as the replay
 *   counts them (the table's `dayColumn` date, else the row's event's day),
 *   each with its table, event, participant, station and the door it starts from.
 * - `stations`: per station, the sorted days of its events and of its rows,
 *   and the event types and tables it handles.
 * - `tableRows`: per table, its row indexes sorted by the day they enter.
 *
 * @param {object} study  A valid study (the replay checks it).
 * @returns {object}
 */
export function buildWorld(study) {
  const lastDay = study.meta.endDay;
  const stationOf = stationsOfEvents(study);
  const eventsById = new Map(study.events.map((e) => [e.id, e]));
  const participantsById = new Map(study.participants.map((p) => [p.id, p]));
  const snapshots = Array.isArray(study.snapshots) ? study.snapshots.slice().sort((a, b) => a - b) : [];

  const sites = layoutSites(study.sites);
  const siteById = new Map(sites.map((s) => [s.id, s]));
  const buildings = BUILDINGS.map((b) => ({ ...b }));
  const sponsor = buildings[0];
  const lab = buildings[1];
  const dm = buildings[2];
  const areas = layoutAreas();

  const stationKeys = Array.from(new Set(stationOf.values()));
  const stationLayout = layoutStations(stationKeys, snapshots.length > 0);
  const stations = new Map();
  for (const [id, geo] of stationLayout) {
    stations.set(id, { ...geo, eventDays: [], rowDays: [], types: new Set(), tables: new Set(), totalEvents: 0, totalRows: 0 });
  }
  for (const e of study.events) {
    const st = stations.get(stationOf.get(e.id));
    if (!st) continue;
    st.eventDays.push(e.day);
    st.types.add(e.type);
  }

  const tableNames = tableOrder(Object.keys(study.tables));
  const tanks = layoutTanks(tableNames);
  const tankByTable = new Map(tanks.map((t) => [t.table, t]));
  const rowsByDay = Array.from({ length: lastDay + 1 }, () => []);
  const tableRows = new Map();
  const totals = {};
  const eventDay = new Map(study.events.map((e) => [e.id, e.day]));

  const doorFor = (station, e) => {
    if (station && station.zone === 'lab') return lab.door;
    if (station && station.zone === 'data') return dm.door;
    const p = e && e.participant != null ? participantsById.get(e.participant) : null;
    const site = siteById.get(p ? p.site : e ? e.site : null);
    return site ? site.door : sponsor.door;
  };

  for (const name of tableNames) {
    const t = study.tables[name];
    const col = t.columns.indexOf(t.eventIdColumn);
    const dayCol = t.dayColumn != null ? t.columns.indexOf(t.dayColumn) : -1;
    const order = [];
    t.rows.forEach((r, i) => {
      let d;
      if (dayCol >= 0 && r[dayCol] != null) {
        const x = dayOfDate(study, r[dayCol]);
        if (Number.isInteger(x)) d = x;
      }
      if (d === undefined) d = eventDay.get(r[col]);
      if (d === undefined || d < 0 || d > lastDay) return;
      order.push({ i, d });
      const e = eventsById.get(r[col]);
      const stationId = stationOf.get(r[col]) ?? null;
      const station = stations.get(stationId);
      if (station) {
        station.rowDays.push(d);
        station.tables.add(name);
      }
      rowsByDay[d].push({
        table: name,
        row: i,
        event: r[col],
        participant: e && e.participant != null ? e.participant : null,
        station: stationId,
        door: doorFor(station, e),
      });
    });
    order.sort((a, b) => a.d - b.d || a.i - b.i);
    tableRows.set(name, { days: order.map((o) => o.d), rows: order.map((o) => o.i) });
    totals[name] = t.rows.length;
  }
  for (const st of stations.values()) {
    st.eventDays.sort((a, b) => a - b);
    st.rowDays.sort((a, b) => a - b);
    st.totalEvents = st.eventDays.length;
    st.totalRows = st.rowDays.length;
  }
  const maxTotal = Math.max(1, ...Object.values(totals));

  const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const crowdOrder = study.participants.slice().sort((a, b) => a.screenDay - b.screenDay || byId(a, b));
  const areaOrder = study.participants
    .slice()
    .sort((a, b) => (a.endDay ?? Infinity) - (b.endDay ?? Infinity) || a.screenDay - b.screenDay || byId(a, b));

  // what a point can hit, in the order it is tried (people are tried first, by the hit test)
  const regions = [];
  for (const st of stations.values()) {
    regions.push({ kind: 'station', id: st.id, x: st.x, y: WORLD.stationTop, w: st.w, h: WORLD.stationHeight });
  }
  for (const t of tanks) {
    regions.push({ kind: 'tank', id: t.table, x: t.x, y: WORLD.tankTop, w: t.w, h: WORLD.tankBottom - WORLD.tankTop + 2 });
  }
  for (const s of sites) regions.push({ kind: 'site', id: s.id, x: s.x, y: s.top, w: s.w, h: WORLD.ground - s.top });
  for (const b of buildings) regions.push({ kind: b.key, id: b.key, x: b.x, y: b.top, w: b.w, h: WORLD.ground - b.top });
  for (const a of areas) regions.push({ kind: 'area', id: a.outcome, x: a.x, y: PARK.top, w: a.w, h: WORLD.ground - PARK.top });

  return {
    study,
    lastDay,
    sites,
    siteById,
    buildings,
    sponsor,
    lab,
    dm,
    areas,
    stations,
    stationOf,
    tanks,
    tankByTable,
    tableRows,
    rowsByDay,
    totals,
    maxTotal,
    siteLabelY: siteLabelLine(sites),
    snapshots,
    snapshotSet: new Set(snapshots),
    crowdOrder,
    areaOrder,
    regions,
    participantsById,
    eventsById,
  };
}

/**
 * How high a tank fills: by the square root of its rows against the largest
 * table, so small tables still show. At least 1 px once it has a row.
 *
 * @param {number} count     Rows in the tank.
 * @param {number} maxTotal  Rows in the largest table over the whole study.
 * @returns {number}  Fill height in pixels.
 */
export function tankLevel(count, maxTotal) {
  if (!(count > 0)) return 0;
  const depth = WORLD.tankBottom - WORLD.tankTop - 3;
  return Math.max(1, Math.min(depth, Math.round(Math.sqrt(count / Math.max(1, maxTotal)) * depth)));
}

/**
 * Everything the view shows at rest at the end of a day, in world pixels.
 * It depends only on the world and the replay's state for that day.
 *
 * - People: everyone screened by the day. A participant whose outcome is
 *   final stands in its park area, in the order they got there; everyone
 *   else stands in front of their site, in the order they were screened.
 * - Sites: open or not, enrolled so far, how many of its participants are
 *   at the site now (`here`), and how many windows are lit: two for each
 *   person here, up to every window, so the street dims as the study ends.
 * - Stations: events handled and rows written so far.
 * - Tanks: rows so far, rows in the whole study, and the fill height.
 * - Areas: people per final outcome so far.
 * - Snapshot: the latest snapshot at or before the day, when the study has
 *   snapshots; `fresh` on the snapshot's own day.
 *
 * @param {ReturnType<typeof buildWorld>} world
 * @param {import('../../core/replay.js').DayState} state  `replay.at(day)`.
 * @returns {object}
 */
export function sceneAt(world, state) {
  const statuses = state.statuses;
  const people = new Map();
  const crowd = new Map();
  for (const p of world.crowdOrder) {
    const status = statuses.get(p.id);
    if (status === 'waiting' || FINAL_OUTCOMES.includes(status)) continue;
    const site = world.siteById.get(p.site);
    if (!site) continue;
    const i = crowd.get(site.id) || 0;
    crowd.set(site.id, i + 1);
    const k = Math.min(i, site.cols * CROWD_ROWS - 1);
    people.set(p.id, {
      id: p.id,
      site: p.site,
      status,
      area: -1,
      x: site.crowdX + 1 + (k % site.cols) * 4,
      y: WORLD.ground + 1 + Math.floor(k / site.cols) * 5,
    });
  }
  const filled = world.areas.map(() => 0);
  for (const p of world.areaOrder) {
    const status = statuses.get(p.id);
    const b = FINAL_OUTCOMES.indexOf(status);
    if (b < 0) continue;
    const a = world.areas[b];
    const k = Math.min(filled[b], a.cols * AREA_ROWS - 1);
    filled[b] += 1;
    people.set(p.id, {
      id: p.id,
      site: p.site,
      status,
      area: b,
      x: a.x + 1 + (k % a.cols) * 4,
      y: WORLD.ground - 6 - Math.floor(k / a.cols) * 5,
    });
  }
  // in study order, so drawing and hit tests do not depend on the order above
  const list = world.study.participants.filter((p) => people.has(p.id)).map((p) => people.get(p.id));

  const sites = world.sites.map((s) => {
    const open = state.openSites.has(s.id);
    const enrolled = state.enrolledBySite.get(s.id) || 0;
    const here = crowd.get(s.id) || 0;
    const lit = open ? Math.min(s.windows.length, here * WINDOWS_PER_PERSON) : 0;
    return { id: s.id, open, enrolled, lit, here };
  });
  const stations = Array.from(world.stations.values()).map((st) => ({
    id: st.id,
    events: countUpTo(st.eventDays, state.day),
    rows: countUpTo(st.rowDays, state.day),
  }));
  const tanks = world.tanks.map((t) => {
    const count = state.counts[t.table] || 0;
    return { table: t.table, count, total: state.totals[t.table] || 0, level: tankLevel(count, world.maxTotal) };
  });
  const areas = world.areas.map((a) => ({ outcome: a.outcome, count: state.statusCounts[a.outcome] || 0 }));
  let snapshot = null;
  if (world.snapshots.length > 0 && state.snapshot != null) {
    const number = countUpTo(world.snapshots, state.snapshot);
    snapshot = { number, day: state.snapshot, date: dateOf(world.study, state.snapshot), fresh: state.snapshot === state.day };
  }
  return { day: state.day, date: state.date, people: list, sites, stations, tanks, areas, snapshot };
}

/**
 * The rows that enter the study on one day: what the cartridges carry when
 * the host steps onto that day.
 *
 * @param {ReturnType<typeof buildWorld>} world
 * @param {number} day
 * @returns {ReadonlyArray<{table: string, row: number, event: string, participant: ?string, station: ?string, door: number}>}
 */
export function rowsEntering(world, day) {
  return world.rowsByDay[day] || [];
}

/**
 * The way a row's cartridge travels: down a shaft from its door, along the
 * pipes, through its station, along the header pipe and into its table's tank.
 *
 * - Lab stations: down the lab's shaft to the collector, then the drain.
 * - Data stations: down the data management shaft to the data feed, along to
 *   the station and straight down through it to the header.
 * - Every other station: down the site's shaft (or the sponsor's) to the bus,
 *   along to the station, down through it to the collector, then the drain.
 *
 * @param {ReturnType<typeof buildWorld>} world
 * @param {{table: string, station: ?string, door: number}} entry
 * @returns {{points: number[][], segs: Array<{a: number[], b: number[], d0: number, d: number}>, len: number}}
 */
export function cartPath(world, entry) {
  const W = WORLD;
  const st = world.stations.get(entry.station);
  const door = entry.door;
  let pts;
  if (st && st.zone === 'data') {
    pts = [[door, W.ground - 2], [door, W.dataFeed], [st.cx, W.dataFeed], [st.cx, W.header]];
  } else if (st && st.zone === 'lab') {
    pts = [[door, W.ground - 2], [door, W.collector], [W.drain, W.collector], [W.drain, W.header]];
  } else {
    const cx = st ? st.cx : door;
    pts = [[door, W.ground - 2], [door, W.bus], [cx, W.bus], [cx, W.collector], [W.drain, W.collector], [W.drain, W.header]];
  }
  const tank = world.tankByTable.get(entry.table);
  if (tank) pts.push([tank.cx, W.header], [tank.cx, W.tankTop + 3]);
  const segs = [];
  let len = 0;
  for (let i = 1; i < pts.length; i++) {
    const d = Math.abs(pts[i][0] - pts[i - 1][0]) + Math.abs(pts[i][1] - pts[i - 1][1]);
    segs.push({ a: pts[i - 1], b: pts[i], d0: len, d });
    len += d;
  }
  return { points: pts, segs, len };
}

/**
 * Where a cartridge is after travelling `d` pixels along its path. Before
 * the start it is at the start; past the end, at the end.
 *
 * @param {ReturnType<typeof cartPath>} path
 * @param {number} d
 * @returns {number[]}  `[x, y]`.
 */
export function pointAt(path, d) {
  if (path.segs.length === 0) return path.points[0] ? path.points[0].slice() : [0, 0];
  for (let i = 0; i < path.segs.length; i++) {
    const s = path.segs[i];
    if (d <= s.d0 + s.d || i === path.segs.length - 1) {
      const f = s.d ? Math.min(1, Math.max(0, (d - s.d0) / s.d)) : 1;
      return [s.a[0] + (s.b[0] - s.a[0]) * f, s.a[1] + (s.b[1] - s.a[1]) * f];
    }
  }
  return [0, 0];
}

/**
 * The pipes to draw, as the cartridge paths run, so every path lies on a pipe.
 *
 * @param {ReturnType<typeof buildWorld>} world
 * @returns {{v: number[][], h: number[][]}}  Vertical pipes `[x, y0, y1]` and horizontal pipes `[x0, x1, y]`.
 */
export function pipesOf(world) {
  const W = WORLD;
  const v = [];
  const hz = [];
  const upper = Array.from(world.stations.values()).filter((s) => s.zone === 'upper');
  const data = Array.from(world.stations.values()).filter((s) => s.zone === 'data');
  const doors = [world.sponsor.door, ...world.sites.map((s) => s.door)];
  for (const x of doors) v.push([x, W.ground, W.bus]);
  const busXs = [...doors, ...upper.map((s) => s.cx)];
  hz.push([Math.min(...busXs), Math.max(...busXs), W.bus]);
  for (const s of upper) v.push([s.cx, W.bus, W.collector]);
  v.push([world.lab.door, W.ground, W.collector]);
  const collXs = [world.lab.door, W.drain, ...upper.map((s) => s.cx)];
  hz.push([Math.min(...collXs), W.drain, W.collector]);
  v.push([W.drain, W.collector, W.header]);
  v.push([world.dm.door, W.ground, W.dataFeed]);
  if (data.length > 0) {
    const xs = [world.dm.door, ...data.map((s) => s.cx)];
    hz.push([Math.min(...xs), Math.max(...xs), W.dataFeed]);
    for (const s of data) if (s.id !== SNAPSHOT_STATION) v.push([s.cx, W.dataFeed, W.header]);
    const snap = data.find((s) => s.id === SNAPSHOT_STATION);
    if (snap) v.push([snap.cx, W.dataFeed, W.stationTop]);
  }
  const headXs = [W.drain, ...data.filter((s) => s.id !== SNAPSHOT_STATION).map((s) => s.cx), ...world.tanks.map((t) => t.cx)];
  hz.push([Math.min(...headXs), Math.max(...headXs), W.header]);
  for (const t of world.tanks) v.push([t.cx, W.header, W.tankTop]);
  return { v, h: hz };
}

/**
 * What a point in world pixels hits: the nearest person within 4 px (by
 * the sum of the x and y distances to the middle of their sprite), else the
 * first region it falls in: a station, a tank, a site, the sponsor, the lab,
 * data management, or a park area.
 *
 * @param {ReturnType<typeof buildWorld>} world
 * @param {Array<{id: string, x: number, y: number}>} people  Where people are drawn now.
 * @param {number} x
 * @param {number} y
 * @returns {?{kind: 'person'|'station'|'tank'|'site'|'sponsor'|'lab'|'dm'|'area', id: string}}
 */
export function hitTest(world, people, x, y) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  let best = null;
  let bestD = 4;
  for (const p of people) {
    const d = Math.abs(p.x + 1 - x) + Math.abs(p.y + 2 - y);
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  if (best) return { kind: 'person', id: best.id };
  for (const r of world.regions) {
    if (x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) return { kind: r.kind, id: r.id };
  }
  return null;
}

const DEPARTMENT_MATCH = Object.freeze({
  sponsor: { ids: ['sponsor', 'headquarters', 'hq'], name: /\b(?:sponsor|headquarters)\b/i },
  lab: { ids: ['lab', 'laboratory', 'central-lab'], name: /\blab(?:oratory)?\b/i },
  dm: { ids: ['dm', 'data-management', 'data-cleaning'], name: /\bdata (?:management|cleaning)\b/i },
});

/**
 * The study department a building stands for: the first department whose id
 * is the building's (`sponsor`, `lab`, `dm` and a few spellings of them), or
 * failing that whose name says it (sponsor or headquarters; lab or
 * laboratory; data management or data cleaning). Null when the study names no
 * departments or none matches.
 *
 * @param {'sponsor'|'lab'|'dm'} key
 * @param {Array<{id: string, name?: string}>} [departments]
 * @returns {?{id: string, name: string}}
 */
export function departmentFor(key, departments) {
  const rule = DEPARTMENT_MATCH[key];
  if (!rule || !Array.isArray(departments)) return null;
  const ok = departments.filter((d) => d && typeof d.id === 'string' && d.id !== '');
  const found = ok.find((d) => rule.ids.includes(d.id.toLowerCase())) || ok.find((d) => typeof d.name === 'string' && rule.name.test(d.name));
  return found ? { id: found.id, name: typeof found.name === 'string' && found.name !== '' ? found.name : found.id } : null;
}

/**
 * The building (`sponsor`, `lab` or `dm`) that stands for a department id, or
 * null: the building whose department (see {@link departmentFor}) has that id.
 * A building the study names no department for also answers to its own ids
 * (`sponsor`, `headquarters`, `hq`; `lab`, `laboratory`, `central-lab`; `dm`,
 * `data-management`, `data-cleaning`), so a host can select it either way.
 *
 * @param {string} id
 * @param {Array<{id: string, name?: string}>} [departments]
 * @returns {?('sponsor'|'lab'|'dm')}
 */
export function buildingForDepartment(id, departments) {
  if (typeof id !== 'string' || id === '') return null;
  for (const b of BUILDINGS) {
    const d = departmentFor(b.key, departments);
    if (d ? d.id === id : DEPARTMENT_MATCH[b.key].ids.includes(id.toLowerCase())) return b.key;
  }
  return null;
}

/**
 * The `select` a hit sends, or null when it sends none: a person is a
 * participant, a site building a site, a tank a table, and the sponsor, lab
 * and data management buildings a department when the study names one for
 * them. Stations and park areas send nothing.
 *
 * @param {ReturnType<typeof buildWorld>} world
 * @param {?{kind: string, id: string}} hit
 * @returns {?{kind: 'participant'|'site'|'department'|'table', id: string}}
 */
export function selectFor(world, hit) {
  if (!hit) return null;
  switch (hit.kind) {
    case 'person':
      return { kind: 'participant', id: hit.id };
    case 'site':
      return { kind: 'site', id: hit.id };
    case 'tank':
      return { kind: 'table', id: hit.id };
    case 'sponsor':
    case 'lab':
    case 'dm': {
      const d = departmentFor(hit.kind, world.study.departments);
      return d ? { kind: 'department', id: d.id } : null;
    }
    default:
      return null;
  }
}

/**
 * The latest row a table holds by the end of a day, with its columns, or
 * null when it has none yet. Values are the study's own, as they are.
 *
 * @param {ReturnType<typeof buildWorld>} world
 * @param {string} table
 * @param {number} day
 * @returns {?{day: number, columns: string[], values: Array<*>}}
 */
export function latestRow(world, table, day) {
  const index = world.tableRows.get(table);
  const t = world.study.tables[table];
  if (!index || !t) return null;
  const k = countUpTo(index.days, day);
  if (k === 0) return null;
  return { day: index.days[k - 1], columns: t.columns.slice(), values: t.rows[index.rows[k - 1]].slice() };
}
