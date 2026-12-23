/**
 * The study.builder adapter: turn a study that study.builder built (opened with
 * `StudyBuilder.openStudy`) into a study object (v0, see `core/study.js`).
 *
 * A built study is gsm.datasim-style raw tables (`STUDY`, `SITE`, `SUBJ`,
 * `ENROLL`, `VISIT`, `AE`, `LB`, ...) with a date on most rows, a snapshot date
 * and a list of earlier monthly snapshots. It has no event log, so the adapter
 * makes the events from the dated rows, named as datasim names its own, so that
 * every view routes them as it routes a datasim study.
 *
 * It is pure: it takes the already-opened study and returns a new study object.
 * No DOM, no network, no clock, no randomness; the same input always gives the
 * same output. Each raw table's text is read once.
 *
 * The rules:
 *
 * - Input: an object with `layers` (the `raw` layer's tables, each with `id`
 *   and the table as CSV `text`, or as `records`, an array of objects),
 *   `snapshotDate`, `history` (`[{date, problem}]`) and `id`. Only the `raw`
 *   layer is read. The CSV is read as Sim Study reads it: a quoted value stays
 *   text, an unquoted number becomes a number, an empty value or `NA` is null,
 *   and a line with the wrong number of values is left out (and counted).
 * - Days: whole days from the earliest site activation (`SITE.site_active_dt`;
 *   failing that, the earliest dated row), as Sim Study's own clock counts
 *   them. The study ends on `snapshotDate` (failing that, the last snapshot in
 *   `history`, then the latest dated row). A row dated before day 0 counts on
 *   day 0 and one dated after the end counts on the last day, as in Sim Study;
 *   both are counted in `sourceInfo.tables`.
 * - Each table's date column is the first of its known columns that it has
 *   (for example `aest_dt` for `AE`, `mincreated_dts` for `STUDCOMP`; see
 *   `DOMAINS`), else its first column whose name ends in `_dt`, `dtm` or `dts`.
 *   A value is read by its first ten characters (`YYYY-MM-DD`).
 * - Sites: one per `SITE` row, ordered by activation day and then file order.
 *   Id: `invid`. Name: `City, Country` (else the id). Open day: the activation
 *   day (day 0 without one). No site closes.
 * - Participants: one per `SUBJ` row whose `invid` is a site; id `subjid`.
 *   Screen day: the earliest of the `SUBJ` row's date, the first `ENROLL` row
 *   and the first `VISIT` row, but not before the site opened. The decision is
 *   `ENROLL.enrollyn` (else `SUBJ.enrollyn`): `N` is a screen failure, ending on
 *   the enrollment day; `Y` (or no decision but a randomization) is enrolled on
 *   the enrollment day (the first `ENROLL` row's day, else `SUBJ.enrolldt`),
 *   randomized on the randomization day (a `Randomization` row, else the first
 *   dose, `SUBJ.firstdosedate` or `drv_ip_first_dose_dt`), with the arm from
 *   `Randomization.arm`, else `SUBJ.arm`. The ending, in order: died (a `Death`
 *   row, or a `STUDCOMP.compreas` that says death or died); completed
 *   (`STUDCOMP.compyn` `Y`); withdrew (`compyn` `N`); else ongoing. A decision
 *   with no day leaves the participant screening, and is counted. A milestone
 *   that would come before an earlier one is moved up to it, and counted.
 * - Events, made from the rows. Every event of a participant comes on or after
 *   its parent's day (an earlier date is moved up to it, and counted), so a
 *   parent is never later than its child and there are no loops. Ids are
 *   paths, as datasim's are: `study`, `study/site:<invid>`,
 *   `study/site:<invid>/participant:<subjid>`, then `/<type>:<n>` (the n-th of
 *   that type for the participant, in file order), so they stay the same for
 *   the same input.
 *   - `study` (workflow `study`): day 0; writes the `STUDY` rows.
 *   - `site` (`site`): one per site, on its open day; writes its `SITE` row.
 *   - `participant` (`participant`): on the screen day; writes the `SUBJ` row,
 *     and every row of the participant that has no event of its own.
 *   - `enrollment` (`enrollment`): one per `ENROLL` row.
 *   - `randomization` (`raw_randomization`), under the first enrollment: one
 *     per `Randomization` row; without that table, one for each enrolled
 *     participant with a first dose (it writes no row).
 *   - `visit` (`visit`): one per `VISIT` row. `VS`, `EG`, `QS` and
 *     `OverallResponse` rows are written by the participant's visit on the same
 *     date, else the visit of the same name, else the participant (they are
 *     measurements taken at the visit, as datasim's `Raw_VS` rows are).
 *   - `lab_panel` (`lab_panel`): one per participant and lab date, under the
 *     visit on that date (else the visit of that name not later, else the
 *     participant); and under it one `lab` (`raw_lb`) per `LB` row.
 *   - `pk` (`raw_pk`): one per `PK` row, under its visit as labs are.
 *   - `ie` (`raw_ie`): one per dated `IE` row.
 *   - `ae` (`adverse_event`) per `AE` row; `pd` (`raw_pd`) per `PD` row;
 *     `treatment_end` (`treatment_end`) per `SDRGCOMP` row; `study_end`
 *     (`study_end`) per `STUDCOMP` row that ends the participant (`compyn` yes
 *     or no, or a death); `death` (`death`) per `Death` row, under the
 *     participant's study end when that is not later. A death the completion
 *     row gives with no `Death` row gets one `death` event under that study end,
 *     on its day, writing no row.
 *   - `entry` (`data_entry`) per `DATAENT` row; `query` (`data_query`) per
 *     `QUERY` row, under the participant's entry for the same visit and form
 *     when there is one, else the participant; `datachg` per `DATACHG` row,
 *     under such an entry (`raw_datachg`, as datasim) or else the participant
 *     (`data_change`, so it is still counted with data changes).
 *   - A row of a participant in any other table, or with no date, is written by
 *     the participant's event; a row with no participant by its site's event
 *     (`invid`), else the study's.
 * - Tables: one per raw table, named `Raw_<id>` (as datasim names them), with
 *   the table's own columns and values, then `event_id` and, for a table with a
 *   date column, `row_dt`: the row's date as the replay counts it (moved into
 *   the study as above; empty when the row has none, so the row counts from
 *   its event's day). `eventIdColumn` is `event_id`, `dayColumn` is `row_dt`.
 *   Where a field the views read can be derived it is added: a `VISIT` table
 *   with a `visit` column and none of `foldername`, `instancename`, `visnam`
 *   or `visitname` gets `visitname`, a copy of `visit`. Tables a study does not
 *   have are absent; nothing is invented.
 * - Snapshots: the days of `history` entries without a problem, within the
 *   study (`options.snapshots: 'none'` for none).
 * - Site flags: when the opened study has `at(date)` (the study as it stood on a
 *   date, with `table(layer, id)`), each `history` entry without a problem is a
 *   review: its `reporting` / `Results` table gives each site a flag from that
 *   day. As Sim Study counts it, a site's flag is the worst absolute `Flag`
 *   (at most 2) over its rows with `GroupLevel` `Site`, leaving out the risk
 *   score (a `MetricID` starting `srs` or `Analysis_srs`, any case): 0 is
 *   `green`, 1 `amber`, 2 `red`; a site with no row at a review has `null`. The
 *   review's day is its date's day, as Sim Study clocks it: not before day 0 and
 *   not after the last day. Two reviews on one day: the later one counts. The
 *   result is each site's `flags` (see `core/study.js`). With no `at`, no
 *   reviews or no readable `Results` table in any, no site has `flags`.
 *
 * What does not fit is dropped (a participant whose site is not a site, a row
 * whose participant is not a participant) and counted in `meta.sourceInfo`;
 * nothing is thrown for it. A `TypeError` is thrown only when the input has no
 * raw layer, no `SITE` table, or no usable dates.
 *
 * @module adapter/studybuilder
 */

import { parseDate, SITE_FLAGS } from '../core/study.js';

/**
 * The name the adapter gives its source in `meta.sourceInfo.name`.
 * @type {string}
 */
export const STUDYBUILDER_SOURCE = 'study.builder';

const DAY_MS = 86400000;
const EVENT_ID_COLUMN = 'event_id';
const DAY_COLUMN = 'row_dt';
const TABLE_NAME_PATTERN = /^[A-Za-z][A-Za-z0-9_]*$/;
const DATE_NAME_PATTERN = /(_dt|dtm|dts)$/i;
const SUBJECT_COLUMNS = ['subjid', 'subjectid', 'subjectname', 'subjectenrollmentnumber', 'subject_nsv'];
const VISIT_NAMES_OF_VISIT = ['visit', 'instancename', 'foldername', 'visnam', 'visitname'];
const VISIT_NAMES_OF_ROW = ['visnam', 'visit', 'foldername', 'instancename', 'visitname'];
const FLOW_VISIT_NAMES = ['foldername', 'instancename', 'visnam', 'visitname'];
const DEATH_WORDS = /\b(?:death|died|dead|fatal)\b/i;

/**
 * The raw tables the adapter knows, by study.builder's id: the columns that
 * date a row, in order of preference. A table not listed is dated by its first
 * column whose name ends in `_dt`, `dtm` or `dts`.
 * @type {Readonly<Record<string, ReadonlyArray<string>>>}
 */
export const DOMAINS = Object.freeze({
  STUDY: Object.freeze([]),
  SITE: Object.freeze(['site_active_dt']),
  SUBJ: Object.freeze(['mincreated_dts', 'firstparticipantdate', 'enrolldt']),
  ENROLL: Object.freeze(['enroll_dt', 'enrolldt']),
  Randomization: Object.freeze(['rgmn_dt']),
  VISIT: Object.freeze(['visit_dt']),
  VS: Object.freeze(['vs_dt']),
  EG: Object.freeze(['eg_dt']),
  QS: Object.freeze(['qs_dt']),
  LB: Object.freeze(['lb_dt']),
  PK: Object.freeze(['pkdat', 'pk_dt']),
  OverallResponse: Object.freeze(['rs_dt']),
  IE: Object.freeze(['ie_dt']),
  AE: Object.freeze(['aest_dt', 'mincreated_dts']),
  PD: Object.freeze(['dvdtm', 'deviationdate']),
  SDRGCOMP: Object.freeze(['sdrgend_dt', 'mincreated_dts']),
  STUDCOMP: Object.freeze(['compdt', 'mincreated_dts']),
  Death: Object.freeze(['death_dt']),
  DATAENT: Object.freeze(['visit_date', 'created']),
  QUERY: Object.freeze(['created', 'mincreated_dts']),
  DATACHG: Object.freeze(['visit_date', 'created']),
});

function isObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/**
 * Read CSV text as Sim Study does: a quoted value stays text (`""` is a
 * quote), an unquoted number becomes a number, an empty value or `NA` is null.
 * The first line names the columns; a line with another number of values is
 * left out.
 *
 * @param {string} text
 * @returns {{columns: string[], records: Array<Record<string, *>>, skipped: number}}
 */
export function parseCsv(text) {
  const lines = [];
  let row = [];
  let field = '';
  let quoted = false;
  let wasQuoted = false;
  const push = () => {
    let v;
    if (wasQuoted) v = field;
    else if (field === '' || field === 'NA') v = null;
    else v = Number.isNaN(Number(field)) ? field : Number(field);
    row.push(v);
    field = '';
    wasQuoted = false;
  };
  const s = typeof text === 'string' ? text : '';
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i];
    if (quoted) {
      if (ch === '"') {
        if (s[i + 1] === '"') {
          field += '"';
          i += 1;
        } else quoted = false;
      } else field += ch;
    } else if (ch === '"') {
      quoted = true;
      wasQuoted = true;
    } else if (ch === ',') push();
    else if (ch === '\n') {
      push();
      lines.push(row);
      row = [];
    } else if (ch !== '\r') field += ch;
  }
  if (field !== '' || row.length) {
    push();
    lines.push(row);
  }
  const head = (lines.shift() || []).map((c) => (c === null ? '' : String(c)));
  const records = [];
  let skipped = 0;
  for (const r of lines) {
    if (r.length !== head.length) {
      skipped += 1;
      continue;
    }
    const o = {};
    head.forEach((k, i) => {
      o[k] = r[i];
    });
    records.push(o);
  }
  return { columns: head, records, skipped };
}

/** `Y`/`Yes` is true, `N`/`No` is false (any case, spaces trimmed); anything else is null. */
function yesNo(value) {
  if (typeof value !== 'string') return null;
  const v = value.trim().toLowerCase();
  if (v === 'y' || v === 'yes') return true;
  if (v === 'n' || v === 'no') return false;
  return null;
}

/** A path segment for an id: `/` would split the path, so it becomes `_`. */
function segment(value) {
  return String(value).replace(/\//g, '_');
}

/** The first ten characters of a value when they are a real date, else null. */
function dateText(value) {
  if (typeof value !== 'string') return null;
  const d = value.slice(0, 10);
  return Number.isNaN(parseDate(d)) ? null : d;
}

/**
 * Turn a study that study.builder built into a study object.
 *
 * @param {object} opened  The study as `StudyBuilder.openStudy` returns it (see the module notes
 *   for the fields read).
 * @param {object} [options]
 * @param {string} [options.title]  The study title (default: the study id).
 * @param {'history'|'none'} [options.snapshots='history']  Snapshot days from the study's history, or none.
 * @returns {object}  A study object (v0) that passes `validateStudy`, with counts of what was
 *   moved or dropped in `meta.sourceInfo`.
 * @throws {TypeError}  When the input has no raw layer, no `SITE` table, or no usable dates.
 */
export function fromStudyBuilder(opened, options = {}) {
  if (!isObject(opened)) throw new TypeError('fromStudyBuilder: needs the opened study object');
  const layers = Array.isArray(opened.layers) ? opened.layers : [];
  const rawLayer = layers.find((l) => isObject(l) && l.id === 'raw');
  if (!rawLayer || !Array.isArray(rawLayer.tables)) throw new TypeError('fromStudyBuilder: the study has no raw layer');

  // --- read the raw tables once ------------------------------------------------
  /** @type {Map<string, {id: string, columns: string[], records: object[], skipped: number, dateCols: string[]}>} */
  const raw = new Map();
  const skippedTables = [];
  for (const t of rawLayer.tables) {
    if (!isObject(t) || typeof t.id !== 'string' || t.id === '' || raw.has(t.id)) {
      skippedTables.push(isObject(t) ? String(t.id) : String(t));
      continue;
    }
    let read;
    if (typeof t.text === 'string') read = parseCsv(t.text);
    else if (Array.isArray(t.records)) {
      const columns = [];
      const seen = new Set();
      const records = t.records.filter(isObject);
      for (const r of records) {
        for (const k of Object.keys(r)) {
          if (!seen.has(k)) {
            seen.add(k);
            columns.push(k);
          }
        }
      }
      read = { columns, records, skipped: t.records.length - records.length };
    } else {
      skippedTables.push(t.id);
      continue;
    }
    const name = t.id.startsWith('Raw_') ? t.id : `Raw_${t.id}`;
    if (!TABLE_NAME_PATTERN.test(name)) {
      skippedTables.push(t.id);
      continue;
    }
    const known = Object.hasOwn(DOMAINS, t.id) ? DOMAINS[t.id] : null;
    let dateCols = known ? known.filter((c) => read.columns.includes(c)) : [];
    if (!known || (dateCols.length === 0 && known.length > 0)) {
      const found = read.columns.find((c) => DATE_NAME_PATTERN.test(c));
      dateCols = found ? [found] : [];
    }
    raw.set(t.id, { id: t.id, name, columns: read.columns, records: read.records, skipped: read.skipped, dateCols });
  }
  if (!raw.has('SITE')) throw new TypeError('fromStudyBuilder: the study has no SITE table');
  const recordsOf = (id) => (raw.has(id) ? raw.get(id).records : []);
  const rowDate = (id, r) => {
    const t = raw.get(id);
    for (const c of t.dateCols) {
      const d = dateText(r[c]);
      if (d !== null) return d;
    }
    return null;
  };

  // --- the study's days ---------------------------------------------------------
  let startDate = null;
  for (const r of recordsOf('SITE')) {
    const d = dateText(r.site_active_dt);
    if (d !== null && (startDate === null || d < startDate)) startDate = d;
  }
  let latestRow = null;
  let earliestRow = null;
  for (const t of raw.values()) {
    for (const r of t.records) {
      const d = rowDate(t.id, r);
      if (d === null) continue;
      if (earliestRow === null || d < earliestRow) earliestRow = d;
      if (latestRow === null || d > latestRow) latestRow = d;
    }
  }
  const startFrom = startDate !== null ? 'SITE.site_active_dt' : 'earliest row';
  if (startDate === null) startDate = earliestRow;
  if (startDate === null) throw new TypeError('fromStudyBuilder: no site activation date and no dated row');
  const history = Array.isArray(opened.history) ? opened.history.filter((h) => isObject(h) && dateText(h.date) !== null) : [];
  let endDate = dateText(opened.snapshotDate);
  let endFrom = 'snapshotDate';
  if (endDate === null && history.length > 0) {
    endDate = history.map((h) => dateText(h.date)).sort().pop();
    endFrom = 'history';
  }
  if (endDate === null) {
    endDate = latestRow;
    endFrom = 'latest row';
  }
  const start = parseDate(startDate);
  const rawDay = (d) => Math.round((parseDate(d) - start) / DAY_MS);
  const endDay = endDate === null ? -1 : rawDay(endDate);
  if (!Number.isInteger(endDay) || endDay < 0) throw new TypeError('fromStudyBuilder: the snapshot date comes before the first site activation');
  const dateOfDay = (day) => new Date(start + day * DAY_MS).toISOString().slice(0, 10);

  // per-table counts of rows moved into the study
  const tableInfo = new Map();
  for (const t of raw.values()) tableInfo.set(t.name, { records: t.records.length, rows: 0, dated: 0, undated: 0, beforeStart: 0, afterEnd: 0, skipped: t.skipped });
  /** The day a row counts on (moved into the study), or null with no date. Counts the move. */
  const dayOfRow = (id, r) => {
    const d = rowDate(id, r);
    if (d === null) return null;
    const x = rawDay(d);
    const info = tableInfo.get(raw.get(id).name);
    if (x < 0) {
      info.beforeStart += 1;
      return 0;
    }
    if (x > endDay) {
      info.afterEnd += 1;
      return endDay;
    }
    return x;
  };
  /** The same, without counting (for reading milestone dates of SUBJ). */
  const dayOfDate = (value) => {
    const d = dateText(value);
    if (d === null) return null;
    return Math.min(endDay, Math.max(0, rawDay(d)));
  };

  // --- events ---------------------------------------------------------------------
  const events = [];
  const byId = new Map();
  const adjusted = { eventDayToParent: 0, screenDayToSiteOpen: 0, enrollDayToScreenDay: 0, randDayToEnrollDay: 0, endDayToLastMilestone: 0 };
  let idsRepeated = 0;
  const addEvent = (wanted, parent, type, workflow, day, participant, site) => {
    let id = wanted;
    // two ids can meet only when a site or participant id holds a slash; keep both
    while (byId.has(id)) {
      id += '+';
      idsRepeated += 1;
    }
    const p = parent ? byId.get(parent) : null;
    let d = day;
    if (p && d < p.day) {
      d = p.day;
      adjusted.eventDayToParent += 1;
    }
    const e = { id, parent: p ? p.id : null, type, workflow, day: d, participant, site };
    events.push(e);
    byId.set(id, e);
    return e;
  };
  /** Rows waiting to be put in their tables: [table id, record, event id, day or null]. */
  const written = new Map();
  for (const t of raw.values()) written.set(t.id, []);
  const write = (tableId, r, eventId, day) => written.get(tableId).push([r, eventId, day]);
  const dropped = { unknownSite: 0, unknownParticipant: 0, duplicateSite: 0, duplicateParticipant: 0 };

  const study = addEvent('study', null, 'study', 'study', 0, null, null);
  for (const r of recordsOf('STUDY')) write('STUDY', r, study.id, dayOfRow('STUDY', r));

  // sites, by open day, then file order
  const siteRows = [];
  const siteSeen = new Map();
  recordsOf('SITE').forEach((r, i) => {
    const id = r.invid === null || r.invid === undefined || r.invid === '' ? null : String(r.invid);
    if (id === null) {
      dropped.unknownSite += 1;
      return;
    }
    const day = dayOfRow('SITE', r);
    if (siteSeen.has(id)) {
      dropped.duplicateSite += 1;
      siteSeen.get(id).extra.push([r, day]);
      return;
    }
    const entry = { id, r, i, day, extra: [] };
    siteSeen.set(id, entry);
    siteRows.push(entry);
  });
  siteRows.sort((a, b) => (a.day ?? 0) - (b.day ?? 0) || a.i - b.i);
  const sites = [];
  const siteEvent = new Map();
  for (const s of siteRows) {
    const r = s.r;
    const country = typeof r.Country === 'string' ? r.Country : typeof r.country === 'string' ? r.country : '';
    const city = typeof r.City === 'string' ? r.City : typeof r.city === 'string' ? r.city : '';
    const name = [city, country].filter((x) => x !== '').join(', ');
    const openDay = s.day ?? 0;
    sites.push({ id: s.id, name: name || s.id, country, openDay, closeDay: null });
    const e = addEvent(`study/site:${segment(s.id)}`, study.id, 'site', 'site', openDay, null, s.id);
    siteEvent.set(s.id, e);
    write('SITE', r, e.id, s.day);
    for (const [x, d] of s.extra) write('SITE', x, e.id, d);
  }
  const siteOpen = new Map(sites.map((s) => [s.id, s.openDay]));

  // site risk flags, from the monthly reviews' gsm results (see the module notes)
  if (typeof opened.at === 'function') {
    const isRisk = (r) => /^(Analysis_)?srs/i.test(String(r.MetricID ?? ''));
    const reviews = [];
    history.forEach((h, order) => {
      if (h.problem) return;
      let results = null;
      try {
        const snap = opened.at(h.date);
        if (!snap) return;
        const t = typeof snap.table === 'function' ? snap.table('reporting', 'Results') : null;
        results = t && typeof t.text === 'string' ? parseCsv(t.text).records : [];
      } catch {
        results = [];
      }
      reviews.push({ day: Math.min(endDay, Math.max(0, rawDay(dateText(h.date)))), order, results });
    });
    reviews.sort((a, b) => a.day - b.day || a.order - b.order);
    const byDay = new Map();
    for (const rv of reviews) byDay.set(rv.day, rv);
    const days = Array.from(byDay.keys()).sort((a, b) => a - b);
    if (days.length > 0) {
      for (const site of sites) {
        site.flags = days.map((day) => {
          const mine = byDay.get(day).results.filter((r) => r.GroupLevel === 'Site' && !isRisk(r) && String(r.GroupID) === site.id);
          if (mine.length === 0) return { day, flag: null };
          const worst = Math.min(2, Math.max(0, ...mine.map((r) => Math.abs(Number(r.Flag) || 0))));
          return { day, flag: SITE_FLAGS[Math.floor(worst)] ?? SITE_FLAGS[2] };
        });
      }
    }
  }

  // participants: whose rows each table holds
  const subjOf = new Map();
  for (const r of recordsOf('SUBJ')) {
    const id = r.subjid === null || r.subjid === undefined || r.subjid === '' ? null : String(r.subjid);
    if (id !== null && !subjOf.has(id)) subjOf.set(id, r);
  }
  /** The participant a row belongs to: a subject column that is, or holds as a dash-separated piece, a subjid. */
  const whoOf = (r) => {
    for (const c of SUBJECT_COLUMNS) {
      const v = r[c];
      if (v === null || v === undefined || v === '') continue;
      const s = String(v);
      if (subjOf.has(s)) return { id: s, named: true };
      for (const piece of s.split('-')) if (subjOf.has(piece)) return { id: piece, named: true };
      return { id: null, named: true };
    }
    return { id: null, named: false };
  };
  const firstDayOf = (tableId) => {
    const m = new Map();
    if (!raw.has(tableId)) return m;
    for (const r of recordsOf(tableId)) {
      const w = whoOf(r);
      if (w.id === null) continue;
      const d = dayOfDate(rowDate(tableId, r));
      if (d !== null && (!m.has(w.id) || d < m.get(w.id))) m.set(w.id, d);
    }
    return m;
  };
  const firstEnroll = firstDayOf('ENROLL');
  const firstVisit = firstDayOf('VISIT');

  const people = new Map(); // subjid -> { p, event, counters, ... }
  const participants = [];
  for (const r of recordsOf('SUBJ')) {
    const id = r.subjid === null || r.subjid === undefined || r.subjid === '' ? null : String(r.subjid);
    if (id === null) {
      dropped.unknownParticipant += 1;
      continue;
    }
    if (people.has(id)) {
      dropped.duplicateParticipant += 1;
      write('SUBJ', r, people.get(id).event.id, dayOfRow('SUBJ', r));
      continue;
    }
    const site = r.invid === null || r.invid === undefined ? null : String(r.invid);
    if (!siteEvent.has(site)) {
      dropped.unknownSite += 1;
      subjOf.delete(id);
      continue;
    }
    const rowDay = dayOfRow('SUBJ', r);
    const candidates = [rowDay, firstEnroll.get(id), firstVisit.get(id)].filter((d) => d !== null && d !== undefined);
    let screenDay = candidates.length ? Math.min(...candidates) : siteOpen.get(site);
    if (screenDay < siteOpen.get(site)) {
      screenDay = siteOpen.get(site);
      adjusted.screenDayToSiteOpen += 1;
    }
    const e = addEvent(`${siteEvent.get(site).id}/participant:${segment(id)}`, siteEvent.get(site).id, 'participant', 'participant', screenDay, id, site);
    write('SUBJ', r, e.id, rowDay);
    const p = { id, site, screenDay: e.day, enrollDay: null, randDay: null, arm: null, endDay: null, outcome: 'ongoing' };
    participants.push(p);
    people.set(id, { p, r, event: e, counters: new Map(), visitsByDate: new Map(), visitsByName: new Map(), enrollments: [], randomizations: [], studyEnds: [], deaths: [], entries: new Map(), enrollRow: null, randRow: null, compRow: null, deathRow: null });
  }
  for (const id of Array.from(subjOf.keys())) if (!people.has(id)) subjOf.delete(id);

  /** The next id under `base` for a type: `<base>/<type>:<n>`. */
  const nextId = (person, base, type) => {
    const key = `${base}|${type}`;
    const n = (person.counters.get(key) || 0) + 1;
    person.counters.set(key, n);
    return `${base}/${type}:${n}`;
  };
  /**
   * Who writes a row of a participant-level table, as `{person}`, or the event
   * id for a row of no participant; null when the row is dropped.
   */
  const ownerOf = (tableId, r) => {
    const w = whoOf(r);
    if (w.id !== null && people.has(w.id)) return { person: people.get(w.id) };
    if (w.named) {
      dropped.unknownParticipant += 1;
      return null;
    }
    const site = r.invid === null || r.invid === undefined ? null : String(r.invid);
    return { eventId: siteEvent.has(site) ? siteEvent.get(site).id : study.id };
  };
  /** Walk a participant-level table: `own(person, r, day)` for each row of a participant. */
  const eachRow = (tableId, own) => {
    if (!raw.has(tableId)) return;
    for (const r of recordsOf(tableId)) {
      const o = ownerOf(tableId, r);
      if (o === null) continue;
      const day = dayOfRow(tableId, r);
      if (o.person) own(o.person, r, day);
      else write(tableId, r, o.eventId, day);
    }
  };
  /** A leaf event of a participant, or the participant's own event writes the row when it has no date. */
  const leaf = (tableId, type, workflow, parentOf) => (person, r, day) => {
    if (day === null) {
      write(tableId, r, person.event.id, null);
      return null;
    }
    const parent = parentOf ? parentOf(person, day, r) : person.event;
    const e = addEvent(nextId(person, parent.id, type), parent.id, type, workflow, day, person.p.id, person.p.site);
    write(tableId, r, e.id, day);
    return e;
  };
  const nameOf = (r, columns) => {
    for (const c of columns) if (r[c] !== null && r[c] !== undefined && r[c] !== '') return String(r[c]);
    return null;
  };
  /** The visit a row was taken at: same date, else same name (not later than `day` when `notLater`). */
  const visitFor = (person, r, tableId, day, notLater) => {
    const d = rowDate(tableId, r);
    if (d !== null && person.visitsByDate.has(d)) return person.visitsByDate.get(d);
    const n = nameOf(r, VISIT_NAMES_OF_ROW);
    if (n !== null && person.visitsByName.has(n)) {
      const v = person.visitsByName.get(n);
      if (!notLater || day === null || v.day <= day) return v;
    }
    return null;
  };

  // enrollment
  eachRow('ENROLL', (person, r, day) => {
    if (person.enrollRow === null) person.enrollRow = r;
    const e = leaf('ENROLL', 'enrollment', 'enrollment')(person, r, day ?? person.p.screenDay);
    if (e) person.enrollments.push(e);
  });
  // randomization: the table, else the first dose of an enrolled participant
  const decisionOf = (person) => {
    const said = person.enrollRow ? yesNo(person.enrollRow.enrollyn) : null;
    return said !== null ? said : yesNo(person.r.enrollyn);
  };
  const randParent = (person, day) => (person.enrollments.length && person.enrollments[0].day <= day ? person.enrollments[0] : person.event);
  if (raw.has('Randomization')) {
    eachRow('Randomization', (person, r, day) => {
      if (person.randRow === null) person.randRow = r;
      const e = leaf('Randomization', 'randomization', 'raw_randomization', randParent)(person, r, day);
      if (e) person.randomizations.push(e);
    });
  } else {
    for (const person of people.values()) {
      if (decisionOf(person) !== true) continue;
      const dose = dayOfDate(person.r.firstdosedate) ?? dayOfDate(person.r.drv_ip_first_dose_dt);
      if (dose === null) continue;
      const parent = randParent(person, dose);
      person.randomizations.push(addEvent(nextId(person, parent.id, 'randomization'), parent.id, 'randomization', 'raw_randomization', dose, person.p.id, person.p.site));
    }
  }
  // visits
  let visitNameAdded = false;
  eachRow('VISIT', (person, r, day) => {
    const e = leaf('VISIT', 'visit', 'visit')(person, r, day ?? person.p.screenDay);
    const d = rowDate('VISIT', r);
    if (d !== null && !person.visitsByDate.has(d)) person.visitsByDate.set(d, e);
    const n = nameOf(r, VISIT_NAMES_OF_VISIT);
    if (n !== null && !person.visitsByName.has(n)) person.visitsByName.set(n, e);
  });
  if (raw.has('VISIT')) {
    const cols = raw.get('VISIT').columns;
    visitNameAdded = cols.includes('visit') && !FLOW_VISIT_NAMES.some((c) => cols.includes(c));
  }
  // measurements written by their visit
  for (const id of ['VS', 'EG', 'QS', 'OverallResponse']) {
    eachRow(id, (person, r, day) => {
      const v = visitFor(person, r, id, day, false);
      write(id, r, v ? v.id : person.event.id, day);
    });
  }
  // labs: one panel per participant and date, one lab per row
  const panels = new Map();
  eachRow('LB', (person, r, day) => {
    const d = rowDate('LB', r);
    const key = `${person.p.id}|${d ?? ''}`;
    let panel = panels.get(key);
    if (!panel) {
      const v = visitFor(person, r, 'LB', day, true);
      const parent = v || person.event;
      panel = addEvent(`${parent.id}/lab_panel:${segment(d ?? 'undated')}`, parent.id, 'lab_panel', 'lab_panel', day ?? parent.day, person.p.id, person.p.site);
      panels.set(key, panel);
    }
    const e = addEvent(nextId(person, panel.id, 'lab'), panel.id, 'lab', 'raw_lb', panel.day, person.p.id, person.p.site);
    write('LB', r, e.id, day);
  });
  eachRow('PK', leaf('PK', 'pk', 'raw_pk', (person, day, r) => visitFor(person, r, 'PK', day, true) || person.event));
  eachRow('IE', leaf('IE', 'ie', 'raw_ie'));
  eachRow('AE', leaf('AE', 'ae', 'adverse_event'));
  eachRow('PD', leaf('PD', 'pd', 'raw_pd'));
  eachRow('SDRGCOMP', leaf('SDRGCOMP', 'treatment_end', 'treatment_end'));
  eachRow('STUDCOMP', (person, r, day) => {
    if (person.compRow === null) person.compRow = r;
    const ends = yesNo(r.compyn) !== null || (typeof r.compreas === 'string' && DEATH_WORDS.test(r.compreas));
    if (!ends) {
      write('STUDCOMP', r, person.event.id, day);
      return;
    }
    const e = leaf('STUDCOMP', 'study_end', 'study_end')(person, r, day ?? person.p.screenDay);
    person.studyEnds.push(e);
  });
  eachRow('Death', (person, r, day) => {
    if (person.deathRow === null) person.deathRow = r;
    const parentOf = (who, d) => (who.studyEnds.length && who.studyEnds[0].day <= d ? who.studyEnds[0] : who.event);
    const e = leaf('Death', 'death', 'death', parentOf)(person, r, day ?? person.p.screenDay);
    person.deaths.push(e);
  });
  // a death the completion row gives, with no Death row: one death event, no row
  let deathsFromCompletion = 0;
  for (const person of people.values()) {
    const c = person.compRow;
    if (person.deaths.length || !c || typeof c.compreas !== 'string' || !DEATH_WORDS.test(c.compreas) || !person.studyEnds.length) continue;
    const end = person.studyEnds[0];
    person.deaths.push(addEvent(nextId(person, end.id, 'death'), end.id, 'death', 'death', end.day, person.p.id, person.p.site));
    deathsFromCompletion += 1;
  }
  // data management
  const formKey = (r) => `${nameOf(r, VISIT_NAMES_OF_ROW) ?? ''}|${r.form ?? ''}`;
  eachRow('DATAENT', (person, r, day) => {
    const e = leaf('DATAENT', 'entry', 'data_entry')(person, r, day);
    if (e && !person.entries.has(formKey(r))) person.entries.set(formKey(r), e);
  });
  const entryFor = (person, r, day) => {
    const e = person.entries.get(formKey(r));
    return e && e.day <= day ? e : null;
  };
  eachRow('QUERY', leaf('QUERY', 'query', 'data_query', (person, day, r) => entryFor(person, r, day) || person.event));
  eachRow('DATACHG', (person, r, day) => {
    const entry = day === null ? null : entryFor(person, r, day);
    leaf('DATACHG', 'datachg', entry ? 'raw_datachg' : 'data_change', () => entry || person.event)(person, r, day);
  });
  // every other table: rows written by their participant (or site, or the study)
  const handled = new Set(['STUDY', 'SITE', 'SUBJ', 'ENROLL', 'Randomization', 'VISIT', 'VS', 'EG', 'QS', 'OverallResponse', 'LB', 'PK', 'IE', 'AE', 'PD', 'SDRGCOMP', 'STUDCOMP', 'Death', 'DATAENT', 'QUERY', 'DATACHG']);
  for (const t of raw.values()) {
    if (handled.has(t.id)) continue;
    eachRow(t.id, (person, r, day) => write(t.id, r, person.event.id, day));
  }

  // --- participant milestones and outcomes ---------------------------------------
  let decisionWithoutDay = 0;
  let screeningWithoutDecision = 0;
  for (const person of people.values()) {
    const p = person.p;
    const said = decisionOf(person);
    const randDay = person.randomizations.length ? Math.min(...person.randomizations.map((e) => e.day)) : null;
    const enrolled = said === true || (said === null && randDay !== null);
    let decided = person.enrollments.length ? person.enrollments[0].day : null;
    if (decided === null && enrolled) decided = dayOfDate(person.r.enrolldt) ?? randDay;
    if (said === false && decided === null) decided = dayOfDate(person.r.enrolldt);
    if ((said === false || enrolled) && decided === null) {
      decisionWithoutDay += 1;
      continue;
    }
    if (said === false) {
      p.outcome = 'screen-failed';
      if (decided < p.screenDay) adjusted.endDayToLastMilestone += 1;
      p.endDay = Math.max(p.screenDay, decided);
      continue;
    }
    if (!enrolled) {
      screeningWithoutDecision += 1;
      continue;
    }
    if (decided < p.screenDay) adjusted.enrollDayToScreenDay += 1;
    p.enrollDay = Math.max(p.screenDay, decided);
    if (randDay !== null) {
      if (randDay < p.enrollDay) adjusted.randDayToEnrollDay += 1;
      p.randDay = Math.max(p.enrollDay, randDay);
    }
    const armOf = (r) => (r && typeof r.arm === 'string' && r.arm !== '' ? r.arm : null);
    p.arm = armOf(person.randRow) ?? armOf(person.r);
    const c = person.compRow;
    const endEvent = person.studyEnds.length ? person.studyEnds[0].day : null;
    let endDay = null;
    if (person.deaths.length) {
      p.outcome = 'died';
      endDay = Math.min(...person.deaths.map((e) => e.day));
    } else if (endEvent !== null && c && yesNo(c.compyn) === true) {
      p.outcome = 'completed';
      endDay = endEvent;
    } else if (endEvent !== null && c && yesNo(c.compyn) === false) {
      p.outcome = 'withdrew';
      endDay = endEvent;
    }
    if (p.outcome !== 'ongoing') {
      const last = Math.max(p.screenDay, p.enrollDay, p.randDay ?? 0);
      if (endDay < last) adjusted.endDayToLastMilestone += 1;
      p.endDay = Math.max(endDay, last);
    }
  }

  // --- tables -------------------------------------------------------------------------
  const tables = {};
  const tablesInfo = {};
  for (const t of raw.values()) {
    const rows = written.get(t.id);
    const dated = t.dateCols.length > 0;
    const addVisitName = t.id === 'VISIT' && visitNameAdded;
    const idColumn = t.columns.includes(EVENT_ID_COLUMN) ? `sm_${EVENT_ID_COLUMN}` : EVENT_ID_COLUMN;
    const dayColumn = t.columns.includes(DAY_COLUMN) ? `sm_${DAY_COLUMN}` : DAY_COLUMN;
    const columns = t.columns.slice();
    if (addVisitName) columns.push('visitname');
    columns.push(idColumn);
    if (dated) columns.push(dayColumn);
    const info = tableInfo.get(t.name);
    const out = rows.map(([r, eventId, day]) => {
      const row = t.columns.map((c) => (r[c] === undefined ? null : r[c]));
      if (addVisitName) row.push(r.visit === undefined ? null : r.visit);
      row.push(eventId);
      if (dated) {
        row.push(day === null ? null : dateOfDay(day));
        if (day === null) info.undated += 1;
        else info.dated += 1;
      }
      return row;
    });
    info.rows = out.length;
    const table = { columns, rows: out, eventIdColumn: idColumn };
    if (dated) table.dayColumn = dayColumn;
    tables[t.name] = table;
    tablesInfo[t.name] = { ...info, dateColumn: dated ? t.dateCols[0] : null };
  }

  // --- snapshots and meta -------------------------------------------------------------
  const snapshots = [];
  if (options.snapshots !== 'none') {
    const days = new Set();
    for (const h of history) {
      if (h.problem) continue;
      const d = rawDay(dateText(h.date));
      if (d >= 0 && d <= endDay) days.add(d);
    }
    snapshots.push(...Array.from(days).sort((a, b) => a - b));
  }
  const studyRow = recordsOf('STUDY')[0] || {};
  const studyId =
    typeof studyRow.studyid === 'string' && studyRow.studyid !== ''
      ? studyRow.studyid
      : typeof opened.id === 'string' && opened.id !== ''
        ? opened.id
        : 'study.builder study';
  const title = typeof options.title === 'string' && options.title !== '' ? options.title : studyId;
  const args = isObject(opened.args) ? opened.args : {};
  const seed = typeof args.seed === 'number' || typeof args.seed === 'string' ? args.seed : 0;
  const eventTypes = {};
  for (const e of events) eventTypes[e.type] = (eventTypes[e.type] || 0) + 1;
  const droppedRowsTotal = dropped.unknownParticipant;

  return {
    meta: {
      title,
      seed,
      startDate,
      endDay,
      source: `study.builder study ${studyId}, snapshot ${endDate}; synthetic data`,
      sourceInfo: {
        name: STUDYBUILDER_SOURCE,
        studyId,
        snapshotDate: endDate,
        startFrom,
        endFrom,
        snapshotsInHistory: history.length,
        tables: tablesInfo,
        skippedTables,
        eventTypes,
        dropped,
        droppedRowsTotal,
        deathsFromCompletion,
        idsRepeated,
        visitNameAdded,
        participantsDecisionWithoutDay: decisionWithoutDay,
        participantsScreeningWithoutDecision: screeningWithoutDecision,
        adjusted,
      },
    },
    sites,
    participants,
    events,
    tables,
    snapshots,
  };
}
