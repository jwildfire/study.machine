/*
 * The subway map world: the map's layout, which station handles each event,
 * the scene for a day, the paths dots and tickets take, the lit route of a
 * followed participant and the hit test. No drawing and no DOM here, so all
 * of it runs and tests without a browser.
 *
 * Original to study.machine. Ported from an earlier unpublished design sketch
 * of the same project; the sketch's made-up generator, row values, workflow
 * notes and page chrome were left out. Everything here is read from the
 * study object and the replay.
 */

import { TABLES, LANE_ALIASES } from '../../core/palette.js';
import { dayOfDate, dateOf, eventsForParticipant } from '../../core/study.js';

/**
 * The map's fixed lines, in pixel-stage units (480 x 300).
 *
 * - `trunk`: the main line, from the sites to the termini.
 * - `branch`: the row of the adverse event and deviation branches.
 * - `data`: the data entry and query line.
 * - `termTop`, `termBottom`: the termini, from the line into them to their floor.
 * - `depotTop`: where the database starts; `conveyor`: the belt tickets ride.
 * - `platformTop`, `platformBottom`: the platforms, one per raw table.
 * @type {Readonly<Record<string, number>>}
 */
export const MAP = Object.freeze({
  width: 480,
  height: 300,
  trunk: 62,
  branch: 96,
  data: 126,
  termTop: 80,
  termBottom: 148,
  depotTop: 180,
  conveyor: 188,
  platformTop: 204,
  platformBottom: 258,
});

/**
 * The visit loop: one lap per visit. Its bottom touches the trunk at the visit station.
 * @type {Readonly<{x: number, y: number, r: number}>}
 */
export const RING = Object.freeze({ x: 206, y: 40, r: 22 });

/**
 * Where the lab line leaves the visit loop, as `[x, y]`.
 * @type {ReadonlyArray<number>}
 */
export const LAB_JUNCTION = Object.freeze([RING.x + 16, RING.y - 14]);

/**
 * The termini, one per final outcome, in drawing order. `ongoing` is the
 * terminus for participants still on study on the study's last day.
 * @type {ReadonlyArray<'screen-failed'|'completed'|'withdrew'|'died'|'ongoing'>}
 */
export const TERMINI = Object.freeze(['screen-failed', 'completed', 'withdrew', 'died', 'ongoing']);

/** Terminus centers, in `TERMINI` order: the screen-failure terminus sits under the trunk's start. */
const TERM_X = Object.freeze([66, 352, 383, 414, 445]);
/** Where each terminus's line leaves the trunk: the screen-failure spur leaves at enrollment. */
const TERM_ATTACH = Object.freeze([124, 352, 383, 414, 445]);
/** Columns of dots in a terminus. */
const TERM_COLS = 6;

/**
 * The two yards where dots wait: `screening` (screened, waiting for the
 * enrollment decision) and `hub` (enrolled, on study between visits). `x`,
 * `y` are the first slot; rows grow upward from it.
 * @type {Readonly<Record<'screening'|'hub', Readonly<{x: number, y: number, cols: number, rows: number}>>>}
 */
export const YARDS = Object.freeze({
  screening: Object.freeze({ x: 94, y: 54, cols: 7, rows: 7 }),
  hub: Object.freeze({ x: 134, y: 54, cols: 12, rows: 9 }),
});

/**
 * The pile of people not yet screened, beside the study stop: its first
 * square, the pitch, and how many squares it shows at most.
 * @type {Readonly<{x: number, y: number, cols: number, rows: number, pitch: number}>}
 */
export const CROWD = Object.freeze({ x: 27, y: 22, cols: 11, rows: 4, pitch: 3 });

const TY = MAP.trunk;

/**
 * The stations, in drawing order. `x`, `y` is the stop; `drop` is the x of the
 * dotted line its tickets fall down to the conveyor; `label` is where its
 * name plate stands (`[x, y, anchor]`, anchor `c` centered, `l` starting at
 * x, `r` ending at x); `mark` is the stop's shape. Names are short plain words
 * for the plates; cards give more.
 * @type {ReadonlyArray<Readonly<{key: string, name: string, x: number, y: number, drop: number,
 *   label: [number, number, string], mark: 'big'|'small'|'leaf'}>>}
 */
export const STATIONS = Object.freeze(
  [
    { key: 'study', name: 'study', x: 14, y: 14, drop: 22, label: [20, 8, 'l'], mark: 'small' },
    { key: 'site', name: 'sites', x: 14, y: TY, drop: 22, label: [20, 66, 'l'], mark: 'small' },
    { key: 'participant', name: 'participant', x: 40, y: TY, drop: 40, label: [40, 50, 'c'], mark: 'big' },
    { key: 'screening', name: 'screening', x: 88, y: TY, drop: 88, label: [88, 67, 'c'], mark: 'big' },
    // its plate starts right of the screen-failure spur, so the split it names stays in view
    { key: 'enrollment', name: 'enrollment', x: 124, y: TY, drop: 116, label: [126, 67, 'l'], mark: 'big' },
    { key: 'visit', name: 'visits', x: 206, y: TY, drop: 206, label: [206, 67, 'c'], mark: 'big' },
    { key: 'lab_panel', name: 'labs', x: 254, y: 14, drop: 282, label: [260, 9, 'l'], mark: 'big' },
    { key: 'adverse_event', name: 'adverse events', x: 160, y: MAP.branch, drop: 160, label: [154, 92, 'r'], mark: 'big' },
    { key: 'conmed', name: 'medications', x: 186, y: MAP.branch, drop: 186, label: [192, 92, 'l'], mark: 'leaf' },
    { key: 'deviation', name: 'deviations', x: 272, y: MAP.branch, drop: 272, label: [278, 92, 'l'], mark: 'big' },
    { key: 'data_entry', name: 'entry', x: 206, y: MAP.data, drop: 206, label: [206, 131, 'c'], mark: 'big' },
    { key: 'data_change', name: 'changes', x: 231, y: MAP.data, drop: 231, label: [231, 131, 'c'], mark: 'big' },
    { key: 'data_query', name: 'queries', x: 256, y: MAP.data, drop: 256, label: [256, 131, 'c'], mark: 'big' },
    { key: 'treatment_end', name: 'treatment end', x: 292, y: TY, drop: 292, label: [292, 50, 'c'], mark: 'big' },
    { key: 'study_end', name: 'study end', x: 324, y: TY, drop: 324, label: [324, 67, 'c'], mark: 'big' },
    { key: 'death', name: 'death', x: 414, y: 71, drop: 430, label: [409, 67, 'r'], mark: 'small' },
  ].map((s) => Object.freeze({ ...s, label: Object.freeze(s.label) })),
);

/** The re-query loop beside the query stop. */
export const QUERY_LOOP = Object.freeze({ x: 264, y: 121, r: 4 });

/**
 * Which station handles each event type. datasim's own names that the
 * palette's `LANE_ALIASES` knows (`ae`, `entry`, `query`, `datachg`, `pd`,
 * `lab`) are read through it; the rest of datasim's types are listed here.
 * A type not listed (for example `consent`) goes to the station of its
 * parent event.
 *
 * - Screening: eligibility (`ie`), baseline records and screening visits.
 * - Enrollment: the enrollment decision and `randomization`.
 * - Labs: lab panels, lab results and pharmacokinetic samples (`pk`).
 * - Medications: concomitant medications and anticancer therapy.
 * @type {Readonly<Record<string, string>>}
 */
export const TYPE_STATION = Object.freeze({
  study: 'study',
  site: 'site',
  participant: 'participant',
  screening: 'screening',
  ie: 'screening',
  baseline: 'screening',
  enrollment: 'enrollment',
  randomization: 'enrollment',
  visit: 'visit',
  lab_panel: 'lab_panel',
  pk: 'lab_panel',
  adverse_event: 'adverse_event',
  conmed: 'conmed',
  anticancer: 'conmed',
  deviation: 'deviation',
  data_entry: 'data_entry',
  data_change: 'data_change',
  data_query: 'data_query',
  treatment_end: 'treatment_end',
  study_end: 'study_end',
  death: 'death',
});

/**
 * The stations a participant's dot travels to. Events at the other stations
 * (labs, medications, data, the study and its sites) send tickets only.
 * @type {ReadonlySet<string>}
 */
export const MOVE_STATIONS = Object.freeze(
  new Set(['participant', 'screening', 'enrollment', 'visit', 'adverse_event', 'deviation', 'treatment_end', 'study_end', 'death']),
);

/**
 * A number in [0, 1) from a piece of text (FNV-1a with a final mix). Used
 * wherever something should look scattered but always draw the same.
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
 * The station of an event type alone, or null when the type has none of its
 * own: the type itself, else its palette alias.
 *
 * @param {string} type
 * @returns {?string}
 */
export function stationForType(type) {
  if (Object.hasOwn(TYPE_STATION, type)) return TYPE_STATION[type];
  if (Object.hasOwn(LANE_ALIASES, type) && Object.hasOwn(TYPE_STATION, LANE_ALIASES[type])) return TYPE_STATION[LANE_ALIASES[type]];
  return null;
}

/**
 * Which station handles each event.
 *
 * - By its type (see `TYPE_STATION`), with one rule from the participant
 *   record: a visit before the participant's enrollment day, or by someone
 *   never enrolled, is a screening visit and goes to the screening station.
 * - A type with no station of its own goes to its parent's station, else to
 *   the participant station (an event of a participant) or the study station.
 *
 * @param {object} study  A valid study.
 * @returns {Map<string, string>}  Event id to station key.
 */
export function stationsOfEvents(study) {
  const byId = new Map(study.events.map((e) => [e.id, e]));
  const people = new Map(study.participants.map((p) => [p.id, p]));
  const out = new Map();
  const own = (e) => {
    const k = stationForType(e.type);
    if (k !== 'visit') return k;
    const p = e.participant != null ? people.get(e.participant) : null;
    if (p && (p.enrollDay == null || e.day < p.enrollDay)) return 'screening';
    return k;
  };
  for (const e of study.events) {
    if (out.has(e.id)) continue;
    const chain = [];
    let cur = e;
    let key = null;
    while (cur) {
      if (out.has(cur.id)) {
        key = out.get(cur.id);
        break;
      }
      chain.push(cur);
      key = own(cur);
      if (key) break;
      const parent = cur.parent != null ? byId.get(cur.parent) : null;
      if (!parent || chain.includes(parent)) break;
      cur = parent;
    }
    if (!key) key = e.participant != null ? 'participant' : 'study';
    for (const c of chain) out.set(c.id, key);
  }
  return out;
}

/**
 * A raw table's name as short as its platform label needs: datasim's `Raw_`
 * prefix dropped, and names over 12 characters cut to 11 and a dot.
 *
 * @param {string} name
 * @returns {string}
 */
export function platformLabel(name) {
  const s = String(name);
  const short = s.startsWith('Raw_') && s.length > 4 ? s.slice(4) : s;
  return short.length > 12 ? short.slice(0, 11) + '.' : short;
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
 * About how wide a platform plate is, in map pixels, for a label of `chars`
 * characters: 9 px monospace text at 0.6 em a character on the 2x stage, plus
 * the plate's padding and border.
 *
 * @param {number} chars
 * @returns {number}
 */
export function plateWidth(chars) {
  return chars * 2.7 + 4;
}

/**
 * Lay out one platform per table along the bottom of the map: as wide as fit
 * (at most 32 px, with at least 3 px between), centered. Labels stand in one
 * row when every one fits within the spacing of the platforms, else on two
 * alternating rows (`row` 0 or 1).
 *
 * @param {string[]} names  Table names, in the order to draw them.
 * @param {number} [width=480]
 * @returns {Array<{table: string, label: string, x: number, w: number, cx: number, row: number}>}
 */
export function layoutPlatforms(names, width = MAP.width) {
  const n = names.length;
  if (n === 0) return [];
  const margin = 4;
  const pitch = Math.min(39, (width - 2 * margin) / n);
  const w = Math.max(3, Math.min(32, Math.floor(pitch) - 3));
  const start = (width - pitch * n) / 2;
  const labels = names.map(platformLabel);
  const oneRow = labels.every((l) => plateWidth(l.length) <= pitch - 1);
  return names.map((table, i) => {
    const x = Math.round(start + i * pitch + (pitch - w) / 2);
    return { table, label: labels[i], x, w, cx: x + Math.floor(w / 2), row: oneRow ? 0 : i % 2 };
  });
}

/**
 * Lay out one lamp per site below the site stop: up to three columns of up
 * to 16 lamps, 6 px apart; more sites squeeze the rows closer.
 *
 * @param {Array<{id: string}>} sites  In the study's order.
 * @returns {Array<{id: string, index: number, x: number, y: number, size: number}>}
 */
export function layoutLamps(sites) {
  const n = sites.length;
  if (n === 0) return [];
  const top = 72;
  const room = MAP.depotTop - 12 - top;
  const cols = Math.min(3, Math.ceil(n / 16));
  const rows = Math.ceil(n / cols);
  const pitch = rows <= 16 ? 6 : Math.max(2, Math.floor(room / rows));
  const size = Math.max(1, Math.min(5, pitch - 1));
  return sites.map((s, index) => ({
    id: s.id,
    index,
    x: 3 + (index % cols) * 6,
    y: top + Math.floor(index / cols) * pitch,
    size,
  }));
}

/**
 * A place on the map a dot can be: its position, the x where its way meets
 * the trunk, and the points from the trunk out to it (empty for a stop on
 * the trunk). `area` names the yard or terminus it belongs to, if any.
 *
 * @typedef {{pos: number[], attach: number, spur: number[][], area?: string}} Loc
 */

/**
 * The place of each station, keyed by station.
 * @type {Readonly<Record<string, Loc>>}
 */
export const LOC = Object.freeze(
  Object.fromEntries(
    STATIONS.map((s) => [s.key, Object.freeze({ pos: [s.x, s.y], attach: s.x, spur: s.y === TY ? [] : [[s.x, s.y]] })]),
  ),
);

/**
 * The place of a yard slot: straight up from the trunk.
 *
 * @param {'screening'|'hub'} key
 * @param {number} k  Slot number (past the last slot, the last slot again).
 * @returns {Loc}
 */
export function yardSlot(key, k) {
  const Y = YARDS[key];
  const j = Math.max(0, Math.min(k, Y.cols * Y.rows - 1));
  const sx = Y.x + (j % Y.cols) * 4;
  const sy = Y.y - Math.floor(j / Y.cols) * 4;
  return { pos: [sx, sy], attach: sx, spur: [[sx, sy]], area: key };
}

/**
 * The box a yard is drawn in.
 *
 * @param {'screening'|'hub'} key
 * @returns {{x: number, y: number, w: number, h: number}}
 */
export function yardBox(key) {
  const Y = YARDS[key];
  const top = Y.y - (Y.rows - 1) * 4 - 3;
  return { x: Y.x - 3, y: top, w: Y.cols * 4 + 2, h: Y.y + 3 - top };
}

/**
 * Where a terminus stands: its center, where its line leaves the trunk, and its box.
 *
 * @param {number} b  Index in `TERMINI`.
 * @returns {{outcome: string, cx: number, attach: number, x: number, y: number, w: number, h: number}}
 */
export function terminus(b) {
  const cx = TERM_X[b];
  return { outcome: TERMINI[b], cx, attach: TERM_ATTACH[b], x: cx - 13, y: MAP.termTop + 2, w: 26, h: MAP.termBottom - MAP.termTop - 2 };
}

/**
 * The place of a terminus slot: along the line into the terminus, then down into its slot.
 *
 * @param {number} b  Index in `TERMINI`.
 * @param {number} k  Slot number (past the last slot, the last slot again).
 * @returns {Loc}
 */
export function termSlot(b, k) {
  const t = terminus(b);
  const rows = Math.floor((MAP.termBottom - 3 - (MAP.termTop + 5)) / 4) + 1;
  const j = Math.max(0, Math.min(k, TERM_COLS * rows - 1));
  const sx = t.cx - 10 + (j % TERM_COLS) * 4;
  const sy = MAP.termBottom - 3 - Math.floor(j / TERM_COLS) * 4;
  const tt = MAP.termTop;
  return { pos: [sx, sy], attach: t.attach, spur: [[t.attach, tt], [sx, tt], [sx, sy]], area: TERMINI[b] };
}

/**
 * The points a dot passes going from one place to another along the lines:
 * back out of the first place to the trunk, along the trunk, and into the
 * second. Two places off the same point of the trunk, on the same side, are
 * joined without going back to the trunk.
 *
 * @param {Loc} A
 * @param {Loc} B
 * @returns {number[][]}  Points after A's position, ending at B's.
 */
export function pathBetween(A, B) {
  const pts = [];
  const below = (L) => L.pos[1] > TY;
  if (A.attach === B.attach && A.spur.length && B.spur.length && below(A) === below(B)) {
    for (const p of B.spur) if (below(A) ? p[1] >= A.pos[1] : p[1] <= A.pos[1]) pts.push(p);
    if (!pts.length) pts.push(B.pos);
    return pts.map((p) => p.slice());
  }
  const rs = A.spur.slice().reverse();
  for (let i = 1; i < rs.length; i++) pts.push(rs[i]);
  pts.push([A.attach, TY], [B.attach, TY]);
  for (const p of B.spur) pts.push(p);
  return pts.map((p) => p.slice());
}

/**
 * One lap of the visit loop, from its bottom (the visit station) round to it again.
 *
 * @param {number} [n=32]  Points on the lap.
 * @returns {number[][]}
 */
export function lapPoints(n = 32) {
  const out = [];
  for (let i = 1; i <= n; i++) {
    const a = Math.PI / 2 + (i * 2 * Math.PI) / n;
    out.push([Math.round(RING.x + RING.r * Math.cos(a)), Math.round(RING.y + RING.r * Math.sin(a))]);
  }
  return out;
}

/**
 * Build the world for a study: the layout and the indexes the scene, the
 * tickets and the cards read. Everything comes from the study object.
 *
 * - `stationOf`: event id to station key.
 * - `stations`: per station, its geometry and the sorted days of its events
 *   and rows, the event types it handles and the tables it writes to.
 * - `rowsByDay[d]`: the rows that enter the study on day `d`, as the replay
 *   counts them (the table's `dayColumn` date, else the row's event's day),
 *   each with its table, event, participant and writing station.
 * - `tableRows`: per table, its row indexes sorted by the day they enter, and
 *   per participant the sorted days of their rows.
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

  const stations = new Map();
  for (const s of STATIONS) {
    stations.set(s.key, { ...s, eventDays: [], rowDays: [], types: new Set(), tables: new Set(), totalEvents: 0, totalRows: 0 });
  }
  for (const e of study.events) {
    const st = stations.get(stationOf.get(e.id));
    if (!st) continue;
    st.eventDays.push(e.day);
    st.types.add(e.type);
  }

  const tableNames = tableOrder(Object.keys(study.tables));
  const platforms = layoutPlatforms(tableNames);
  const platformByTable = new Map(platforms.map((p) => [p.table, p]));
  const rowsByDay = Array.from({ length: lastDay + 1 }, () => []);
  const tableRows = new Map();
  const totals = {};
  const eventDay = new Map(study.events.map((e) => [e.id, e.day]));
  for (const name of tableNames) {
    const t = study.tables[name];
    const col = t.columns.indexOf(t.eventIdColumn);
    const dayCol = t.dayColumn != null ? t.columns.indexOf(t.dayColumn) : -1;
    const order = [];
    const byPerson = new Map();
    t.rows.forEach((r, i) => {
      let d;
      if (dayCol >= 0 && r[dayCol] != null) {
        const x = dayOfDate(study, r[dayCol]);
        if (Number.isInteger(x)) d = x;
      }
      if (d === undefined) d = eventDay.get(r[col]);
      if (d === undefined || d > lastDay) return;
      // a row dated before the study starts counts from day 0, as the replay counts it
      if (d < 0) d = 0;
      order.push({ i, d });
      const e = eventsById.get(r[col]);
      const participant = e && e.participant != null ? e.participant : null;
      const stationId = stationOf.get(r[col]) ?? null;
      const station = stations.get(stationId);
      if (station) {
        station.rowDays.push(d);
        station.tables.add(name);
      }
      if (participant != null) {
        if (!byPerson.has(participant)) byPerson.set(participant, []);
        byPerson.get(participant).push(d);
      }
      rowsByDay[d].push({ table: name, row: i, event: r[col], participant, station: stationId });
    });
    order.sort((a, b) => a.d - b.d || a.i - b.i);
    for (const list of byPerson.values()) list.sort((a, b) => a - b);
    tableRows.set(name, { days: order.map((o) => o.d), rows: order.map((o) => o.i), byPerson });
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
  const yardOrder = study.participants.slice().sort((a, b) => a.screenDay - b.screenDay || byId(a, b));
  const termOrder = study.participants
    .slice()
    .sort((a, b) => (a.endDay ?? Infinity) - (b.endDay ?? Infinity) || a.screenDay - b.screenDay || byId(a, b));

  const lamps = layoutLamps(study.sites);
  const termini = TERMINI.map((_, b) => terminus(b));

  // what a point can hit, in the order it is tried (dots are tried first, by the hit test)
  const regions = [];
  for (const l of lamps) regions.push({ kind: 'lamp', id: l.id, x: l.x - 1, y: l.y - 1, w: l.size + 2, h: l.size + 2 });
  for (const s of stations.values()) regions.push({ kind: 'station', id: s.key, x: s.x - 6, y: s.y - 6, w: 13, h: 13 });
  for (const p of platforms) {
    regions.push({ kind: 'platform', id: p.table, x: p.x - 1, y: MAP.conveyor + 2, w: p.w + 2, h: MAP.platformBottom + 3 - MAP.conveyor - 2 });
  }
  for (const t of termini) regions.push({ kind: 'terminus', id: t.outcome, x: t.cx - 14, y: MAP.termTop, w: 29, h: MAP.termBottom - MAP.termTop + 2 });
  for (const key of Object.keys(YARDS)) regions.push({ kind: 'yard', id: key, ...yardBox(key) });
  // the crowd beside the study stop belongs to the study's card
  regions.push({ kind: 'station', id: 'study', x: CROWD.x - 1, y: CROWD.y - 1, w: CROWD.cols * CROWD.pitch + 1, h: CROWD.rows * CROWD.pitch + 1 });

  return {
    study,
    lastDay,
    stations,
    stationOf,
    platforms,
    platformByTable,
    tableRows,
    rowsByDay,
    totals,
    maxTotal,
    lamps,
    termini,
    snapshots,
    snapshotSet: new Set(snapshots),
    yardOrder,
    termOrder,
    regions,
    participantsById,
    eventsById,
  };
}

/**
 * How high a platform's stack stands: by the log of its rows against the
 * largest table, so small tables still show. At least 1 px once it has a row.
 *
 * @param {number} count     Rows on the platform.
 * @param {number} maxTotal  Rows in the largest table over the whole study.
 * @returns {number}  Stack height in pixels.
 */
export function platformLevel(count, maxTotal) {
  if (!(count > 0)) return 0;
  const depth = MAP.platformBottom - MAP.platformTop - 4;
  return Math.max(1, Math.min(depth, Math.round((depth * Math.log(1 + count)) / Math.log(1 + Math.max(1, maxTotal)))));
}

/**
 * Where a participant rests at the end of a day, from their status and the
 * participant record only:
 *
 * - `waiting`: not screened yet (in the crowd, not a dot);
 * - a terminus (`screen-failed`, `completed`, `withdrew`, `died`) from the day
 *   their outcome is final;
 * - `ongoing`: the "on study at the close" terminus, on the study's last day,
 *   for a participant whose outcome is ongoing;
 * - `screening`: the screening yard while screening;
 * - `hub`: the on-study yard while enrolled.
 *
 * @param {{outcome: string}} p   The participant record.
 * @param {string} status         Their status on the day (from the replay).
 * @param {number} day
 * @param {number} lastDay        The study's last day.
 * @returns {'waiting'|'screening'|'hub'|'screen-failed'|'completed'|'withdrew'|'died'|'ongoing'}
 */
export function placeOf(p, status, day, lastDay) {
  if (status === 'waiting') return 'waiting';
  if (TERMINI.includes(status) && status !== 'ongoing') return status;
  if (p.outcome === 'ongoing' && day >= lastDay) return 'ongoing';
  if (status === 'screening') return 'screening';
  return 'hub';
}

/**
 * The place of a person in the scene, as a `Loc` for paths.
 *
 * @param {{place: string, x: number, y: number}} person  From `sceneAt`.
 * @returns {Loc}
 */
export function locOf(person) {
  if (person.place === 'screening' || person.place === 'hub') {
    return { pos: [person.x, person.y], attach: person.x, spur: [[person.x, person.y]], area: person.place };
  }
  const b = TERMINI.indexOf(person.place);
  const t = terminus(b);
  const tt = MAP.termTop;
  return { pos: [person.x, person.y], attach: t.attach, spur: [[t.attach, tt], [person.x, tt], [person.x, person.y]], area: person.place };
}

/**
 * Everything the view shows at rest at the end of a day, in map pixels. It
 * depends only on the world and the replay's state for that day.
 *
 * - People: everyone screened by the day, each in their yard or terminus (see
 *   `placeOf`), in yard slots by screening day and terminus slots by the day
 *   they got there.
 * - Lamps: open or not, per site. Crowd: how many are not yet screened.
 * - Stations: events handled and rows written so far.
 * - Platforms: rows so far, rows in the whole study, the stack height, and the
 *   rows at the latest snapshot (null without one).
 * - Termini and yards: how many dots each holds.
 * - Snapshot: the latest snapshot at or before the day; `fresh` on its own day.
 *
 * @param {ReturnType<typeof buildWorld>} world
 * @param {import('../../core/replay.js').DayState} state  `replay.at(day)`.
 * @returns {object}
 */
export function sceneAt(world, state) {
  const day = state.day;
  const people = new Map();
  const yardFill = { screening: 0, hub: 0 };
  for (const p of world.yardOrder) {
    const status = state.statuses.get(p.id);
    const place = placeOf(p, status, day, world.lastDay);
    if (place !== 'screening' && place !== 'hub') continue;
    const loc = yardSlot(place, yardFill[place]);
    yardFill[place] += 1;
    people.set(p.id, { id: p.id, site: p.site, status, place, x: loc.pos[0], y: loc.pos[1] });
  }
  const termFill = TERMINI.map(() => 0);
  for (const p of world.termOrder) {
    const status = state.statuses.get(p.id);
    const place = placeOf(p, status, day, world.lastDay);
    const b = TERMINI.indexOf(place);
    if (b < 0) continue;
    const loc = termSlot(b, termFill[b]);
    termFill[b] += 1;
    people.set(p.id, { id: p.id, site: p.site, status, place, x: loc.pos[0], y: loc.pos[1] });
  }
  // in study order, so drawing and hit tests do not depend on the order above
  const list = world.study.participants.filter((p) => people.has(p.id)).map((p) => people.get(p.id));

  const lamps = world.lamps.map((l) => ({ id: l.id, open: state.openSites.has(l.id) }));
  const stations = Array.from(world.stations.values()).map((st) => ({
    id: st.key,
    events: countUpTo(st.eventDays, day),
    rows: countUpTo(st.rowDays, day),
  }));
  const platforms = world.platforms.map((pl) => {
    const count = state.counts[pl.table] || 0;
    const index = world.tableRows.get(pl.table);
    const snap = state.snapshot != null && index ? countUpTo(index.days, state.snapshot) : null;
    return { table: pl.table, count, total: state.totals[pl.table] || 0, level: platformLevel(count, world.maxTotal), snap };
  });
  const termini = TERMINI.map((outcome, b) => ({ outcome, count: termFill[b] }));
  let snapshot = null;
  if (world.snapshots.length > 0 && state.snapshot != null) {
    const number = countUpTo(world.snapshots, state.snapshot);
    snapshot = { number, day: state.snapshot, date: dateOf(world.study, state.snapshot), fresh: state.snapshot === day };
  }
  return {
    day,
    date: state.date,
    people: list,
    crowd: state.statusCounts.waiting || 0,
    lamps,
    stations,
    platforms,
    termini,
    yards: { ...yardFill },
    snapshot,
  };
}

/**
 * The rows that enter the study on one day: what the tickets carry when the
 * host steps onto that day.
 *
 * @param {ReturnType<typeof buildWorld>} world
 * @param {number} day
 * @returns {ReadonlyArray<{table: string, row: number, event: string, participant: ?string, station: ?string}>}
 */
export function rowsEntering(world, day) {
  return world.rowsByDay[day] || [];
}

/**
 * The way a row's ticket travels: from its writing station along to the
 * station's drop line, down to the conveyor, along it to its table's
 * platform, and down onto the stack. Where it lands on the platform is a
 * hash of the table and row, so it always lands in the same place.
 *
 * @param {ReturnType<typeof buildWorld>} world
 * @param {{table: string, row: number, station: ?string}} entry  From `rowsEntering`.
 * @param {number} [surface]  The y it lands on (default: the platform's top).
 * @returns {{points: number[][], segs: Array<{a: number[], b: number[], d0: number, d: number}>, len: number}}
 */
export function ticketPath(world, entry, surface = MAP.platformTop + 2) {
  const st = world.stations.get(entry.station) || world.stations.get('study');
  const pl = world.platformByTable.get(entry.table);
  const raw = [[st.x, st.y], [st.drop, st.y], [st.drop, MAP.conveyor]];
  if (pl) {
    const room = Math.max(0, pl.w - 6);
    const lx = pl.x + 3 + Math.floor(hash01(`${entry.table}|${entry.row}`) * (room + 1));
    raw.push([lx, MAP.conveyor], [lx, Math.max(MAP.conveyor + 2, Math.min(MAP.platformBottom - 2, surface))]);
  }
  const pts = [raw[0]];
  for (let i = 1; i < raw.length; i++) {
    const p = pts[pts.length - 1];
    if (raw[i][0] !== p[0] || raw[i][1] !== p[1]) pts.push(raw[i]);
  }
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
 * Where a ticket is after travelling `d` pixels along its path. Before the
 * start it is at the start; past the end, at the end.
 *
 * @param {ReturnType<typeof ticketPath>} path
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
 * The stations a participant's dot visits on one day, in the order of their
 * events, with `lap` after each visit (one lap of the loop). Repeats in a row
 * are dropped.
 *
 * @param {ReturnType<typeof buildWorld>} world
 * @param {string} participantId
 * @param {number} day
 * @returns {string[]}
 */
export function dayStops(world, participantId, day) {
  const out = [];
  for (const e of eventsForParticipant(world.study, participantId)) {
    if (e.day !== day) continue;
    const k = world.stationOf.get(e.id);
    if (!MOVE_STATIONS.has(k)) continue;
    const last = out[out.length - 1];
    if (k === last || (k === 'visit' && last === 'lap')) continue;
    out.push(k);
    if (k === 'visit') out.push('lap');
  }
  return out;
}

/**
 * A followed participant's route so far, as the map lights it: from the site
 * stop through every station their events reached up to the day, in order,
 * and on into their terminus once they rest there.
 *
 * @param {ReturnType<typeof buildWorld>} world
 * @param {object} scene  From `sceneAt`.
 * @param {string} participantId
 * @returns {{stops: string[], lines: number[][][], visits: number}}  The stations passed, the polylines
 *   to light, and how many visits (laps of the loop) so far. Empty before they are screened.
 */
export function routeLines(world, scene, participantId) {
  const person = scene.people.find((p) => p.id === participantId);
  if (!person) return { stops: [], lines: [], visits: 0 };
  const stops = ['site'];
  let visits = 0;
  for (const e of eventsForParticipant(world.study, participantId)) {
    if (e.day > scene.day) break;
    const k = world.stationOf.get(e.id);
    if (!MOVE_STATIONS.has(k)) continue;
    if (k === 'visit') visits += 1;
    if (stops[stops.length - 1] !== k) stops.push(k);
  }
  const lines = [];
  let prev = LOC.site;
  for (const k of stops.slice(1)) {
    lines.push([prev.pos.slice(), ...pathBetween(prev, LOC[k])]);
    prev = LOC[k];
  }
  if (TERMINI.includes(person.place)) lines.push([prev.pos.slice(), ...pathBetween(prev, locOf(person))]);
  return { stops, lines, visits };
}

/**
 * What a point in map pixels hits: the nearest dot within 4 px (by the sum
 * of the x and y distances), else the first region it falls in: a site lamp,
 * a station (or the visit loop), a platform, a terminus or a yard.
 *
 * @param {ReturnType<typeof buildWorld>} world
 * @param {Array<{id: string, x: number, y: number}>} people  Where dots are drawn now.
 * @param {number} x
 * @param {number} y
 * @returns {?{kind: 'person'|'lamp'|'station'|'platform'|'terminus'|'yard', id: string}}
 */
export function hitTest(world, people, x, y) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  let best = null;
  let bestD = 4;
  for (const p of people) {
    const d = Math.abs(p.x - x) + Math.abs(p.y - y);
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  if (best) return { kind: 'person', id: best.id };
  for (const r of world.regions) {
    if (x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) return { kind: r.kind, id: r.id };
  }
  if (Math.abs(Math.hypot(x - RING.x, y - RING.y) - RING.r) <= 3) return { kind: 'station', id: 'visit' };
  return null;
}

/**
 * The `select` a hit sends, or null when it sends none: a dot is a
 * participant, a lamp a site and a platform a table. Stations, yards and
 * termini send nothing.
 *
 * @param {?{kind: string, id: string}} hit
 * @returns {?{kind: 'participant'|'site'|'table', id: string}}
 */
export function selectFor(hit) {
  if (!hit) return null;
  if (hit.kind === 'person') return { kind: 'participant', id: hit.id };
  if (hit.kind === 'lamp') return { kind: 'site', id: hit.id };
  if (hit.kind === 'platform') return { kind: 'table', id: hit.id };
  return null;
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

/**
 * How many of a table's rows by the end of a day belong to one participant.
 *
 * @param {ReturnType<typeof buildWorld>} world
 * @param {string} table
 * @param {?string} participantId
 * @param {number} day
 * @returns {number}
 */
export function rowsOf(world, table, participantId, day) {
  const index = world.tableRows.get(table);
  if (!index || participantId == null) return 0;
  const days = index.byPerson.get(participantId);
  return days ? countUpTo(days, day) : 0;
}
