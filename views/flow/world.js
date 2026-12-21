/*
 * The flow chart's world: its layout on the 960 x 600 stage, which node each
 * event counts at and writes from, the scene for a day, the paths circles and
 * marks take, and a followed participant's route. No drawing and no DOM here,
 * so all of it runs and tests without a browser.
 *
 * Original to study.machine. Ported from an earlier unpublished design sketch
 * of the same project; the sketch's made-up study, row values, workflow
 * notes and page chrome were left out. Everything here is read from the study
 * object and the replay.
 */

import { TABLES, LANE_ALIASES } from '../../core/palette.js';
import { statusOf } from '../../core/replay.js';
import { dayOfDate, dateOf, eventsForParticipant } from '../../core/study.js';

/**
 * The figure's size: the vector stage's units.
 * @type {Readonly<{width: number, height: number}>}
 */
export const FIG = Object.freeze({ width: 960, height: 600 });

/**
 * The fixed lines of the layout, in stage units, top to bottom.
 *
 * - `title`: the participants' heading; `gridTop`: the highest a circle may sit.
 * - `spine`: the track the places sit on; `placeCount`, `placeName`: the labels under it.
 * - `bracket`, `visitsLabel`, `visitsAnchor`: the bracket under the visit columns.
 * - `passLabel`, `node`, `nodeCount`, `nodeName`, `nodeAnchor`: the row of pass-through nodes.
 * - `barLabel`, `barTop`, `barBase`, `barCount`, `barMine`, `barName`: the table bars;
 *   `barNameStep`: how far the second row of bar names sits below the first.
 * - `stripTitle`, `stripTop`, `stripBottom`, `stripTicks`: the cumulative strip.
 * - `spineX0`, `spineX1`: where the first and the last place may stand.
 * - `trackEnd`: where the track turns up into the disposition block.
 * - `dispX0`, `dispX1`, `dispTop`, `dispBottom`: the disposition block.
 * @type {Readonly<Record<string, number>>}
 */
export const LAYOUT = Object.freeze({
  title: 14,
  gridTop: 26,
  spine: 120,
  placeCount: 134,
  placeName: 147,
  bracket: 170,
  visitsLabel: 182,
  visitsAnchor: 186,
  passLabel: 204,
  node: 218,
  nodeCount: 236,
  nodeName: 249,
  nodeAnchor: 255,
  barLabel: 332,
  barTop: 346,
  barBase: 436,
  barCount: 449,
  barMine: 461,
  barName: 473,
  barNameStep: 13,
  stripTitle: 500,
  stripTop: 508,
  stripBottom: 556,
  stripTicks: 570,
  stripX0: 136,
  stripX1: 948,
  spineX0: 40,
  spineX1: 690,
  trackEnd: 716,
  dispX0: 724,
  dispX1: 952,
  dispTop: 6,
  dispBottom: 198,
});

/**
 * Label sizes, in stage units: section headings, names and counts, small
 * notes and bar counts, and the table names under the bars.
 * @type {Readonly<{heading: number, name: number, small: number, bar: number}>}
 */
export const TEXT = Object.freeze({ heading: 12, name: 11, small: 10, bar: 9.5 });

/** Line spacing of a two-line place name, in stage units. */
const NAME_LINE = 12;

/**
 * The share of a visit column's visits one name from the data must cover
 * for the column to take that name.
 * @type {number}
 */
export const VISIT_NAME_SHARE = 0.9;

/**
 * The most visit columns on the spine. A participant's visits past the last
 * column rest in the last column, which is then labeled "Visit N+".
 * @type {number}
 */
export const MAX_VISIT_COLUMNS = 8;

/**
 * The disposition blocks, one per final outcome, top to bottom. `ongoing` is
 * the block for participants still on study on the study's last day.
 * @type {ReadonlyArray<'screen-failed'|'completed'|'withdrew'|'died'|'ongoing'>}
 */
export const OUTCOME_BLOCKS = Object.freeze(['screen-failed', 'completed', 'withdrew', 'died', 'ongoing']);

/**
 * The pass-through nodes, left to right: participants do not rest at them;
 * they count events and are where rows of their kinds start for the tables.
 * `counts` lists the event types counted at a node (datasim's names and the
 * palette's lane names); other types that write from a node are in
 * `TYPE_NODE`.
 * @type {ReadonlyArray<Readonly<{key: string, name: string, counts: ReadonlyArray<string>}>>}
 */
export const PASS_NODES = Object.freeze(
  [
    { key: 'setup', name: 'Study set-up', counts: ['study', 'site'] },
    { key: 'lab', name: 'Labs', counts: ['lab_panel', 'pk'] },
    { key: 'ae', name: 'Adverse events', counts: ['adverse_event', 'ae'] },
    { key: 'pd', name: 'Deviations', counts: ['deviation', 'pd'] },
    { key: 'entry', name: 'Data entry', counts: ['data_entry', 'entry'] },
    { key: 'change', name: 'Data changes', counts: ['data_change', 'datachg'] },
    { key: 'query', name: 'Queries', counts: ['data_query', 'query'] },
    { key: 'tend', name: 'Treatment end', counts: ['treatment_end'] },
    { key: 'send', name: 'Study end', counts: ['study_end'] },
    { key: 'death', name: 'Death', counts: ['death'] },
  ].map((n) => Object.freeze({ ...n, counts: Object.freeze(n.counts) })),
);

/**
 * Which node each event type writes its rows from and, for a participant,
 * which node their path passes. Keys are datasim's event types and the
 * palette's lane names; every key of the palette's `LANE_ALIASES` is listed,
 * at the node of the lane it names. A visit before the participant's
 * enrollment day (or by someone never enrolled) is a screening visit and
 * writes from screening. A type not listed (datasim's `consent`) writes from
 * its parent event's node.
 *
 * - `screening` (a place): the participant record, screening, eligibility (`ie`), baseline.
 * - `enrollment` (a place): the enrollment decision and randomization.
 * - `visits` (the visit columns): visits after enrollment.
 * - `setup`: the study and its sites.
 * - `lab`: lab panels, lab results and pharmacokinetic samples (`pk`).
 * - `ae`: adverse events, and the medications recorded for them (`conmed`, `anticancer`).
 * - `pd`, `entry`, `change`, `query`, `tend`, `send`, `death`: one kind each.
 * @type {Readonly<Record<string, string>>}
 */
export const TYPE_NODE = Object.freeze({
  study: 'setup',
  site: 'setup',
  participant: 'screening',
  screening: 'screening',
  ie: 'screening',
  baseline: 'screening',
  enrollment: 'enrollment',
  randomization: 'enrollment',
  visit: 'visits',
  lab_panel: 'lab',
  lab: 'lab',
  pk: 'lab',
  adverse_event: 'ae',
  ae: 'ae',
  conmed: 'ae',
  anticancer: 'ae',
  deviation: 'pd',
  pd: 'pd',
  data_entry: 'entry',
  entry: 'entry',
  data_change: 'change',
  datachg: 'change',
  data_query: 'query',
  query: 'query',
  treatment_end: 'tend',
  study_end: 'send',
  death: 'death',
});

/**
 * The nodes whose events send a faded copy of the participant's circle down
 * to the node when the host steps forward: the clinical ones, not the study
 * set-up or the data nodes, whose events come in hundreds.
 * @type {ReadonlySet<string>}
 */
export const GHOST_NODES = Object.freeze(new Set(['lab', 'ae', 'pd', 'tend', 'send', 'death']));

/**
 * The nodes a followed participant's route draws a dashed spur to: the ones
 * on the way out of the study. Every other node their events reached gets a
 * ring only.
 * @type {ReadonlySet<string>}
 */
export const SPUR_NODES = Object.freeze(new Set(['tend', 'send', 'death']));

/**
 * The hover and click card's size and spacing on the stage, in pixels (the
 * card sits in the stage's 960 x 600 box): its widest, the gap it keeps from
 * what it describes, and the margin it keeps from the stage's edges.
 * @type {Readonly<{width: number, gap: number, margin: number}>}
 */
export const CARD = Object.freeze({ width: 340, gap: 6, margin: 8 });

/**
 * Columns a visit table may name each visit by. The first one a visit's rows
 * have gives the names a visit column's card lists, as the data has them.
 * @type {ReadonlyArray<string>}
 */
export const VISIT_NAME_COLUMNS = Object.freeze(['foldername', 'instancename', 'visnam', 'visitname']);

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
 * A whole number with thousands separated by commas, the same on every machine.
 *
 * @param {number} n
 * @returns {string}
 */
export function fmt(n) {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/**
 * The node of an event type alone, or null when the type has none of its
 * own: the type itself, else its palette alias.
 *
 * @param {string} type
 * @returns {?string}
 */
export function nodeForType(type) {
  if (Object.hasOwn(TYPE_NODE, type)) return TYPE_NODE[type];
  if (Object.hasOwn(LANE_ALIASES, type) && Object.hasOwn(TYPE_NODE, LANE_ALIASES[type])) return TYPE_NODE[LANE_ALIASES[type]];
  return null;
}

/**
 * The pass-through node an event type is counted at, or null.
 *
 * @param {string} type
 * @returns {?string}
 */
export function countedAt(type) {
  for (const n of PASS_NODES) if (n.counts.includes(type)) return n.key;
  return null;
}

/**
 * Which node each event writes from (see `TYPE_NODE`). A type with no node
 * of its own goes to its parent's node, else to screening (an event of a
 * participant) or the study set-up.
 *
 * @param {object} study  A valid study.
 * @returns {Map<string, string>}  Event id to node key.
 */
export function nodesOfEvents(study) {
  const byId = new Map(study.events.map((e) => [e.id, e]));
  const people = new Map(study.participants.map((p) => [p.id, p]));
  const out = new Map();
  const own = (e) => {
    const k = nodeForType(e.type);
    if (k !== 'visits') return k;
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
    if (!key) key = e.participant != null ? 'screening' : 'setup';
    for (const c of chain) out.set(c.id, key);
  }
  return out;
}

/**
 * Each participant's visits after enrollment, in their own order (by day,
 * then by the study's event order): the visit columns come from these.
 *
 * @param {object} study  A valid study.
 * @returns {Map<string, Array<{id: string, day: number}>>}  Participant id to their visits (only those with any).
 */
export function visitsAfterEnrollment(study) {
  const out = new Map();
  for (const p of study.participants) {
    if (p.enrollDay == null) continue;
    const list = [];
    for (const e of eventsForParticipant(study, p.id)) {
      if (e.type === 'visit' && e.day >= p.enrollDay) list.push({ id: e.id, day: e.day });
    }
    if (list.length) out.set(p.id, list);
  }
  return out;
}

/**
 * A raw table's name as short as its bar label needs: datasim's `Raw_`
 * prefix dropped, and a name longer than `most` characters cut to one less
 * and a dot. Below 2 characters of room there is no label at all.
 *
 * @param {string} name
 * @param {number} [most=11]  The most characters the label may have.
 * @returns {string}
 */
export function barLabel(name, most = 11) {
  const s = String(name);
  const short = s.startsWith('Raw_') && s.length > 4 ? s.slice(4) : s;
  if (most < 2) return '';
  return short.length > most ? short.slice(0, most - 1) + '.' : short;
}

/**
 * A name on at most two lines of at most `most` characters each, broken
 * between words; what does not fit is cut with a dot.
 *
 * @param {string} text
 * @param {number} most  Characters a line.
 * @returns {string[]}  One or two lines.
 */
export function nameLines(text, most) {
  const cut = (t) => (t.length > most ? t.slice(0, Math.max(1, most - 1)) + '.' : t);
  const words = String(text).trim().split(/\s+/);
  const lines = [];
  for (const w of words) {
    const last = lines.length ? lines[lines.length - 1] : null;
    if (last !== null && (last + ' ' + w).length <= most) lines[lines.length - 1] = last + ' ' + w;
    else if (lines.length < 2) lines.push(w);
    else lines[1] = lines[1] + ' ' + w;
  }
  return lines.map(cut);
}

/**
 * The name a visit column goes by: the data's own name for its visits when
 * one name covers at least `VISIT_NAME_SHARE` of them and is not simply
 * "Visit k", else "Visit k" ("Visit k+" for a last column that holds later
 * visits too).
 *
 * @param {number} k  The column, from 1.
 * @param {?Map<string, number>} names  The data's names for the column's visits, with counts.
 * @param {boolean} more  True when the column also holds visits past it.
 * @returns {string}
 */
export function visitColumnName(k, names, more) {
  if (more) return `Visit ${k}+`;
  let top = null;
  let most = 0;
  let all = 0;
  for (const [n, c] of names || []) {
    all += c;
    if (c > most) {
      most = c;
      top = n;
    }
  }
  if (top === null || most < VISIT_NAME_SHARE * all) return `Visit ${k}`;
  const plain = top.trim().replace(/\s+/g, ' ');
  return plain.toLowerCase() === `visit ${k}` || plain === '' ? `Visit ${k}` : plain;
}

/**
 * About how wide a label is, in stage units: 0.6 em a character, a
 * generous estimate for the sans-serif text the chart uses.
 *
 * @param {string} text
 * @param {number} size  Font size in stage units.
 * @returns {number}
 */
export function textWidth(text, size) {
  return String(text).length * size * 0.6;
}

/**
 * The box a label takes, from its anchor point (`start`, `middle` or `end`).
 *
 * @param {{x: number, y: number, size: number, anchor?: string, text: string, maxText?: string}} label
 * @returns {{x0: number, x1: number, y0: number, y1: number}}
 */
export function labelBox(label) {
  const w = textWidth(label.maxText ?? label.text, label.size);
  const a = label.anchor || 'middle';
  const x0 = a === 'start' ? label.x : a === 'end' ? label.x - w : label.x - w / 2;
  return { x0, x1: x0 + w, y0: label.y - label.size * 0.8, y1: label.y + label.size * 0.25 };
}

/**
 * Put table names in the order their writers stand, left to right, so links
 * cross as little as they can; within a writer, in the palette's order, then
 * alphabetically.
 *
 * @param {string[]} names
 * @param {(name: string) => number} writerX  The x of a table's main writer.
 * @returns {string[]}
 */
export function tableOrder(names, writerX) {
  const rank = (n) => {
    let i = TABLES.indexOf(n);
    if (i < 0 && n.startsWith('Raw_')) i = TABLES.indexOf(n.slice(4));
    return i < 0 ? TABLES.length : i;
  };
  return names.slice().sort((a, b) => writerX(a) - writerX(b) || rank(a) - rank(b) || (a < b ? -1 : a > b ? 1 : 0));
}

/**
 * A grid of circles: slot `j` of a place, from its first slot outwards.
 *
 * @param {{x0: number, y0: number, cols: number, pitch: number, up: boolean, cap: number}} g
 * @param {number} j  Slot number (past the last slot, the last slot again).
 * @returns {number[]}  `[x, y]`.
 */
export function gridSlot(g, j) {
  const k = Math.max(0, Math.min(j, g.cap - 1));
  const c = k % g.cols;
  const r = Math.floor(k / g.cols);
  return [g.x0 + c * g.pitch, g.y0 + (g.up ? -r : r) * g.pitch];
}

/**
 * Where a participant rests at the end of a day, from their record and
 * status only:
 *
 * - `pool` before screening, `screening` while screening;
 * - an outcome block (`screen-failed`, `completed`, `withdrew`, `died`) from
 *   the day their outcome is final;
 * - `ongoing`: the "on study at the close" block on the study's last day,
 *   for a participant whose outcome is ongoing;
 * - while enrolled: the visit column of their latest visit since enrolling
 *   (`v1`, `v2`, ..., capped at the last column), else `enrollment`.
 *
 * @param {{outcome: string}} p     The participant record.
 * @param {string} status           Their status on the day (from the replay).
 * @param {number} visitsSoFar      Their visits since enrolling, up to the day.
 * @param {number} columns          How many visit columns the spine has.
 * @param {number} day
 * @param {number} lastDay          The study's last day.
 * @returns {string}
 */
export function placeOf(p, status, visitsSoFar, columns, day, lastDay) {
  if (status === 'waiting') return 'pool';
  if (status === 'screening') return 'screening';
  if (OUTCOME_BLOCKS.includes(status)) return status;
  if (p.outcome === 'ongoing' && day >= lastDay) return 'ongoing';
  if (visitsSoFar > 0 && columns > 0) return `v${Math.min(visitsSoFar, columns)}`;
  return 'enrollment';
}

/** The largest pitch from `hi` down to `lo` (in steps of 0.5) for which `fits` holds, else `lo`. */
function bestPitch(hi, lo, fits) {
  for (let p = hi; p >= lo; p -= 0.5) if (fits(p)) return p;
  return lo;
}

/**
 * Build the world for a study: the layout and the indexes the scene, the
 * marks and the cards read. Everything comes from the study object.
 *
 * - `places`: the spine, left to right (`pool`, `screening`, `enrollment`,
 *   then one column per visit), each with its x, grid and hit box.
 * - `blocks`: the disposition blocks, with their grids.
 * - `nodes`: the pass-through nodes, with their x and the sorted days of the
 *   events counted at them; `sources`: every node rows start from, with its anchor.
 * - `bars`: one per raw table, in link order; `links`: node to table, with row counts.
 * - `rowsByDay[d]`: the rows that enter the study on day `d`, as the replay
 *   counts them (the table's `dayColumn` date, else the row's event's day).
 * - `tableRows`: per table, its row indexes by the day they enter, and per
 *   participant the sorted days of their rows.
 * - `labels`: every fixed label, with the longest text a changing one can have.
 * - `cum`: rows in the database and participants enrolled, per day.
 *
 * @param {object} study  A valid study (the replay checks it).
 * @returns {object}
 */
export function buildWorld(study) {
  const L = LAYOUT;
  const lastDay = study.meta.endDay;
  const nodeOf = nodesOfEvents(study);
  const eventsById = new Map(study.events.map((e) => [e.id, e]));
  const participantsById = new Map(study.participants.map((p) => [p.id, p]));
  const snapshots = Array.isArray(study.snapshots) ? study.snapshots.slice().sort((a, b) => a - b) : [];
  const labels = [];
  const label = (id, text, x, y, size, anchor = 'middle', extra = {}) => {
    const l = { id, text, x, y, size, anchor, ...extra };
    labels.push(l);
    return l;
  };

  // --- visits and the spine -------------------------------------------------
  const visits = visitsAfterEnrollment(study);
  let mostVisits = 0;
  for (const list of visits.values()) mostVisits = Math.max(mostVisits, list.length);
  const columns = Math.min(MAX_VISIT_COLUMNS, mostVisits);
  const visitDays = new Map(Array.from(visits, ([pid, list]) => [pid, list.map((v) => v.day)]));
  /** Visit column of each visit event, 1-based, capped at the last column. */
  const visitColumn = new Map();
  for (const list of visits.values()) list.forEach((v, i) => visitColumn.set(v.id, Math.min(i + 1, columns)));

  // the names visit columns go by in the data, per column, from the one table
  // whose rows name the most visits (a visit table, where there is one)
  let visitNames = new Map();
  let bestNamed = 0;
  for (const name of Object.keys(study.tables).sort()) {
    const t = study.tables[name];
    const nc = VISIT_NAME_COLUMNS.map((c) => t.columns.indexOf(c)).find((i) => i >= 0);
    if (nc === undefined) continue;
    const col = t.columns.indexOf(t.eventIdColumn);
    const found = new Map();
    let named = 0;
    for (const r of t.rows) {
      const k = visitColumn.get(r[col]);
      if (!k || r[nc] == null || r[nc] === '') continue;
      if (!found.has(k)) found.set(k, new Map());
      const m = found.get(k);
      const v = String(r[nc]);
      m.set(v, (m.get(v) || 0) + 1);
      named += 1;
    }
    if (named > bestNamed) {
      bestNamed = named;
      visitNames = found;
    }
  }

  const placeKeys = ['pool', 'screening', 'enrollment'];
  for (let k = 1; k <= columns; k++) placeKeys.push(`v${k}`);
  const step = Math.min(80, (L.spineX1 - L.spineX0) / Math.max(1, placeKeys.length - 1));

  // the most participants a place ever holds, to size the grids
  const visitsUpTo = (p, d) => {
    const days = visitDays.get(p.id);
    return days ? countUpTo(days, d) : 0;
  };
  const maxAt = new Map([...placeKeys, ...OUTCOME_BLOCKS].map((k) => [k, 0]));
  for (let d = 0; d <= lastDay; d++) {
    const here = new Map();
    for (const p of study.participants) {
      const k = placeOf(p, statusOf(p, d), visitsUpTo(p, d), columns, d, lastDay);
      here.set(k, (here.get(k) || 0) + 1);
    }
    for (const [k, n] of here) if (n > maxAt.get(k)) maxAt.set(k, n);
  }

  const spineCols = (p) => Math.max(2, Math.floor((step - 10) / p) + 1);
  const xOf = (i) => Math.round((L.spineX0 + i * step) * 10) / 10;
  // the last place's grid stays left of the track's riser
  const lastRoom = L.trackEnd - 4 - xOf(placeKeys.length - 1);
  const colsOf = (key, p) => {
    const c = spineCols(p);
    if (key !== placeKeys[placeKeys.length - 1]) return c;
    return Math.max(1, Math.min(c, Math.floor((2 * (lastRoom - Math.min(2.9, p * 0.4))) / p) + 1));
  };
  const gridBottom = L.spine - 9;
  const gridRows = (p) => Math.floor((gridBottom - L.gridTop) / p) + 1;
  const pitch = bestPitch(7.5, 2.5, (p) => placeKeys.every((k) => Math.ceil(Math.max(1, maxAt.get(k)) / colsOf(k, p)) <= gridRows(p)));
  const radius = Math.min(2.9, pitch * 0.4);

  const nameChars = Math.max(4, Math.floor((step - 6) / (TEXT.name * 0.6)));
  const PLACE_NAMES = { pool: ['Not yet', 'screened'], screening: ['Screening'], enrollment: ['Enrollment'] };
  const places = new Map();
  label('title', 'Participants, where they rest now', 8, L.title, TEXT.heading, 'start');
  placeKeys.forEach((key, i) => {
    const x = xOf(i);
    const k = key.startsWith('v') ? Number(key.slice(1)) : 0;
    const full = k ? visitColumnName(k, visitNames.get(k), k === columns && mostVisits > columns) : null;
    const names = PLACE_NAMES[key] || nameLines(full, nameChars);
    const cols = colsOf(key, pitch);
    const grid = { x0: x - ((cols - 1) / 2) * pitch, y0: gridBottom, cols, pitch, up: true, cap: cols * gridRows(pitch) };
    const nameBottom = L.placeName + (names.length - 1) * NAME_LINE;
    const place = {
      key,
      name: full ?? names.join(' '),
      visit: k,
      x,
      grid,
      radius,
      hit: { x: x - step / 2 + 2, y: L.gridTop - 6, w: step - 4, h: nameBottom + 4 - (L.gridTop - 6) },
      anchor: key === 'screening' || key === 'enrollment' ? [x, nameBottom + 5] : null,
      count: label(`placecount:${key}`, '', x, L.placeCount, TEXT.name, 'middle', { maxText: fmt(maxAt.get(key)) }),
      maxHere: maxAt.get(key),
    };
    names.forEach((n, j) => label(`placename:${key}:${j}`, n, x, L.placeName + j * NAME_LINE, TEXT.name));
    places.set(key, place);
  });
  const firstX = places.get('pool').x;
  const lastX = places.get(placeKeys[placeKeys.length - 1]).x;

  // the bracket under the visit columns: the node visit rows start from
  let visitsGroup = null;
  if (columns > 0) {
    const x0 = places.get('v1').x - step / 2 + 6;
    const x1 = places.get(`v${columns}`).x + step / 2 - 6;
    const cx = (x0 + x1) / 2;
    visitsGroup = { key: 'visits', name: 'Visits', x0, x1, cx, anchor: [cx, L.visitsAnchor], hit: { x: x0, y: L.bracket - 4, w: x1 - x0, h: L.visitsAnchor + 2 - (L.bracket - 4) } };
    label('visits', columns === 1 ? 'Visits after enrollment' : 'Visits after enrollment, in each participant’s own order', cx, L.visitsLabel, TEXT.small);
  }

  // --- the disposition block -------------------------------------------------
  const finalCount = new Map(OUTCOME_BLOCKS.map((o) => [o, maxAt.get(o) || 0]));
  const dispW = L.dispX1 - L.dispX0 - 6;
  const dispCols = (p) => Math.max(2, Math.floor(dispW / p) + 1);
  const blockH = (n, p) => 16 + Math.max(1, Math.ceil(Math.max(1, n) / dispCols(p))) * p + 2;
  const dispTop = L.dispTop + 18;
  const dPitch = bestPitch(7.5, 2.5, (p) => OUTCOME_BLOCKS.reduce((s, o) => s + blockH(finalCount.get(o), p), 0) <= L.dispBottom - dispTop);
  const dCols = dispCols(dPitch);
  const dRadius = Math.min(2.9, dPitch * 0.4);
  label('disposition', 'Disposition', L.dispX0, L.title, TEXT.heading, 'start');
  const blocks = new Map();
  let by = dispTop;
  for (const outcome of OUTCOME_BLOCKS) {
    const n = finalCount.get(outcome);
    const h = blockH(n, dPitch);
    const rows = Math.max(1, Math.ceil(Math.max(1, n) / dCols));
    blocks.set(outcome, {
      key: outcome,
      y: by,
      h,
      grid: { x0: L.dispX0 + 3 + dRadius, y0: by + 14 + dRadius, cols: dCols, pitch: dPitch, up: false, cap: dCols * rows },
      radius: dRadius,
      hit: { x: L.dispX0 - 2, y: by, w: L.dispX1 - L.dispX0 + 4, h: h - 1 },
      nameLabel: label(`blockname:${outcome}`, '', L.dispX0, by + 9, TEXT.name, 'start', { maxText: 'On study at the close' }),
      count: label(`blockcount:${outcome}`, '', L.dispX1, by + 9, TEXT.name, 'end', { maxText: fmt(n) }),
      total: n,
    });
    by += h;
  }

  // --- pass-through nodes -------------------------------------------------------
  label('pass', 'Events so far', 8, L.passLabel, TEXT.heading, 'start');
  const nx0 = 64;
  const nx1 = 896;
  const nodes = new Map();
  PASS_NODES.forEach((n, i) => {
    const x = Math.round((nx0 + (i * (nx1 - nx0)) / (PASS_NODES.length - 1)) * 10) / 10;
    nodes.set(n.key, {
      ...n,
      x,
      y: L.node,
      anchor: [x, L.nodeAnchor],
      hit: { x: x - 42, y: L.node - 9, w: 84, h: L.nodeAnchor + 1 - (L.node - 9) },
      eventDays: [],
      types: new Set(),
      count: null,
    });
    label(`nodename:${n.key}`, n.name, x, L.nodeName, TEXT.name);
  });
  for (const e of study.events) {
    const k = countedAt(e.type);
    if (k) nodes.get(k).eventDays.push(e.day);
  }
  for (const n of nodes.values()) {
    n.eventDays.sort((a, b) => a - b);
    n.total = n.eventDays.length;
    n.count = label(`nodecount:${n.key}`, '', n.x, L.nodeCount, TEXT.name, 'middle', { maxText: fmt(n.total) });
  }

  // every node rows start from: the pass-through nodes, screening, enrollment and the visits
  const sources = new Map();
  for (const n of nodes.values()) sources.set(n.key, { key: n.key, name: n.name, anchor: n.anchor, rowDays: [], tables: new Set(), types: new Set(), eventDays: [] });
  for (const k of ['screening', 'enrollment']) {
    const p = places.get(k);
    sources.set(k, { key: k, name: p.name, anchor: p.anchor, rowDays: [], tables: new Set(), types: new Set(), eventDays: [] });
  }
  sources.set('visits', {
    key: 'visits',
    name: 'Visits',
    anchor: visitsGroup ? visitsGroup.anchor : [lastX, L.visitsAnchor],
    rowDays: [],
    tables: new Set(),
    types: new Set(),
    eventDays: [],
  });
  for (const e of study.events) {
    const s = sources.get(nodeOf.get(e.id));
    if (!s) continue;
    s.types.add(e.type);
    s.eventDays.push(e.day);
  }

  // --- rows by day ----------------------------------------------------------------
  const tableNames = Object.keys(study.tables);
  const rowsByDay = Array.from({ length: lastDay + 1 }, () => []);
  const tableRows = new Map();
  const totals = new Map();
  const linkRows = new Map(); // "source>table" to rows
  const writerRows = new Map(); // table to Map(source to rows)
  for (const name of tableNames.slice().sort()) {
    const t = study.tables[name];
    const col = t.columns.indexOf(t.eventIdColumn);
    const dayCol = t.dayColumn != null ? t.columns.indexOf(t.dayColumn) : -1;
    const order = [];
    const byPerson = new Map();
    const writers = new Map();
    t.rows.forEach((r, i) => {
      let d;
      if (dayCol >= 0 && r[dayCol] != null) {
        const x = dayOfDate(study, r[dayCol]);
        if (Number.isInteger(x)) d = x;
      }
      const e = eventsById.get(r[col]);
      if (d === undefined && e) d = e.day;
      if (d === undefined || d > lastDay) return;
      // a row dated before the study starts counts from day 0, as the replay counts it
      if (d < 0) d = 0;
      order.push({ i, d });
      const participant = e && e.participant != null ? e.participant : null;
      const source = nodeOf.get(r[col]) ?? 'setup';
      const s = sources.get(source);
      s.rowDays.push(d);
      s.tables.add(name);
      writers.set(source, (writers.get(source) || 0) + 1);
      const lk = `${source}>${name}`;
      linkRows.set(lk, (linkRows.get(lk) || 0) + 1);
      if (participant != null) {
        if (!byPerson.has(participant)) byPerson.set(participant, []);
        byPerson.get(participant).push(d);
      }
      rowsByDay[d].push({ table: name, row: i, event: r[col], participant, node: source });
    });
    order.sort((a, b) => a.d - b.d || a.i - b.i);
    for (const list of byPerson.values()) list.sort((a, b) => a - b);
    tableRows.set(name, { days: order.map((o) => o.d), rows: order.map((o) => o.i), byPerson });
    totals.set(name, t.rows.length);
    writerRows.set(name, writers);
  }
  for (const s of sources.values()) {
    s.rowDays.sort((a, b) => a - b);
    s.eventDays.sort((a, b) => a - b);
  }
  const maxTotal = Math.max(1, ...totals.values());

  // --- bars -------------------------------------------------------------------------
  const writerX = (name) => {
    let best = null;
    let most = -1;
    for (const [src, n] of writerRows.get(name) || []) {
      if (n > most) {
        most = n;
        best = src;
      }
    }
    const s = best ? sources.get(best) : null;
    return s ? s.anchor[0] : FIG.width;
  };
  const ordered = tableOrder(tableNames, writerX);
  // the row-weighted middle of a table's writers, so its card opens on the other side
  const writersMid = (name) => {
    let sum = 0;
    let rows = 0;
    for (const [src, k] of writerRows.get(name) || []) {
      const s = sources.get(src);
      if (!s) continue;
      sum += s.anchor[0] * k;
      rows += k;
    }
    return rows > 0 ? sum / rows : FIG.width / 2;
  };
  // the leftmost and rightmost of a table's writers
  const writersSpan = (name) => {
    const xs = Array.from((writerRows.get(name) || new Map()).keys(), (src) => sources.get(src)?.anchor[0]).filter((x) => x != null);
    return xs.length ? [Math.min(...xs), Math.max(...xs)] : null;
  };
  const n = ordered.length;
  const pitchB = n ? Math.min(60, (FIG.width - 16) / n) : 0;
  const barW = Math.max(4, Math.min(24, pitchB - 12));
  const startB = (FIG.width - pitchB * n) / 2;
  // one row when every name fits; else two rows, each name cut to the room two rows give it
  const oneRow = ordered.every((t) => textWidth(barLabel(t), TEXT.bar) <= pitchB - 4);
  const names = ordered.map((t) => (oneRow ? barLabel(t) : barLabel(t, Math.floor((2 * pitchB - 6) / (TEXT.bar * 0.6)))));
  // counts only when the largest fits its bar's width; the cards still give every count
  const countsFit = textWidth(fmt(maxTotal), TEXT.small) <= pitchB - 2;
  const barsHeading = label('bars', 'Rows in each raw table', 8, L.barLabel, TEXT.heading, 'start');
  // what the yellow under the bars means, while someone is followed
  const longestId = study.participants.reduce((a, p) => (String(p.id).length > a.length ? String(p.id) : a), '');
  label('barkey', '', labelBox(barsHeading).x1 + 12, L.barLabel, TEXT.small, 'start', { maxText: barKeyText(longestId) });
  const bars = ordered.map((table, i) => {
    const cx = Math.round((startB + i * pitchB + pitchB / 2) * 10) / 10;
    const row = oneRow ? 0 : i % 2;
    const total = totals.get(table);
    return {
      table,
      label: names[i],
      cx,
      x: cx - barW / 2,
      w: barW,
      row,
      intake: [cx, L.barTop - 2],
      hit: { x: cx - pitchB / 2 + 1, y: L.barTop - 4, w: pitchB - 2, h: L.barName + L.barNameStep * row + 4 - (L.barTop - 4) },
      count: countsFit ? label(`barcount:${table}`, '', cx, L.barCount, TEXT.small, 'middle', { maxText: fmt(total) }) : null,
      mine: countsFit ? label(`barmine:${table}`, '', cx, L.barMine, TEXT.small, 'middle', { maxText: fmt(total) }) : null,
      nameLabel: names[i] ? label(`barname:${table}`, names[i], cx, L.barName + L.barNameStep * row, TEXT.bar) : null,
      writersX: writersMid(table),
      writersSpan: writersSpan(table),
      total,
    };
  });
  const barByTable = new Map(bars.map((b) => [b.table, b]));
  if (snapshots.length > 0) {
    label('snapshot', '', FIG.width - 8, L.barLabel, TEXT.small, 'end', {
      maxText: `Ticks: the database at snapshot ${snapshots.length}, day ${lastDay} (${dateOf(study, lastDay)})`,
    });
  }
  const links = [];
  for (const [lk, rows] of linkRows) {
    const [source, table] = lk.split('>');
    links.push({ key: lk, source, table, rows });
  }
  links.sort((a, b) => sources.get(a.source).anchor[0] - sources.get(b.source).anchor[0] || barByTable.get(a.table).cx - barByTable.get(b.table).cx);

  // --- the cumulative strip ---------------------------------------------------------------
  const cumRows = [];
  const cumEnrolled = [];
  const enrollDays = study.participants.filter((p) => p.enrollDay != null).map((p) => p.enrollDay).sort((a, b) => a - b);
  let acc = 0;
  for (let d = 0; d <= lastDay; d++) {
    acc += rowsByDay[d].length;
    cumRows.push(acc);
    cumEnrolled.push(countUpTo(enrollDays, d));
  }
  const totalRows = acc;
  const tickStep = [7, 14, 30, 60, 90, 120, 180, 365, 730, 1825].find((s) => lastDay / s <= 7) || Math.ceil(lastDay / 7);
  const strip = { x0: L.stripX0, x1: L.stripX1, y0: L.stripTop, y1: L.stripBottom, ticks: [] };
  label('strip', 'Over study days, each line scaled to its own total', L.stripX0, L.stripTitle, TEXT.small, 'start');
  label('strip:rows', 'Rows in the database', 8, L.stripTop + 9, TEXT.small, 'start');
  label('strip:rows-total', `${fmt(totalRows)} at the close`, 8, L.stripTop + 20, TEXT.small, 'start');
  label('strip:enrolled', 'Participants enrolled', 8, L.stripTop + 35, TEXT.small, 'start');
  label('strip:enrolled-total', `${fmt(enrollDays.length)} at the close`, 8, L.stripTop + 46, TEXT.small, 'start');
  const stripX = (d) => L.stripX0 + (lastDay > 0 ? (d / lastDay) * (L.stripX1 - L.stripX0) : 0);
  for (let d = 0; d <= lastDay; d += tickStep) {
    const anchor = d === 0 ? 'start' : 'middle';
    strip.ticks.push({ day: d, x: stripX(d), label: label(`tick:${d}`, `day ${d}`, stripX(d), L.stripTicks, TEXT.small, anchor) });
  }
  // the last tick label must not run off the stage
  const lastTick = strip.ticks[strip.ticks.length - 1];
  if (lastTick && labelBox(lastTick.label).x1 > FIG.width - 2) lastTick.label.anchor = 'end';

  // participants in a stable order for the grids
  const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const spineOrder = study.participants.slice().sort((a, b) => a.screenDay - b.screenDay || byId(a, b));
  const blockOrder = study.participants
    .slice()
    .sort((a, b) => (a.endDay ?? Infinity) - (b.endDay ?? Infinity) || a.screenDay - b.screenDay || byId(a, b));

  return {
    study,
    lastDay,
    columns,
    mostVisits,
    step,
    places,
    placeKeys,
    firstX,
    lastX,
    visitsGroup,
    visitDays,
    visitColumn,
    visitNames,
    blocks,
    nodes,
    sources,
    nodeOf,
    bars,
    barByTable,
    links,
    rowsByDay,
    tableRows,
    totals,
    maxTotal,
    snapshots,
    snapshotSet: new Set(snapshots),
    cumRows,
    cumEnrolled,
    totalRows,
    totalEnrolled: enrollDays.length,
    strip,
    stripX,
    labels,
    spineOrder,
    blockOrder,
    participantsById,
    eventsById,
  };
}

/**
 * How tall a table's bar stands, in stage units: in proportion to that
 * table's own total at the close of the study (so every bar ends full), at
 * least 1 once it has a row.
 *
 * @param {number} count  Rows.
 * @param {number} total  Rows in this table over the whole study.
 * @returns {number}
 */
export function barHeight(count, total) {
  if (!(count > 0)) return 0;
  const full = LAYOUT.barBase - LAYOUT.barTop;
  return Math.max(1, Math.min(full, (full * count) / Math.max(1, total)));
}

/**
 * Everything the chart shows at rest at the end of a day. It depends only on
 * the world and the replay's state for that day.
 *
 * - `people`: every participant, with their status, their place and where
 *   their circle rests (slots by screening day on the spine, by the day they
 *   arrived in a disposition block).
 * - `here`: participants resting at each place and block.
 * - `nodes`: events counted so far at each pass-through node.
 * - `sources`: events and rows so far per node rows start from.
 * - `bars`: rows so far per table, rows in the whole study, and the rows at the
 *   latest snapshot (null without one).
 * - `snapshot`: the latest snapshot at or before the day, or null.
 * - `rows`, `enrolled`: the cumulative strip's values for the day.
 *
 * @param {ReturnType<typeof buildWorld>} world
 * @param {import('../../core/replay.js').DayState} state  `replay.at(day)`.
 * @returns {object}
 */
export function sceneAt(world, state) {
  const day = state.day;
  const people = new Map();
  const here = new Map([...world.placeKeys, ...OUTCOME_BLOCKS].map((k) => [k, 0]));
  const visitsUpTo = (p) => {
    const days = world.visitDays.get(p.id);
    return days ? countUpTo(days, day) : 0;
  };
  for (const p of world.spineOrder) {
    const status = state.statuses.get(p.id);
    const place = placeOf(p, status, visitsUpTo(p), world.columns, day, world.lastDay);
    if (world.blocks.has(place)) continue;
    const slot = here.get(place);
    here.set(place, slot + 1);
    const [x, y] = gridSlot(world.places.get(place).grid, slot);
    people.set(p.id, { id: p.id, site: p.site, status, place, slot, x, y });
  }
  for (const p of world.blockOrder) {
    const status = state.statuses.get(p.id);
    const place = placeOf(p, status, visitsUpTo(p), world.columns, day, world.lastDay);
    if (!world.blocks.has(place)) continue;
    const slot = here.get(place);
    here.set(place, slot + 1);
    const [x, y] = gridSlot(world.blocks.get(place).grid, slot);
    people.set(p.id, { id: p.id, site: p.site, status, place, slot, x, y });
  }
  // in study order, so drawing does not depend on the order above
  const list = world.study.participants.map((p) => people.get(p.id));
  const nodes = new Map(Array.from(world.nodes.values(), (n) => [n.key, countUpTo(n.eventDays, day)]));
  const sources = new Map(
    Array.from(world.sources.values(), (s) => [s.key, { events: countUpTo(s.eventDays, day), rows: countUpTo(s.rowDays, day) }]),
  );
  const bars = world.bars.map((b) => {
    const count = state.counts[b.table] || 0;
    const index = world.tableRows.get(b.table);
    const snap = world.snapshots.length > 0 && state.snapshot != null && index ? countUpTo(index.days, state.snapshot) : null;
    return { table: b.table, count, total: state.totals[b.table] || 0, snap };
  });
  let snapshot = null;
  if (world.snapshots.length > 0 && state.snapshot != null) {
    snapshot = { number: countUpTo(world.snapshots, state.snapshot), day: state.snapshot, date: dateOf(world.study, state.snapshot) };
  }
  return {
    day,
    date: state.date,
    people: list,
    here,
    nodes,
    sources,
    bars,
    snapshot,
    rows: world.cumRows[day],
    enrolled: world.cumEnrolled[day],
  };
}

/**
 * The rows that enter the study on one day: what the marks carry when the
 * host steps onto that day.
 *
 * @param {ReturnType<typeof buildWorld>} world
 * @param {number} day
 * @returns {ReadonlyArray<{table: string, row: number, event: string, participant: ?string, node: string}>}
 */
export function rowsEntering(world, day) {
  return world.rowsByDay[day] || [];
}

/**
 * A link's curve, from a node's anchor down to a table's intake, as the four
 * points of a cubic Bezier.
 *
 * @param {number[]} a  `[x, y]` of the node's anchor.
 * @param {number[]} b  `[x, y]` of the table's intake.
 * @returns {number[][]}
 */
export function linkCurve(a, b) {
  const my = (a[1] + b[1]) / 2;
  return [a, [a[0], my], [b[0], my], b];
}

/**
 * The key beside the bars' heading while someone is followed: what the
 * yellow part of a bar and the yellow number under it are.
 *
 * @param {string} participantId
 * @returns {string}
 */
export function barKeyText(participantId) {
  return `In yellow: the rows of ${participantId}, the participant followed`;
}

/**
 * Where a hit's card opens on the stage, so it does not cover the links it
 * lights up: a table's card beside its bar, on the side away from most of
 * its writers, standing on the stage's bottom margin; a node's card above
 * the node; a place's, the visits' and a block's card at the top of the
 * stage beside the thing; a participant's beside their circle. Only one of
 * `left` and `right`, and one of `top` and `bottom`, is set.
 *
 * @param {ReturnType<typeof buildWorld>} world
 * @param {{kind: string, id: string}} hit
 * @param {?number[]} [at]  `[x, y]` of a participant's circle, for a participant's card.
 * @returns {?{left?: number, right?: number, top?: number, bottom?: number, maxHeight: number}}
 *   Pixels from the stage's edges; null for a hit with no place on the chart.
 */
export function cardPlacement(world, hit, at = null) {
  const { width: W, gap: G, margin: M } = CARD;
  const fw = FIG.width;
  const fh = FIG.height;
  const round = (v) => Math.round(v);
  /** Beside the span x0..x1: right of it when `preferRight` and it fits, else left, else the side with more room. */
  const beside = (x0, x1, preferRight) => {
    const fitsRight = x1 + G + W <= fw - M;
    const fitsLeft = x0 - G - W >= M;
    const right = preferRight ? fitsRight || !fitsLeft : !fitsLeft && (fitsRight || fw - x1 > x0);
    return right ? { left: round(Math.min(x1 + G, fw - M - W)) } : { right: round(Math.min(fw - x0 + G, fw - M - W)) };
  };
  switch (hit && hit.kind) {
    case 'table': {
      const b = world.barByTable.get(hit.id);
      if (!b) return null;
      // when the side away from the writers has no room, the card also clears the writers' links
      const [w0, w1] = b.writersSpan || [b.cx, b.cx];
      const side = beside(b.hit.x, b.hit.x + b.hit.w, b.writersX <= b.cx);
      if (side.left !== undefined) side.left = round(Math.min(fw - M - W, Math.max(side.left, w1 + G)));
      else side.right = round(Math.min(fw - M - W, Math.max(side.right, fw - w0 + G)));
      return { ...side, bottom: M, maxHeight: fh - 2 * M };
    }
    case 'node': {
      const n = world.nodes.get(hit.id);
      if (!n) return null;
      const top = n.hit.y - G;
      const side = n.x < fw / 2 ? { left: round(Math.max(M, n.x - 24)) } : { right: round(Math.max(M, fw - n.x - 24)) };
      return { ...side, bottom: round(fh - top), maxHeight: round(top - M) };
    }
    case 'place':
    case 'visits':
    case 'block': {
      const box = hit.kind === 'place' ? world.places.get(hit.id)?.hit : hit.kind === 'block' ? world.blocks.get(hit.id)?.hit : world.visitsGroup?.hit;
      if (!box) return null;
      // the visit columns span most of the spine: over them, not beside
      if (hit.kind === 'visits') return { left: round(Math.max(M, Math.min(fw - M - W, box.x + box.w / 2 - W / 2))), top: M, maxHeight: fh - 2 * M };
      return { ...beside(box.x, box.x + box.w, box.x + box.w / 2 < fw / 2), top: M, maxHeight: fh - 2 * M };
    }
    case 'person': {
      if (!at) return null;
      const [x, y] = at;
      const side = beside(x - 4, x + 4, x < fw / 2);
      return y < fh / 2 ? { ...side, top: round(y + G), maxHeight: round(fh - y - G - M) } : { ...side, bottom: round(fh - y + G), maxHeight: round(y - G - M) };
    }
    default:
      return null;
  }
}

/**
 * The SVG path of a link's curve.
 *
 * @param {number[][]} c  From `linkCurve`.
 * @returns {string}
 */
export function curvePath(c) {
  const f = (p) => `${round1(p[0])},${round1(p[1])}`;
  return `M${f(c[0])}C${f(c[1])} ${f(c[2])} ${f(c[3])}`;
}

/** A number to one decimal place. */
function round1(v) {
  return Math.round(v * 10) / 10;
}

/**
 * A point on a cubic Bezier.
 *
 * @param {number[][]} c  Four points.
 * @param {number} u      From 0 to 1.
 * @returns {number[]}
 */
export function onCurve(c, u) {
  const v = 1 - u;
  const k0 = v * v * v;
  const k1 = 3 * v * v * u;
  const k2 = 3 * v * u * u;
  const k3 = u * u * u;
  return [k0 * c[0][0] + k1 * c[1][0] + k2 * c[2][0] + k3 * c[3][0], k0 * c[0][1] + k1 * c[1][1] + k2 * c[2][1] + k3 * c[3][1]];
}

/**
 * The way a row's mark flies: from its writing node down its link to its
 * table's bar. Where it lands on the bar's top is a hash of the table and
 * row, so it always lands in the same place.
 *
 * @param {ReturnType<typeof buildWorld>} world
 * @param {{table: string, row: number, node: string}} entry  From `rowsEntering`.
 * @returns {?number[][]}  The curve, or null when the table has no bar.
 */
export function markCurve(world, entry) {
  const s = world.sources.get(entry.node) || world.sources.get('setup');
  const b = world.barByTable.get(entry.table);
  if (!b) return null;
  const off = (hash01(`${entry.table}|${entry.row}`) - 0.5) * Math.max(0, b.w - 4);
  return linkCurve(s.anchor, [b.cx + off, b.intake[1]]);
}

/**
 * The points a circle passes going from one resting place to another, along
 * the track: down to the spine, along it, and up into the new place (or on to
 * the end of the track and up into a disposition block). A move inside one
 * place goes straight.
 *
 * @param {ReturnType<typeof buildWorld>} world
 * @param {{place: string, x: number, y: number}} from  Where the circle is (and which place it left).
 * @param {{place: string, x: number, y: number}} to    Where it rests next.
 * @returns {number[][]}  Points after `from`, ending at `to`.
 */
export function moveBetween(world, from, to) {
  const S = LAYOUT.spine;
  if (from.place === to.place) return [[to.x, to.y]];
  const pts = [];
  const fromBlock = world.blocks.has(from.place);
  const toBlock = world.blocks.has(to.place);
  const fromX = fromBlock ? LAYOUT.trackEnd : world.places.get(from.place).x;
  if (fromBlock) pts.push([LAYOUT.trackEnd, from.y]);
  pts.push([fromX, S]);
  if (toBlock) {
    pts.push([LAYOUT.trackEnd, S], [LAYOUT.trackEnd, to.y]);
  } else {
    pts.push([world.places.get(to.place).x, S]);
  }
  pts.push([to.x, to.y]);
  return pts;
}

/**
 * A point along a polyline, `u` of the way along its length.
 *
 * @param {number[][]} pts  Two or more points.
 * @param {number} u        From 0 to 1.
 * @returns {number[]}
 */
export function alongPolyline(pts, u) {
  if (pts.length === 0) return [0, 0];
  if (pts.length === 1) return pts[0].slice();
  const lens = [0];
  for (let i = 1; i < pts.length; i++) lens.push(lens[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const total = lens[lens.length - 1];
  if (!(total > 0)) return pts[pts.length - 1].slice();
  const d = Math.max(0, Math.min(1, u)) * total;
  for (let i = 1; i < pts.length; i++) {
    if (lens[i] >= d) {
      const f = (d - lens[i - 1]) / Math.max(1e-9, lens[i] - lens[i - 1]);
      return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * f, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * f];
    }
  }
  return pts[pts.length - 1].slice();
}

/**
 * Ease in and out: slow at the ends, quick in the middle.
 *
 * @param {number} u  From 0 to 1.
 * @returns {number}
 */
export function ease(u) {
  const v = Math.max(0, Math.min(1, u));
  return v < 0.5 ? 2 * v * v : 1 - ((-2 * v + 2) ** 2) / 2;
}

/**
 * The track point of a place or block: where the path of a followed
 * participant passes it.
 *
 * @param {ReturnType<typeof buildWorld>} world
 * @param {string} place
 * @returns {number[]}
 */
export function trackPoint(world, place) {
  if (world.blocks.has(place)) return [LAYOUT.trackEnd, world.blocks.get(place).y + 9];
  return [world.places.get(place).x, LAYOUT.spine];
}

/**
 * A followed participant's route up to a day, from their record and their
 * real events: the places they have rested at in order (through every visit
 * column they have reached), and one spur to each pass-through node their
 * events have reached, from the place they rested at on the day of the
 * first such event.
 *
 * @param {ReturnType<typeof buildWorld>} world
 * @param {string} participantId
 * @param {number} day
 * @returns {{places: string[], spurs: Array<{node: string, from: string, day: number}>, points: number[][]}}
 *   `points`: the route's polyline along the track, ending where the circle rests. Empty before screening.
 */
export function routeOf(world, participantId, day) {
  const p = world.participantsById.get(participantId);
  if (!p || p.screenDay > day) return { places: [], spurs: [], points: [] };
  const visitDays = world.visitDays.get(p.id);
  const placeOn = (d) => placeOf(p, statusOf(p, d), visitDays ? countUpTo(visitDays, d) : 0, world.columns, d, world.lastDay);
  // pool, screening, enrollment once enrolled, every visit column reached, then the block they rest in
  const places = ['pool', 'screening'];
  if (p.enrollDay != null && p.enrollDay <= day) places.push('enrollment');
  const reached = visitDays ? Math.min(world.columns, countUpTo(visitDays, day)) : 0;
  for (let k = 1; k <= reached; k++) places.push(`v${k}`);
  const now = placeOn(day);
  if (world.blocks.has(now)) places.push(now);
  const spurs = [];
  const seen = new Set();
  for (const e of eventsForParticipant(world.study, p.id)) {
    if (e.day > day) break;
    const k = world.nodeOf.get(e.id);
    if (!world.nodes.has(k) || seen.has(k)) continue;
    seen.add(k);
    spurs.push({ node: k, from: placeOn(e.day), day: e.day });
  }
  const points = [];
  for (const k of places) {
    if (world.blocks.has(k)) points.push([LAYOUT.trackEnd, LAYOUT.spine]);
    points.push(trackPoint(world, k));
  }
  return { places, spurs, points };
}

/**
 * The latest row a table holds by the end of a day, with its columns, or
 * null when it has none yet. Values are the study's own, as they are.
 *
 * @param {ReturnType<typeof buildWorld>} world
 * @param {string} table
 * @param {number} day
 * @param {number} [skip=0]  Rows to step back over from the latest, such as the rows
 *   still in flight, so the row shown is the latest of those counted.
 * @returns {?{day: number, columns: string[], values: Array<*>}}
 */
export function latestRow(world, table, day, skip = 0) {
  const index = world.tableRows.get(table);
  const t = world.study.tables[table];
  if (!index || !t) return null;
  const k = countUpTo(index.days, day) - Math.max(0, skip);
  if (k <= 0) return null;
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
 * Items in a fair order: one from each group in turn and, within a group,
 * one from each subgroup in turn. Where the turn starts moves with `turn`,
 * so on busy days, when only some can travel, every group gets its share.
 *
 * @template T
 * @param {ReadonlyArray<T>} items
 * @param {(item: T) => string} groupOf
 * @param {(item: T) => string} subOf
 * @param {number} [turn=0]
 * @returns {T[]}  The same items, reordered.
 */
export function fairOrder(items, groupOf, subOf, turn = 0) {
  const groups = new Map();
  for (const it of items) {
    const g = String(groupOf(it));
    let subs = groups.get(g);
    if (!subs) groups.set(g, (subs = new Map()));
    const s = String(subOf(it));
    let q = subs.get(s);
    if (!q) subs.set(s, (q = []));
    q.push(it);
  }
  const t = Math.max(0, Math.floor(turn) || 0);
  const gs = Array.from(groups.values()).map((subs) => {
    const queues = Array.from(subs.values());
    return { queues, taken: queues.map(() => 0), next: t % queues.length };
  });
  const out = [];
  let i = gs.length ? t % gs.length : 0;
  while (out.length < items.length) {
    const g = gs[i];
    for (let k = 0; k < g.queues.length; k++) {
      const j = (g.next + k) % g.queues.length;
      if (g.taken[j] < g.queues[j].length) {
        out.push(g.queues[j][g.taken[j]]);
        g.taken[j] += 1;
        g.next = (j + 1) % g.queues.length;
        break;
      }
    }
    i = (i + 1) % gs.length;
  }
  return out;
}

/**
 * Which of a day's rows fly as marks, in a fair order by node and table:
 * rows while fewer than `max` marks are in flight, and the followed
 * participant's rows while fewer than `maxMine` of theirs are, never more
 * than `max + maxMine` in all (marks already in flight can turn into the
 * followed participant's when someone new is followed). The rest go straight
 * onto their bars.
 *
 * @param {ReadonlyArray<{participant: ?string, node: string, table: string}>} entries  From `rowsEntering`.
 * @param {number} already      Marks already in flight, the followed participant's included.
 * @param {?string} followId    The participant followed, or null.
 * @param {{max: number, maxMine: number, mine?: number, turn?: number}} caps
 * @returns {Array<{entry: object, mine: boolean}>}
 */
export function marksToSend(entries, already, followId, caps) {
  const out = [];
  let m = caps.mine ?? 0;
  let n = Math.max(0, already - m);
  for (const entry of fairOrder(entries, (e) => e.node, (e) => e.table, caps.turn ?? 0)) {
    if (n + m >= caps.max + caps.maxMine) break;
    const mine = followId != null && entry.participant === followId;
    if (mine ? m >= caps.maxMine : n >= caps.max) continue;
    out.push({ entry, mine });
    if (mine) m += 1;
    else n += 1;
  }
  return out;
}

/**
 * The events of a day that send a ghost: a participant's events at the
 * clinical nodes (see `GHOST_NODES`), at most one per participant and node,
 * in a fair order by node.
 *
 * @param {ReturnType<typeof buildWorld>} world
 * @param {ReadonlyArray<object>} events  The day's events (from the replay).
 * @param {number} room  How many more ghosts may fly.
 * @param {number} [turn=0]
 * @returns {Array<{participant: string, node: string}>}
 */
export function ghostsFor(world, events, room, turn = 0) {
  const seen = new Set();
  const items = [];
  for (const e of events) {
    if (e.participant == null) continue;
    const k = world.nodeOf.get(e.id);
    if (!GHOST_NODES.has(k)) continue;
    const key = `${e.participant}|${k}`;
    if (seen.has(key)) continue;
    seen.add(key);
    items.push({ participant: e.participant, node: k });
  }
  return fairOrder(items, (g) => g.node, (g) => g.participant, turn).slice(0, Math.max(0, room));
}
