/**
 * The shared palette: participant statuses, raw tables and event lanes.
 *
 * Colorblind care:
 *
 * - Color never carries meaning alone. Every status, table and lane color is
 *   shown with its name (a label, a legend or an accessible name).
 * - The status colors that mean opposite things (on treatment, died) differ
 *   strongly in lightness as well as hue, so they stay apart for red-green
 *   colorblind viewers; screen failure and waiting are greys of different
 *   lightness; withdrew is a pale lavender, lighter than completed (blue) and
 *   died (red), and darker than screening (paper). The tests check these
 *   lightness gaps.
 * - All colors read on the dark stage background (#15171a) at a contrast of 3 or more
 *   (except `waiting`, which is meant to be dim).
 *
 * Every object here is frozen.
 *
 * @module core/palette
 */

/**
 * Participant statuses, in the order a participant can move through them.
 * @type {ReadonlyArray<'waiting'|'screening'|'screen-failed'|'enrolled'|'on-treatment'|'completed'|'withdrew'|'died'>}
 */
export const STATUSES = Object.freeze([
  'waiting',
  'screening',
  'screen-failed',
  'enrolled',
  'on-treatment',
  'completed',
  'withdrew',
  'died',
]);

/**
 * One color per participant status.
 * @type {Readonly<Record<string, string>>}
 */
export const STATUS_COLORS = Object.freeze({
  waiting: '#4a4f57',
  screening: '#f6f3ea',
  'screen-failed': '#8d9096',
  enrolled: '#ffe36b',
  'on-treatment': '#6cd35f',
  completed: '#5aa9f0',
  withdrew: '#e3c2f5',
  died: '#e04a3e',
});

/**
 * A name for people for each participant status.
 * @type {Readonly<Record<string, string>>}
 */
export const STATUS_NAMES = Object.freeze({
  waiting: 'Not yet screened',
  screening: 'Screening',
  'screen-failed': 'Screen failure',
  enrolled: 'Enrolled',
  'on-treatment': 'On treatment',
  completed: 'Completed',
  withdrew: 'Withdrew',
  died: 'Died',
});

/**
 * The raw tables datasim writes, by datasim's own names, in a stable order.
 * `BURDEN` and `SDRWORKLOAD` are planned and have colors already.
 * @type {ReadonlyArray<string>}
 */
export const TABLES = Object.freeze([
  'STUDY',
  'SITE',
  'SUBJ',
  'IE',
  'Baseline',
  'ENROLL',
  'Randomization',
  'Consents',
  'VISIT',
  'VS',
  'EG',
  'QS',
  'LB',
  'PK',
  'OverallResponse',
  'Raw_AE',
  'ConMeds',
  'AntiCancer',
  'PD',
  'DATAENT',
  'DATACHG',
  'QUERY',
  'SDRGCOMP',
  'STUDCOMP',
  'Death',
  'BURDEN',
  'SDRWORKLOAD',
]);

/**
 * One color per raw table. Tables are always shown with their names.
 * @type {Readonly<Record<string, string>>}
 */
export const TABLE_COLORS = Object.freeze({
  STUDY: '#e8e4d8',
  SITE: '#c9b38f',
  SUBJ: '#9fc3e8',
  IE: '#b7a8e0',
  Baseline: '#8fb8de',
  ENROLL: '#8fd18a',
  Randomization: '#5fbfa0',
  Consents: '#c9a0dc',
  VISIT: '#7fd0c8',
  VS: '#e89fb8',
  EG: '#f0c8d8',
  QS: '#c8d89a',
  LB: '#a8e07f',
  PK: '#7fa8b3',
  OverallResponse: '#f59f7a',
  Raw_AE: '#e2685e',
  ConMeds: '#f2c14e',
  AntiCancer: '#d98cb3',
  PD: '#d6a0f0',
  DATAENT: '#e8d38f',
  DATACHG: '#cbb26a',
  QUERY: '#f0a35e',
  SDRGCOMP: '#d9d9d9',
  STUDCOMP: '#9ec4ff',
  Death: '#b9bec8',
  BURDEN: '#a99bc9',
  SDRWORKLOAD: '#9fb0c0',
});

/**
 * Event types in the order their lanes are drawn, top to bottom. Types not in
 * this list get lanes after these, in alphabetical order.
 * @type {ReadonlyArray<string>}
 */
export const LANE_ORDER = Object.freeze([
  'study',
  'site',
  'participant',
  'screening',
  'enrollment',
  'visit',
  'lab_panel',
  'adverse_event',
  'conmed',
  'deviation',
  'data_entry',
  'data_query',
  'data_change',
  'treatment_end',
  'study_end',
  'death',
]);

/**
 * One color per event lane (event type).
 * @type {Readonly<Record<string, string>>}
 */
export const LANE_COLORS = Object.freeze({
  study: '#e8e4d8',
  site: '#c9b38f',
  participant: '#9fc3e8',
  screening: '#f6f3ea',
  enrollment: '#8fd18a',
  visit: '#7fd0c8',
  lab_panel: '#a8e07f',
  adverse_event: '#e2685e',
  conmed: '#f2c14e',
  deviation: '#d6a0f0',
  data_entry: '#e8d38f',
  data_query: '#f0a35e',
  data_change: '#cbb26a',
  treatment_end: '#e8a92a',
  study_end: '#5aa9f0',
  death: '#b9bec8',
});

/**
 * Colors for the chrome around the data: backgrounds, text, lines.
 * @type {Readonly<Record<string, string>>}
 */
export const UI_COLORS = Object.freeze({
  background: '#15171a',
  panel: '#1c1f25',
  line: '#3a3f48',
  text: '#f6f3ea',
  muted: '#8f99a5',
  today: '#ffe14d',
  focus: '#ffe36b',
});

/**
 * Lane keys for event types that datasim names differently, by datasim's
 * event type. A type with no lane color of its own uses its alias's.
 * @type {Readonly<Record<string, string>>}
 */
export const LANE_ALIASES = Object.freeze({
  ae: 'adverse_event',
  entry: 'data_entry',
  query: 'data_query',
  datachg: 'data_change',
  pd: 'deviation',
  lab: 'lab_panel',
});

/** The value a palette map holds for a name, or undefined; names inherited from Object.prototype are not entries. */
function entry(map, name) {
  return map && typeof map === 'object' && Object.hasOwn(map, name) ? map[name] : undefined;
}

/** Color for anything without its own color. */
export const FALLBACK_COLOR = '#9aa0a8';

/**
 * The whole palette as one frozen object, the shape a view's `options.palette` takes.
 * @type {Readonly<{status: Record<string,string>, statusNames: Record<string,string>, tables: Record<string,string>, lanes: Record<string,string>, ui: Record<string,string>, fallback: string}>}
 */
export const PALETTE = Object.freeze({
  status: STATUS_COLORS,
  statusNames: STATUS_NAMES,
  tables: TABLE_COLORS,
  lanes: LANE_COLORS,
  ui: UI_COLORS,
  fallback: FALLBACK_COLOR,
});

/**
 * The color of a status, or the fallback.
 * @param {string} status
 * @param {object} [palette=PALETTE]
 * @returns {string}
 */
export function statusColor(status, palette = PALETTE) {
  return entry(palette.status, status) || palette.fallback || FALLBACK_COLOR;
}

/**
 * The name for people of a status, or the status itself.
 * @param {string} status
 * @param {object} [palette=PALETTE]
 * @returns {string}
 */
export function statusName(status, palette = PALETTE) {
  return entry(palette.statusNames, status) || String(status);
}

/**
 * The color of a raw table, or the fallback. A `Raw_` name with no entry of
 * its own uses the entry for the name without the prefix.
 * @param {string} table
 * @param {object} [palette=PALETTE]
 * @returns {string}
 */
export function tableColor(table, palette = PALETTE) {
  let c = entry(palette.tables, table);
  if (!c && typeof table === 'string' && table.startsWith('Raw_')) c = entry(palette.tables, table.slice(4));
  return c || palette.fallback || FALLBACK_COLOR;
}

/**
 * The color of an event lane (event type), or the fallback. A type with no
 * entry uses the entry of its {@link LANE_ALIASES} lane key, if it has one.
 * @param {string} type
 * @param {object} [palette=PALETTE]
 * @returns {string}
 */
export function laneColor(type, palette = PALETTE) {
  const alias = entry(LANE_ALIASES, type);
  return entry(palette.lanes, type) || (alias && entry(palette.lanes, alias)) || palette.fallback || FALLBACK_COLOR;
}
