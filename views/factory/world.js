/*
 * The factory world: the machine's layout, which station handles each event,
 * where everyone rests on a day, the walks people take, the ways cartridges
 * fall, the hit test and the plates. No drawing and no DOM here, so all of it
 * runs and tests without a browser.
 *
 * The factory is seen side-on, like a marble run: a brick hall with a floor
 * people walk along, a mezzanine with the data desk and the manifold pipe,
 * and a basement that holds one glass tank per raw table.
 *
 * Original to study.machine. Ported from an earlier unpublished design sketch
 * of the same project; the sketch's made-up generator, its row values, its
 * workflow notes and its page chrome were left out. Everything here is read
 * from the study object and the replay. `hash01`, `countUpTo` and the station
 * fallback in `stationsOfEvents` are small pure helpers copied from
 * views/subway/world.js (views do not import across folders).
 */

import { TABLES, LANE_ALIASES, statusName } from '../../core/palette.js';
import { dayOfDate, dateOf, eventsForParticipant } from '../../core/study.js';
import { statusOf } from '../../core/replay.js';

/**
 * The hall's fixed lines, in pixel-stage units (480 x 300).
 *
 * - `floor`: the y people walk along. `rail`: the overhead rail. `lift`: the x of the lift shaft.
 * - `mezzTop`, `manifold`: the mezzanine and the pipe that carries cartridges to the tanks.
 * - `baseTop`: where the basement (the database) starts.
 * - `tankTop`, `tankBottom`: the tanks; `labelTop`: the two rows of tank plates under them (name and count).
 * - `binTop`: the top of the disposition bins.
 * @type {Readonly<Record<string, number|ReadonlyArray<number>>>}
 */
export const HALL = Object.freeze({
  width: 480,
  height: 300,
  floor: 148,
  rail: 12,
  lift: 130,
  mezzTop: 156,
  manifold: 189,
  baseTop: 194,
  tankTop: 205,
  tankBottom: 267,
  labelTop: Object.freeze([270, 284]),
  binTop: 24,
});

/**
 * The visit wheel: one ride for each visit. People board at `dock` (the bottom
 * of the ride) and ride at `r + 2` from the hub.
 * @type {Readonly<{x: number, y: number, r: number, dock: number}>}
 */
export const WHEEL = Object.freeze({ x: 214, y: 94, r: 30, dock: 126 });

/**
 * The two places people sit at rest above the floor: `bench` (screened,
 * waiting for the enrollment decision) and `ward` (enrolled, between
 * visits, on the bleachers). `x`, `y` is the top-left of the seats; seats are
 * 4 px apart.
 * @type {Readonly<Record<'bench'|'ward', Readonly<{x: number, y: number, cols: number, rows: number}>>>}
 */
export const AREAS = Object.freeze({
  bench: Object.freeze({ x: 89, y: 121, cols: 3, rows: 7 }),
  ward: Object.freeze({ x: 137, y: 113, cols: 10, rows: 9 }),
});

/**
 * The disposition bins, one per final outcome, in drawing order. `ongoing`
 * is the bin for those still on study on the study's last day.
 * @type {ReadonlyArray<'screen-failed'|'completed'|'withdrew'|'died'|'ongoing'>}
 */
export const BINS = Object.freeze(['screen-failed', 'completed', 'withdrew', 'died', 'ongoing']);

/** Columns of people in a bin. */
const BIN_COLS = 4;

/** Rows of people a bin holds, from the floor up to just under its top. */
const BIN_ROWS = Math.floor((HALL.floor - HALL.binTop - 4) / 4);

/**
 * Where a bin stands: its left edge, width and height, the x where people
 * climb or drop in (`entry`, left of the middle) and the x of its upright
 * plate (`plateX`, right of the middle), so the plate never hides a climber.
 *
 * @param {number} b  Index in `BINS`.
 * @returns {{outcome: string, x: number, y: number, w: number, h: number, entry: number, plateX: number}}
 */
export function binBox(b) {
  const x = 373 + b * 21;
  return { outcome: BINS[b], x, y: HALL.binTop, w: 20, h: HALL.floor - HALL.binTop + 2, entry: x + 5, plateX: x + 15 };
}

/** How many people a bin with no plate holds before they share its top slot (see `binCapacity`). */
export const BIN_CAPACITY = BIN_COLS * BIN_ROWS;

/**
 * How many rows at the bottom of a bin are four across: the rows whose
 * people stand wholly below `clearBelow`, the bottom of the bin's upright
 * plate. Higher rows use only the two left columns, beside the plate.
 *
 * @param {number} clearBelow  The y the plate ends at (the bin's top when it has none).
 * @returns {number}
 */
function wideRows(clearBelow) {
  return Math.max(0, Math.min(BIN_ROWS, Math.ceil((HALL.floor - 4 - clearBelow) / 4)));
}

/**
 * How many people a bin holds before they share its top slot, when its
 * plate ends at `clearBelow`: four across below the plate, two across
 * beside it.
 *
 * @param {number} [clearBelow]  The y the bin's plate ends at. Default: no plate.
 * @returns {number}
 */
export function binCapacity(clearBelow = HALL.binTop) {
  const wide = wideRows(clearBelow);
  return wide * BIN_COLS + (BIN_ROWS - wide) * 2;
}

/**
 * The stations, in drawing order.
 *
 * - `box`: the station's art, `[x, y, w, h]`, which hovering or clicking finds.
 * - `dock`: the x on the floor where people stop at it (null: nobody walks there).
 * - `chute`: where its cartridges start, `[x, y]`; they fall straight down to the manifold.
 * - `label`: where its plate stands, `[x, y, anchor]` (`c` centered on x, `l` starting at x, `r` ending at x).
 *
 * Names are short plain words for the plates; cards say more. Plates stand
 * just above the art they name where there is room.
 * @type {ReadonlyArray<Readonly<{key: string, name: string, box: ReadonlyArray<number>, dock: ?number,
 *   chute: ReadonlyArray<number>, label: ReadonlyArray<number|string>}>>}
 */
export const STATIONS = Object.freeze(
  [
    { key: 'study', name: 'study', box: [6, 18, 38, 24], dock: null, chute: [4, 56], label: [46, 22, 'l'] },
    { key: 'site', name: 'sites', box: [3, 54, 21, 94], dock: null, chute: [4, 60], label: [24, 44, 'c'] },
    { key: 'participant', name: 'participant', box: [36, 133, 18, 17], dock: 45, chute: [45, 150], label: [48, 125, 'c'] },
    { key: 'screening', name: 'screening', box: [56, 112, 32, 38], dock: 70, chute: [72, 150], label: [72, 85, 'c'] },
    { key: 'enrollment', name: 'enrollment', box: [104, 126, 23, 24], dock: 115, chute: [115, 150], label: [126, 99, 'r'] },
    { key: 'visit', name: 'visits', box: [182, 62, 64, 88], dock: WHEEL.x, chute: [204, 150], label: [214, 81, 'c'] },
    // lab rows share the visit chute, as in the sketch, so no pipe crosses the wheel
    { key: 'lab_panel', name: 'labs', box: [200, 40, 32, 20], dock: null, chute: [204, 150], label: [216, 31, 'c'] },
    { key: 'adverse_event', name: 'adverse events', box: [244, 103, 29, 47], dock: 257, chute: [257, 150], label: [262, 77, 'c'] },
    { key: 'conmed', name: 'medications', box: [273, 125, 11, 22], dock: null, chute: [278, 148], label: [283, 108, 'c'] },
    { key: 'deviation', name: 'deviations', box: [286, 118, 22, 32], dock: 295, chute: [295, 150], label: [295, 95, 'c'] },
    { key: 'treatment_end', name: 'treatment end', box: [310, 116, 24, 34], dock: 322, chute: [322, 150], label: [320, 109, 'c'] },
    { key: 'study_end', name: 'study end', box: [339, 106, 29, 44], dock: 352, chute: [350, 150], label: [353, 86, 'c'] },
    { key: 'death', name: 'death', box: [355, 92, 13, 14], dock: 352, chute: [362, 150], label: [351, 98, 'r'] },
    { key: 'data_entry', name: 'data entry', box: [138, 160, 30, 24], dock: null, chute: [152, 184], label: [134, 160, 'r'] },
    { key: 'data_query', name: 'queries', box: [171, 164, 18, 20], dock: null, chute: [180, 184], label: [191, 162, 'l'] },
  ].map((s) => Object.freeze({ ...s, box: Object.freeze(s.box), chute: Object.freeze(s.chute), label: Object.freeze(s.label) })),
);

/** Station by key. */
const STATION = new Map(STATIONS.map((s) => [s.key, s]));

/**
 * Plates for the two rest areas, `[x, y, anchor]`.
 * @type {Readonly<Record<'bench'|'ward', ReadonlyArray<number|string>>>}
 */
export const AREA_LABELS = Object.freeze({ bench: Object.freeze([89, 112, 'l']), ward: Object.freeze([157, 102, 'c']) });

/**
 * The names the area plates show.
 * @type {Readonly<Record<'bench'|'ward', string>>}
 */
export const AREA_NAMES = Object.freeze({ bench: 'waiting', ward: 'between visits' });

/**
 * Where the database caption stands, in the empty right end of the mezzanine.
 * @type {ReadonlyArray<number>}
 */
export const CAPTION = Object.freeze([384, 165]);

/**
 * Which station handles each event type. datasim's own names that the
 * palette's `LANE_ALIASES` knows (`ae`, `entry`, `query`, `datachg`, `pd`,
 * `lab`) are read through it; the rest of datasim's types are listed here.
 * A type not listed (for example `consent`) goes to the station of its
 * parent event.
 *
 * - The study hopper and the site gates: `study`, `site`.
 * - The front desk: `participant`.
 * - The screening booth: `screening`, eligibility (`ie`), `baseline`, and visits before enrollment.
 * - The turnstile: `enrollment` and `randomization`.
 * - The visit wheel: visits from the enrollment day on.
 * - The lab bench: `lab_panel`, lab results and pharmacokinetic samples (`pk`).
 * - The first-aid hut: adverse events. Its pill dispenser: `conmed` and `anticancer`.
 * - The deviations podium: protocol deviations.
 * - The data-entry desk: data entry and data changes. The query stamp: queries.
 * - The pill bottle: `treatment_end`. The arch: `study_end`. The halo over the arch: `death`.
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
  data_change: 'data_entry',
  data_query: 'data_query',
  treatment_end: 'treatment_end',
  study_end: 'study_end',
  death: 'death',
});

/**
 * The stations people walk to. Events at the other stations (labs,
 * medications, data, the study and its sites) send cartridges only.
 * @type {ReadonlySet<string>}
 */
export const MOVE_STATIONS = Object.freeze(
  new Set(['participant', 'screening', 'enrollment', 'visit', 'adverse_event', 'deviation', 'treatment_end', 'study_end', 'death']),
);

/**
 * A number in [0, 1) from a piece of text (FNV-1a with a final mix). Used
 * wherever something should look scattered but always draw the same.
 * Copied from views/subway/world.js.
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
 * Copied from views/subway/world.js.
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
 *   never enrolled, is a screening visit and goes to the screening booth.
 * - A type with no station of its own goes to its parent's station, else to
 *   the front desk (an event of a participant) or the study hopper.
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
 * A raw table's name as short as its tank label needs: datasim's `Raw_`
 * prefix dropped, and names over `max` characters cut to one less and a dot.
 *
 * @param {string} name
 * @param {number} [max=12]  The most characters the label may have (at least 2).
 * @returns {string}
 */
export function tankLabel(name, max = 12) {
  const s = String(name);
  const short = s.startsWith('Raw_') && s.length > 4 ? s.slice(4) : s;
  const m = Math.max(2, Math.floor(max));
  return short.length > m ? short.slice(0, m - 1) + '.' : short;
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
 * About how big a plate is, in hall pixels, for a label of `chars`
 * characters: 9 px monospace text at 0.6 em a character on the 2x stage,
 * plus the plate's padding and border; a tank plate has two lines (name and
 * count). A vertical plate (the bins') turns one line on its side, at a
 * full em a character.
 *
 * @param {number} chars
 * @param {boolean} [vertical=false]
 * @param {number} [lines=1]
 * @returns {{w: number, h: number}}
 */
export function plateSize(chars, vertical = false, lines = 1) {
  if (vertical) return { w: 7, h: chars * 4.5 + 3 };
  return { w: chars * 2.7 + 4, h: 2 + lines * 5 };
}

/**
 * The box a plate covers, from where it stands and its anchor.
 *
 * @param {number} x
 * @param {number} y  The plate's top.
 * @param {string} anchor  `c`, `l` or `r`.
 * @param {number} chars
 * @param {boolean} [vertical=false]
 * @param {number} [lines=1]
 * @returns {{x: number, y: number, w: number, h: number}}
 */
export function plateBox(x, y, anchor, chars, vertical = false, lines = 1) {
  const { w, h } = plateSize(chars, vertical, lines);
  const left = anchor === 'l' ? x : anchor === 'r' ? x - w : x - w / 2;
  return { x: left, y, w, h };
}

/**
 * Spread a row of plates along `[0, width]`: each as near its own center as
 * it can be, kept half a pixel inside the stage and at least 1 px from its
 * neighbors.
 * Pure.
 *
 * @param {Array<{cx: number, w: number}>} items  In order along the row.
 * @param {number} width
 * @returns {?number[]}  The centers, or null when the plates are too wide to fit side by side.
 */
export function spreadRow(items, width) {
  // half a pixel in from each edge, so rounding never takes a plate outside
  const total = items.reduce((n, it) => n + it.w + 1, -1);
  if (total > width - 1) return null;
  const left = items.map((it) => it.cx - it.w / 2);
  let edge = 0.5;
  for (let i = 0; i < items.length; i++) {
    left[i] = Math.max(left[i], edge);
    edge = left[i] + items[i].w + 1;
  }
  edge = width - 0.5;
  for (let i = items.length - 1; i >= 0; i--) {
    left[i] = Math.min(left[i], edge - items[i].w);
    edge = left[i] - 1;
  }
  return left.map((l, i) => l + items[i].w / 2);
}

/**
 * Lay out one tank per table along the basement: as wide as fit (at most
 * 26 px, with at least 4 px between), centered. Labels stand in one row when
 * every one fits within the spacing of the tanks, else on two alternating
 * rows (`row` 0 or 1), cut shorter when the tanks are close. A plate is
 * centered under its tank (`lx`, the x of its middle) unless that would
 * take it past the stage's edge or onto its neighbor, when it moves aside.
 * Plates fit side by side up to about 50 tables (each holds at least five
 * characters, for its count); past that they may overlap.
 *
 * @param {string[]} names  Table names, in the order to draw them.
 * @param {number} [width=480]
 * @returns {Array<{table: string, label: string, x: number, w: number, cx: number, lx: number, row: number}>}
 */
export function layoutTanks(names, width = HALL.width) {
  const n = names.length;
  if (n === 0) return [];
  const margin = 4;
  const pitch = Math.min(33, (width - 2 * margin) / n);
  const w = Math.max(3, Math.min(26, Math.floor(pitch) - 4));
  const start = (width - pitch * n) / 2;
  const geo = names.map((table, i) => {
    const x = Math.round(start + i * pitch + (pitch - w) / 2);
    return { table, x, w, cx: x + Math.floor(w / 2) };
  });
  // a plate holds the label over a count of up to five digits
  const plateW = (label) => plateSize(Math.max(label.length, 5), false, 2).w;
  const place = (labels, rows) => {
    const lx = new Array(n);
    for (let r = 0; r < rows; r++) {
      const idx = geo.map((_, i) => i).filter((i) => i % rows === r);
      const centers = spreadRow(idx.map((i) => ({ cx: geo[i].cx, w: plateW(labels[i]) })), width);
      if (!centers) return null;
      idx.forEach((i, k) => (lx[i] = centers[k]));
    }
    return lx;
  };
  const full = names.map((nm) => tankLabel(nm));
  let labels = full;
  let rows = full.every((l) => plateW(l) <= pitch - 1) ? 1 : 2;
  let lx = place(labels, rows);
  if (!lx) {
    rows = 2;
    // two rows: a plate may take up to two spacings; cut the names until every row fits
    for (let max = 12; max >= 5 && !lx; max--) {
      labels = names.map((nm) => tankLabel(nm, max));
      lx = place(labels, 2);
    }
    if (!lx) lx = geo.map((g) => g.cx);
  }
  return geo.map((g, i) => ({ ...g, label: labels[i], lx: lx[i], row: rows === 1 ? 0 : i % 2 }));
}

/** The most gates one column holds down the left wall (2 px apart). */
const GATE_ROWS = 45;
/** The most columns of gates side by side (each then 1 px wide). */
const GATE_COLS = 7;

/**
 * Lay out one gate per site down the left wall below the hopper, always
 * above the floor: 15 px apart for up to 6 sites, closer for more (10
 * sites: 9 px), down to 2 px. Past 45 sites the gates stand in up to seven
 * narrower columns side by side; past 315 sites, sites share gates in turn.
 * A gate is `h` px tall; people leave it at `exit`. Gates get a number plate
 * while they are in one column at least 8 px apart.
 *
 * @param {Array<{id: string}>} sites  In the study's order.
 * @returns {Array<{id: string, index: number, x: number, y: number, w: number, h: number, exit: number[], numbered: boolean}>}
 */
export function layoutGates(sites) {
  const n = sites.length;
  if (n === 0) return [];
  const top = 57;
  const room = HALL.floor - 1 - top;
  const cols = Math.min(GATE_COLS, Math.ceil(n / GATE_ROWS));
  const slots = Math.min(n, cols * GATE_ROWS);
  const rows = Math.ceil(slots / cols);
  const pitch = Math.max(2, Math.min(15, Math.floor(room / rows)));
  const h = Math.max(1, pitch - 2);
  const left = 6;
  const span = 14;
  const w = cols === 1 ? span : Math.max(1, Math.floor((span + 1) / cols) - 1);
  return sites.map((s, index) => {
    const slot = index % slots;
    const col = Math.floor(slot / rows);
    const y = top + (slot % rows) * pitch;
    const x = left + col * (w + 1);
    return { id: s.id, index, x, y, w, h, exit: [left + span, y + h - 1], numbered: cols === 1 && pitch >= 8 };
  });
}

/**
 * The seat of a slot in a rest area. Benches fill from the bottom row up,
 * the bleachers from the top row down, as in the sketch. A slot past the
 * last is the last again.
 *
 * @param {'bench'|'ward'} area
 * @param {number} k
 * @returns {number[]}  `[x, y]`: where the person stands (their feet).
 */
export function seatOf(area, k) {
  const A = AREAS[area];
  const j = Math.max(0, Math.min(k, A.cols * A.rows - 1));
  const col = j % A.cols;
  const row = Math.floor(j / A.cols);
  const x = A.x + 1 + col * 4;
  const y = area === 'bench' ? A.y + 3 + (A.rows - 1 - row) * 4 : A.y + 3 + row * 4;
  return [x, y];
}

/**
 * The box a rest area is drawn in.
 *
 * @param {'bench'|'ward'} area
 * @returns {{x: number, y: number, w: number, h: number}}
 */
export function areaBox(area) {
  const A = AREAS[area];
  return { x: A.x - 2, y: A.y - 2, w: A.cols * 4 + 3, h: A.rows * 4 + 5 };
}

/**
 * Where the k-th person in a bin rests, filling from the bottom: four to a
 * row below the bin's upright plate, then two to a row in the left columns
 * beside it, so nobody rests under the plate. A slot past the last is the
 * last again.
 *
 * @param {number} b  Index in `BINS`.
 * @param {number} k
 * @param {number} [clearBelow]  The y the bin's plate ends at (from `buildWorld`'s `bins`). Default: no plate.
 * @returns {number[]}  `[x, y]`.
 */
export function binSlot(b, k, clearBelow = HALL.binTop) {
  const box = binBox(b);
  const wide = wideRows(clearBelow);
  const j = Math.max(0, Math.min(k, binCapacity(clearBelow) - 1));
  let row;
  let col;
  if (j < wide * BIN_COLS) {
    row = Math.floor(j / BIN_COLS);
    col = j % BIN_COLS;
  } else {
    row = wide + Math.floor((j - wide * BIN_COLS) / 2);
    col = (j - wide * BIN_COLS) % 2;
  }
  return [box.x + 4 + col * 4, HALL.floor - 1 - row * 4];
}

/**
 * The bin names, for plates and cards: the palette's status names, and a
 * name for the bin of those still on study at the close.
 *
 * @param {string} outcome  One of `BINS`.
 * @param {(status: string) => string} name  The palette's status name.
 * @returns {string}
 */
export function binName(outcome, name) {
  if (outcome === 'ongoing') return 'On study at close';
  return BINS.includes(outcome) ? name(outcome) : String(outcome);
}

/**
 * The box a bin's upright plate covers: its name and room for a count of
 * up to three digits and a space.
 *
 * @param {{plateX: number}} bin  From `binBox`.
 * @param {string} text  The name the plate shows.
 * @returns {{x: number, y: number, w: number, h: number}}
 */
export function binPlateBox(bin, text) {
  return plateBox(bin.plateX, HALL.binTop + 2, 'c', String(text).length + 4, true);
}

/**
 * Where a participant rests at the end of a day, from their status and the
 * participant record only:
 *
 * - `waiting`: not screened yet (a grain in the hopper, not a person);
 * - a bin (`screen-failed`, `completed`, `withdrew`, `died`) from the day
 *   their outcome is final;
 * - `ongoing`: the "on study at close" bin, on the study's last day, for a
 *   participant whose outcome is ongoing;
 * - `bench` while screening; `ward` while enrolled.
 *
 * @param {{outcome: string}} p   The participant record.
 * @param {string} status         Their status on the day (from the replay).
 * @param {number} day
 * @param {number} lastDay        The study's last day.
 * @returns {'waiting'|'bench'|'ward'|'screen-failed'|'completed'|'withdrew'|'died'|'ongoing'}
 */
export function placeOf(p, status, day, lastDay) {
  if (status === 'waiting') return 'waiting';
  if (BINS.includes(status) && status !== 'ongoing') return status;
  if (p.outcome === 'ongoing' && day >= lastDay) return 'ongoing';
  if (status === 'screening') return 'bench';
  return 'ward';
}

/**
 * The days a participant's place can change: screening, enrollment,
 * randomization, the end day and the study's last day.
 */
function changeDays(p, lastDay) {
  const days = [p.screenDay, p.enrollDay, p.randDay, p.endDay, lastDay].filter((d) => Number.isInteger(d) && d >= 0 && d <= lastDay);
  return Array.from(new Set(days)).sort((a, b) => a - b);
}

/**
 * Give each stay in a rest area a seat: stays in order of their first day,
 * each taking the lowest seat free on that day, so a person keeps their seat
 * for the whole stay and nobody shuffles. Pure.
 *
 * @param {Array<{id: string, start: number, end: number}>} stays  `end` is the first day they are gone.
 * @returns {Map<string, number>}  Participant id to seat number.
 */
export function assignSeats(stays) {
  const sorted = stays.slice().sort((a, b) => a.start - b.start || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const out = new Map();
  const taken = []; // seat number -> the day it frees
  for (const s of sorted) {
    let k = 0;
    while (k < taken.length && taken[k] > s.start) k += 1;
    taken[k] = s.end;
    out.set(s.id, k);
  }
  return out;
}

/**
 * Build the world for a study: the layout and the indexes the scene, the
 * walks, the cartridges and the cards read. Everything comes from the study
 * object.
 *
 * - `stationOf`: event id to station key; `stations`: per station, its
 *   geometry, the sorted days of its events and rows, the event types it
 *   handles and the tables it writes to.
 * - `rowsByDay[d]`: the rows that enter the study on day `d`, as the replay
 *   counts them (the table's `dayColumn` date, else the row's event's day),
 *   each with its table, event, participant, writing station and site.
 * - `tableRows`: per table, its row indexes sorted by the day they enter, and
 *   per participant the sorted days of their rows.
 * - `seats`: each participant's bench and ward seat, and their place in their
 *   bin; `serious`: the adverse events a `Raw_AE`-style row marks as serious.
 *
 * - `bins`: each bin's box, the name on its plate and `clearBelow`, the y its
 *   plate ends at, under which people rest four across.
 *
 * @param {object} study  A valid study (the replay checks it).
 * @param {object} [options]
 * @param {(outcome: string) => string} [options.binName]  The name a bin plate shows. Default: the
 *   shared palette's status names.
 * @returns {object}
 */
export function buildWorld(study, options = {}) {
  const nameOfBin = options.binName || ((o) => binName(o, (s) => statusName(s)));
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
  const tanks = layoutTanks(tableNames);
  const tankByTable = new Map(tanks.map((t) => [t.table, t]));
  const rowsByDay = Array.from({ length: lastDay + 1 }, () => []);
  const tableRows = new Map();
  const totals = Object.create(null);
  const eventDay = new Map(study.events.map((e) => [e.id, e.day]));
  const serious = new Set();
  for (const name of tableNames) {
    const t = study.tables[name];
    const col = t.columns.indexOf(t.eventIdColumn);
    const dayCol = t.dayColumn != null ? t.columns.indexOf(t.dayColumn) : -1;
    // a column that marks an adverse event as serious, by datasim's name for it
    const serCol = t.columns.findIndex((c) => /^(?:aeser|serious)$/i.test(c));
    const order = [];
    const byPerson = new Map();
    t.rows.forEach((r, i) => {
      if (serCol >= 0 && /^(?:y|yes|true)$/i.test(String(r[serCol]))) serious.add(r[col]);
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
      const site = e && e.site != null ? e.site : null;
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
      rowsByDay[d].push({ table: name, row: i, event: r[col], participant, station: stationId, site });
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

  // where each participant rests: the stays in each area, and the order they reach their bin
  const benchStays = [];
  const wardStays = [];
  const binArrivals = BINS.map(() => []);
  for (const p of study.participants) {
    const days = changeDays(p, lastDay);
    const places = days.map((d) => placeOf(p, statusOf(p, d), d, lastDay));
    for (const [area, list] of [['bench', benchStays], ['ward', wardStays]]) {
      const i = places.indexOf(area);
      if (i < 0) continue;
      let j = i + 1;
      while (j < places.length && places[j] === area) j += 1;
      list.push({ id: p.id, start: days[i], end: j < days.length ? days[j] : lastDay + 1 });
    }
    const k = places.findIndex((pl) => BINS.includes(pl));
    if (k >= 0) binArrivals[BINS.indexOf(places[k])].push({ id: p.id, day: days[k], screenDay: p.screenDay });
  }
  const benchSeat = assignSeats(benchStays);
  const wardSeat = assignSeats(wardStays);
  const binSeat = new Map();
  for (const list of binArrivals) {
    list.sort((a, b) => a.day - b.day || a.screenDay - b.screenDay || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    list.forEach((x, k) => binSeat.set(x.id, k));
  }
  const peak = (stays) => {
    let most = 0;
    for (const s of stays) most = Math.max(most, stays.filter((o) => o.start <= s.start && o.end > s.start).length);
    return most;
  };

  const gates = layoutGates(study.sites);
  const gateBySite = new Map(gates.map((g) => [g.id, g]));
  const bins = BINS.map((outcome, b) => {
    const box = binBox(b);
    const plate = nameOfBin(outcome);
    const pb = binPlateBox(box, plate);
    return { ...box, plate, clearBelow: pb.y + pb.h };
  });

  // what a point can hit, in the order it is tried (people are tried first, by the hit test)
  const regions = [];
  for (const k of ['lab_panel', 'conmed', 'death']) {
    const s = STATION.get(k);
    regions.push({ kind: 'station', id: k, x: s.box[0], y: s.box[1], w: s.box[2], h: s.box[3] });
  }
  for (const g of gates) regions.push({ kind: 'gate', id: g.id, x: g.x, y: g.y, w: g.w, h: Math.max(2, g.h) });
  for (const s of STATIONS) {
    if (['lab_panel', 'conmed', 'death'].includes(s.key)) continue;
    regions.push({ kind: 'station', id: s.key, x: s.box[0], y: s.box[1], w: s.box[2], h: s.box[3] });
  }
  for (const t of tanks) {
    regions.push({ kind: 'tank', id: t.table, x: t.x - 2, y: HALL.tankTop - 4, w: t.w + 4, h: HALL.height - HALL.tankTop + 4 });
  }
  for (const b of bins) regions.push({ kind: 'bin', id: b.outcome, x: b.x, y: b.y, w: b.w, h: b.h });
  for (const key of Object.keys(AREAS)) regions.push({ kind: 'area', id: key, ...areaBox(key) });

  return {
    study,
    lastDay,
    stations,
    stationOf,
    tanks,
    tankByTable,
    tableRows,
    rowsByDay,
    totals,
    maxTotal,
    gates,
    gateBySite,
    bins,
    seats: { bench: benchSeat, ward: wardSeat, bin: binSeat },
    peaks: { bench: peak(benchStays), ward: peak(wardStays), bins: binArrivals.map((l) => l.length) },
    serious,
    snapshots,
    snapshotSet: new Set(snapshots),
    regions,
    participantsById,
    eventsById,
  };
}

/**
 * How high a tank fills: by the log of its rows against the largest table,
 * as in the sketch, so small tables still show. At least 1 px once it has a row.
 *
 * @param {number} count     Rows in the tank.
 * @param {number} maxTotal  Rows in the largest table over the whole study.
 * @returns {number}  Fill height in pixels.
 */
export function tankLevel(count, maxTotal) {
  if (!(count > 0)) return 0;
  const depth = HALL.tankBottom - HALL.tankTop - 4;
  return Math.max(1, Math.min(depth, Math.round((depth * Math.log(1 + count)) / Math.log(1 + Math.max(1, maxTotal)))));
}

/**
 * Where one participant rests at the end of a day, or null while they wait
 * in the hopper: their place (see `placeOf`) and the spot they stand on.
 *
 * @param {ReturnType<typeof buildWorld>} world
 * @param {object} p        The participant record.
 * @param {string} status   Their status on the day.
 * @param {number} day
 * @returns {?{id: string, site: string, status: string, place: string, x: number, y: number}}
 */
export function restOf(world, p, status, day) {
  const place = placeOf(p, status, day, world.lastDay);
  if (place === 'waiting') return null;
  let pos;
  if (place === 'bench' || place === 'ward') pos = seatOf(place, world.seats[place].get(p.id) ?? 0);
  else {
    const b = BINS.indexOf(place);
    pos = binSlot(b, world.seats.bin.get(p.id) ?? 0, world.bins[b].clearBelow);
  }
  return { id: p.id, site: p.site, status, place, x: pos[0], y: pos[1] };
}

/**
 * Everything the view shows at rest at the end of a day, in hall pixels. It
 * depends only on the world and the replay's state for that day.
 *
 * - People: everyone screened by the day, on their seat or in their bin.
 * - Hopper: how many are not yet screened. Gates: open or not, per site.
 * - Stations: events handled and rows written so far.
 * - Tanks: rows so far, rows in the whole study, the fill height, and the
 *   rows at the latest snapshot (null without one).
 * - Bins and areas: how many each holds.
 * - Snapshot: the latest snapshot at or before the day; `fresh` on its own day.
 *
 * @param {ReturnType<typeof buildWorld>} world
 * @param {import('../../core/replay.js').DayState} state  `replay.at(day)`.
 * @returns {object}
 */
export function sceneAt(world, state) {
  const day = state.day;
  const people = [];
  const binCounts = BINS.map(() => 0);
  const areas = Object.assign(Object.create(null), { bench: 0, ward: 0 });
  for (const p of world.study.participants) {
    const r = restOf(world, p, state.statuses.get(p.id), day);
    if (!r) continue;
    people.push(r);
    if (r.place === 'bench' || r.place === 'ward') areas[r.place] += 1;
    else binCounts[BINS.indexOf(r.place)] += 1;
  }
  const gates = world.gates.map((g) => ({ id: g.id, open: state.openSites.has(g.id) }));
  const stations = Array.from(world.stations.values()).map((st) => ({
    id: st.key,
    events: countUpTo(st.eventDays, day),
    rows: countUpTo(st.rowDays, day),
  }));
  const tanks = world.tanks.map((tk) => {
    const count = state.counts[tk.table] || 0;
    const index = world.tableRows.get(tk.table);
    const snap = state.snapshot != null && index ? countUpTo(index.days, state.snapshot) : null;
    return { table: tk.table, count, total: state.totals[tk.table] || 0, level: tankLevel(count, world.maxTotal), snap };
  });
  let snapshot = null;
  if (world.snapshots.length > 0 && state.snapshot != null) {
    const number = countUpTo(world.snapshots, state.snapshot);
    snapshot = { number, day: state.snapshot, date: dateOf(world.study, state.snapshot), fresh: state.snapshot === day };
  }
  return {
    day,
    date: state.date,
    people,
    hopper: state.statusCounts.waiting || 0,
    gates,
    stations,
    tanks,
    bins: BINS.map((outcome, b) => ({ outcome, count: binCounts[b] })),
    areas,
    snapshot,
  };
}

/**
 * The rows that enter the study on one day: what the cartridges carry when
 * the host steps onto that day.
 *
 * @param {ReturnType<typeof buildWorld>} world
 * @param {number} day
 * @returns {ReadonlyArray<{table: string, row: number, event: string, participant: ?string, station: ?string, site: ?string}>}
 */
export function rowsEntering(world, day) {
  return world.rowsByDay[day] || [];
}

/**
 * Where a row's cartridge starts: its station's chute, or, for a row of a
 * site event, beside that site's gate.
 *
 * @param {ReturnType<typeof buildWorld>} world
 * @param {{station: ?string, site?: ?string}} entry
 * @returns {number[]}  `[x, y]`.
 */
export function chuteStart(world, entry) {
  if (entry.station === 'site' && entry.site != null && world.gateBySite.has(entry.site)) {
    const g = world.gateBySite.get(entry.site);
    return [STATION.get('site').chute[0], g.y + Math.floor(g.h / 2)];
  }
  const s = STATION.get(entry.station) || STATION.get('study');
  return s.chute.slice();
}

/**
 * The way a row's cartridge travels, as in the sketch: straight down its
 * station's chute to the manifold, along the manifold to its table's feed
 * pipe, and down into the tank onto the level it lands on.
 *
 * @param {ReturnType<typeof buildWorld>} world
 * @param {{table: string, station: ?string, site?: ?string}} entry  From `rowsEntering`.
 * @param {number} [surface]  The y it lands on (default: the tank's floor).
 * @returns {{points: number[][], segs: Array<{a: number[], b: number[], d0: number, d: number}>, len: number}}
 */
export function cartPath(world, entry, surface = HALL.tankBottom - 1) {
  const [x0, y0] = chuteStart(world, entry);
  const tank = world.tankByTable.get(entry.table);
  const raw = [[x0, y0], [x0, HALL.manifold]];
  if (tank) raw.push([tank.cx, HALL.manifold], [tank.cx, Math.max(HALL.tankTop + 1, Math.min(HALL.tankBottom - 1, surface))]);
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
 * Where a cartridge is after traveling `d` pixels along its path. Before the
 * start it is at the start; past the end, at the end.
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
 * The stations a participant walks to on one day, in the order of their
 * events, with `lap` after each visit (one ride of the wheel). Repeats in a
 * row are dropped.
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
 * One ride of the wheel, from its bottom (the boarding dock) round to it
 * again. The point at the top is marked `top`, where the lab bench lights.
 * Ride points carry `ride: true`: the wheel carries people faster than they walk.
 *
 * @param {number} [n=32]  Points on the ride.
 * @returns {Array<{x: number, y: number, ride: boolean, top?: boolean}>}
 */
export function lapPoints(n = 32) {
  const out = [];
  const r = WHEEL.r + 2;
  for (let i = 1; i <= n; i++) {
    const a = Math.PI / 2 + (i * 2 * Math.PI) / n;
    const p = { x: Math.round(WHEEL.x + r * Math.cos(a)), y: Math.round(WHEEL.y + r * Math.sin(a)), ride: true };
    if (i === n / 2) p.top = true;
    out.push(p);
  }
  return out;
}

/**
 * The points a person walks through on one day, after the point they start
 * from: down off their seat to the floor, to each station of the day (a
 * point marked `flash` with the station's key, where it lights as they
 * arrive), and on to where they rest. A newcomer starts at their site's gate
 * and comes down its ramp. Screen failures ride the lift and the overhead
 * rail to their bin; everyone else walks to their bin and climbs in. The
 * last point into a bin is marked `drop`: they fall to their place. Someone
 * already in a bin does not move.
 *
 * @param {?{place: string, x: number, y: number}} from  Where they rested before, or null for a newcomer.
 * @param {string[]} stops  From `dayStops`.
 * @param {{place: string, x: number, y: number}} to     Where they rest after.
 * @returns {Array<{x: number, y: number, flash?: string, ride?: boolean, top?: boolean, drop?: boolean}>}
 */
export function walkPoints(from, stops, to) {
  if (from && BINS.includes(from.place)) return [];
  const FY = HALL.floor;
  const pts = [];
  const add = (x, y, extra) => pts.push({ x, y, ...extra });
  if (!from) add(38, FY);
  else if (from.place === 'bench' || from.place === 'ward') {
    if (stops.length === 0 && from.place === to.place && from.x === to.x && from.y === to.y) return [];
    add(from.x, FY);
  }
  for (const k of stops) {
    if (k === 'lap') {
      for (const p of lapPoints()) pts.push(p);
      add(WHEEL.x, FY);
      continue;
    }
    if (k === 'visit') {
      add(WHEEL.x, FY);
      add(WHEEL.x, WHEEL.dock, { flash: 'visit' });
      continue;
    }
    const s = STATION.get(k);
    if (s && s.dock != null) add(s.dock, FY, { flash: k });
  }
  if (to.place === 'bench' || to.place === 'ward') {
    add(to.x, FY);
    add(to.x, to.y);
  } else if (to.place === 'screen-failed') {
    const b = binBox(BINS.indexOf('screen-failed'));
    add(HALL.lift, FY);
    add(HALL.lift, HALL.rail);
    add(b.entry, HALL.rail);
    add(b.entry, HALL.binTop + 2);
    add(to.x, to.y, { drop: true });
  } else {
    const b = binBox(BINS.indexOf(to.place));
    add(b.entry, FY);
    add(b.entry, HALL.binTop - 2);
    add(to.x, to.y, { drop: true });
  }
  // drop points that repeat the one before, keeping any station they mark
  const out = [];
  for (const p of pts) {
    const q = out[out.length - 1];
    if (q && q.x === p.x && q.y === p.y && !p.ride) {
      if (p.flash) out.push({ x: p.x, y: p.y, flash: p.flash });
      continue;
    }
    out.push(p);
  }
  return out;
}

/**
 * Where a newcomer appears: the foot of their site's gate.
 *
 * @param {ReturnType<typeof buildWorld>} world
 * @param {{site: string}} p
 * @returns {number[]}  `[x, y]`.
 */
export function gateExit(world, p) {
  const g = world.gateBySite.get(p.site);
  return g ? g.exit.slice() : [20, HALL.floor - 1];
}

/**
 * The walk a participant takes on one day, from the start point: the
 * polyline the view animates on a step and draws as the trail of a
 * followed participant. Empty when they do not move that day.
 *
 * @param {ReturnType<typeof buildWorld>} world
 * @param {string} participantId
 * @param {number} day
 * @returns {Array<{x: number, y: number, flash?: string, ride?: boolean, top?: boolean}>}
 *   The first point is where they start.
 */
export function dayWalk(world, participantId, day) {
  const p = world.participantsById.get(participantId);
  if (!p || day < 0 || day > world.lastDay) return [];
  const to = restOf(world, p, statusOf(p, day), day);
  if (!to) return [];
  const from = day > 0 ? restOf(world, p, statusOf(p, day - 1), day - 1) : null;
  const pts = walkPoints(from, dayStops(world, participantId, day), to);
  if (pts.length === 0) return [];
  const start = from ? { x: from.x, y: from.y } : (([x, y]) => ({ x, y }))(gateExit(world, p));
  return [start, ...pts];
}

/**
 * A followed participant's trail: their latest walk up to the day (the day
 * they walk, or the last day before it that they did). Empty before they
 * are screened.
 *
 * @param {ReturnType<typeof buildWorld>} world
 * @param {string} participantId
 * @param {number} day
 * @returns {{day: ?number, points: Array<{x: number, y: number}>}}
 */
export function trailOf(world, participantId, day) {
  const p = world.participantsById.get(participantId);
  if (!p) return { day: null, points: [] };
  const days = new Set(changeDays(p, world.lastDay));
  for (const e of eventsForParticipant(world.study, participantId)) if (MOVE_STATIONS.has(world.stationOf.get(e.id))) days.add(e.day);
  const sorted = Array.from(days).filter((d) => d <= day).sort((a, b) => b - a);
  for (const d of sorted) {
    const pts = dayWalk(world, participantId, d);
    if (pts.length > 0) return { day: d, points: pts.map(({ x, y }) => ({ x, y })) };
  }
  return { day: null, points: [] };
}

/**
 * What a point in hall pixels hits: the nearest person within 5 px (by the
 * sum of the x and y distances, measured to their middle), else the first
 * region it falls in: the lab bench, the pill dispenser, the halo, a gate, a
 * station, a tank, a bin or a rest area.
 *
 * @param {ReturnType<typeof buildWorld>} world
 * @param {Array<{id: string, x: number, y: number}>} people  Where people are drawn now (their feet).
 * @param {number} x
 * @param {number} y
 * @returns {?{kind: 'person'|'gate'|'station'|'tank'|'bin'|'area', id: string}}
 */
export function hitTest(world, people, x, y) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  let best = null;
  let bestD = 5;
  for (const p of people) {
    const d = Math.abs(p.x - x) + Math.abs(p.y - 2 - y);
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

/**
 * The `select` a hit sends, or null when it sends none: a person is a
 * participant and a tank a table. Gates, stations, bins and areas send
 * nothing; they show cards.
 *
 * @param {?{kind: string, id: string}} hit
 * @returns {?{kind: 'participant'|'table', id: string}}
 */
export function selectFor(hit) {
  if (!hit) return null;
  if (hit.kind === 'person') return { kind: 'participant', id: hit.id };
  if (hit.kind === 'tank') return { kind: 'table', id: hit.id };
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

/**
 * The plates the view puts over the canvas, with the box each covers (an
 * estimate, for the layout tests): station and area plates, one plate per
 * tank under it (its name over its count, room for five digits) and one
 * upright plate per bin. Gate numbers are left out: they sit in the gap
 * beside their gate.
 *
 * @param {ReturnType<typeof buildWorld>} world
 * @param {(outcome: string) => string} [nameOf]  The name a bin plate shows. Default: the world's.
 * @returns {Array<{kind: string, id: string, text: string, x: number, y: number, anchor: string,
 *   vertical: boolean, box: {x: number, y: number, w: number, h: number}}>}
 */
export function platesOf(world, nameOf) {
  const out = [];
  const add = (kind, id, text, x, y, anchor, vertical = false, extra = 0, lines = 1) =>
    out.push({ kind, id, text, x, y, anchor, vertical, box: plateBox(x, y, anchor, Math.max(text.length + extra, lines > 1 ? 5 : 0), vertical, lines) });
  for (const s of STATIONS) add('station', s.key, s.name, s.label[0], s.label[1], s.label[2]);
  // area plates show their count beside the name: room for three digits and a space
  for (const key of Object.keys(AREAS)) add('area', key, AREA_NAMES[key], AREA_LABELS[key][0], AREA_LABELS[key][1], AREA_LABELS[key][2], false, 4);
  for (const t of world.tanks) add('tank', t.table, t.label, t.lx ?? t.cx, HALL.labelTop[t.row], 'c', false, 0, 2);
  for (const b of world.bins) add('bin', b.outcome, nameOf ? nameOf(b.outcome) : b.plate, b.plateX, HALL.binTop + 2, 'c', true, 4);
  return out;
}
