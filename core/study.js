/**
 * The study object (v0) and helpers to read it.
 *
 * ```text
 * study = {
 *   meta:         { title, seed, startDate, endDay, source },
 *   sites:        [{ id, name, country, openDay, closeDay, flags? }],
 *   departments:  [{ id, name }]                                   optional
 *   participants: [{ id, site, screenDay, enrollDay, randDay, arm, endDay, outcome }],
 *   events:       [{ id, parent, type, workflow, day, participant, site }],
 *   tables:       { <TableName>: { columns: [...], rows: [[...]], eventIdColumn, dayColumn? } },
 *   snapshots:    [day, ...]
 * }
 * ```
 *
 * Days are whole numbers counted from `meta.startDate` (day 0) to `meta.endDay`.
 * Table names are datasim's (`Raw_AE`, `SUBJ`, ...); rows carry real columns.
 * Every row names the event that wrote it in its `eventIdColumn`.
 * A table may also name a `dayColumn` holding each row's date as `YYYY-MM-DD`
 * (for example the day the row reached the database). The replay then counts a
 * row from that day instead of its event's day; a row whose cell is empty
 * (`null` or `undefined`) falls back to its event's day.
 *
 * Site fields: `flags` is optional: the site's risk flag over time, as a list of
 * `{ day, flag }` in rising day order, where `flag` is one of {@link SITE_FLAGS}
 * (`'green'`, `'amber'`, `'red'`) or `null` for a review that gave the site no
 * result. From its `day` an entry holds until the next one. Before the first
 * entry a site has no flag. A study with no `flags` is valid and its sites have
 * no flag. See {@link siteFlagAt}.
 *
 * Participant fields:
 *
 * - `screenDay`: first day of screening.
 * - `enrollDay`: day enrolled, or `null` (screen failure, or still screening).
 * - `randDay`: day randomized, which is also when treatment starts; `null` if not yet.
 * - `endDay`: last day on study (for a screen failure, the day screening ended);
 *   `null` while still on study.
 * - `outcome`: one of {@link OUTCOMES}.
 *
 * Study objects are treated as read-only: helpers cache indexes per object.
 *
 * @module core/study
 */

/**
 * The outcomes a participant may have.
 * @type {ReadonlyArray<'ongoing'|'screen-failed'|'completed'|'withdrew'|'died'>}
 */
export const OUTCOMES = Object.freeze(['ongoing', 'screen-failed', 'completed', 'withdrew', 'died']);

/**
 * The risk flags a site may have, from least to most worrying.
 * @type {ReadonlyArray<'green'|'amber'|'red'>}
 */
export const SITE_FLAGS = Object.freeze(['green', 'amber', 'red']);

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const TABLE_NAME_PATTERN = /^[A-Za-z][A-Za-z0-9_]*$/;
const DAY_MS = 86400000;

function isObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}
function isDay(v) {
  return Number.isInteger(v) && v >= 0;
}
function isId(v) {
  return typeof v === 'string' && v !== '';
}

/**
 * Parse `YYYY-MM-DD` into milliseconds at UTC midnight, or NaN.
 * @param {string} text
 * @returns {number}
 */
export function parseDate(text) {
  if (typeof text !== 'string') return NaN;
  const m = DATE_PATTERN.exec(text);
  if (!m) return NaN;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const ms = Date.UTC(y, mo - 1, d);
  const back = new Date(ms);
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) return NaN;
  return ms;
}

/**
 * The study day of a calendar date: whole days after `meta.startDate`.
 *
 * @param {{meta: {startDate: string}}} study
 * @param {string} text  A date as `YYYY-MM-DD`.
 * @returns {number}  The day (may be negative), or NaN if either date is not usable.
 */
export function dayOfDate(study, text) {
  const start = parseDate(study && study.meta && study.meta.startDate);
  const ms = parseDate(text);
  if (Number.isNaN(start) || Number.isNaN(ms)) return NaN;
  return Math.round((ms - start) / DAY_MS);
}

/**
 * Check a study object against the v0 shape.
 *
 * @param {*} study
 * @returns {string[]}  Problems, each starting with the path it concerns.
 *   An empty list means the study is valid.
 */
export function validateStudy(study) {
  const problems = [];
  const add = (path, msg) => problems.push(`${path}: ${msg}`);
  if (!isObject(study)) return ['study: must be an object'];

  // meta
  const meta = study.meta;
  let endDay = Infinity;
  if (!isObject(meta)) {
    add('meta', 'must be an object');
  } else {
    if (typeof meta.title !== 'string' || meta.title === '') add('meta.title', 'must be a non-empty string');
    if (!(typeof meta.seed === 'number' || typeof meta.seed === 'string')) add('meta.seed', 'must be a number or string');
    if (Number.isNaN(parseDate(meta.startDate))) add('meta.startDate', 'must be a real date as YYYY-MM-DD');
    if (!isDay(meta.endDay)) add('meta.endDay', 'must be a whole number of days, 0 or more');
    else endDay = meta.endDay;
    if (typeof meta.source !== 'string') add('meta.source', 'must be a string');
  }
  const inRange = (v) => isDay(v) && v <= endDay;

  // sites
  const sites = new Map();
  if (!Array.isArray(study.sites)) {
    add('sites', 'must be an array');
  } else {
    study.sites.forEach((s, i) => {
      const p = `sites[${i}]`;
      if (!isObject(s)) return add(p, 'must be an object');
      if (!isId(s.id)) add(`${p}.id`, 'must be a non-empty string');
      else if (sites.has(s.id)) add(`${p}.id`, `duplicate id ${s.id}`);
      else sites.set(s.id, s);
      if (typeof s.name !== 'string' || s.name === '') add(`${p}.name`, 'must be a non-empty string');
      if (typeof s.country !== 'string') add(`${p}.country`, 'must be a string');
      if (!inRange(s.openDay)) add(`${p}.openDay`, 'must be a day within the study');
      if (s.closeDay != null) {
        if (!inRange(s.closeDay)) add(`${p}.closeDay`, 'must be a day within the study, or null');
        else if (isDay(s.openDay) && s.closeDay < s.openDay) add(`${p}.closeDay`, 'is before openDay');
      }
      if (s.flags !== undefined) {
        if (!Array.isArray(s.flags)) {
          add(`${p}.flags`, 'must be an array when present');
        } else {
          s.flags.forEach((f, j) => {
            const q = `${p}.flags[${j}]`;
            if (!isObject(f)) return add(q, 'must be an object');
            if (!inRange(f.day)) add(`${q}.day`, 'must be a day within the study');
            else if (j > 0 && isObject(s.flags[j - 1]) && isDay(s.flags[j - 1].day) && !(f.day > s.flags[j - 1].day)) {
              add(`${q}.day`, 'must be later than the one before');
            }
            if (f.flag !== null && !SITE_FLAGS.includes(f.flag)) add(`${q}.flag`, `must be one of ${SITE_FLAGS.join(', ')}, or null`);
          });
        }
      }
    });
  }

  // departments (optional)
  if (study.departments !== undefined) {
    if (!Array.isArray(study.departments)) {
      add('departments', 'must be an array when present');
    } else {
      const seen = new Set();
      study.departments.forEach((d, i) => {
        const p = `departments[${i}]`;
        if (!isObject(d)) return add(p, 'must be an object');
        if (!isId(d.id)) add(`${p}.id`, 'must be a non-empty string');
        else if (seen.has(d.id)) add(`${p}.id`, `duplicate id ${d.id}`);
        else seen.add(d.id);
        if (typeof d.name !== 'string' || d.name === '') add(`${p}.name`, 'must be a non-empty string');
      });
    }
  }

  // participants
  const participants = new Map();
  if (!Array.isArray(study.participants)) {
    add('participants', 'must be an array');
  } else {
    study.participants.forEach((q, i) => {
      const p = `participants[${i}]`;
      if (!isObject(q)) return add(p, 'must be an object');
      if (!isId(q.id)) add(`${p}.id`, 'must be a non-empty string');
      else if (participants.has(q.id)) add(`${p}.id`, `duplicate id ${q.id}`);
      else participants.set(q.id, q);
      const site = sites.get(q.site);
      if (!site) add(`${p}.site`, `unknown site ${JSON.stringify(q.site)}`);
      if (!inRange(q.screenDay)) add(`${p}.screenDay`, 'must be a day within the study');
      else if (site && isDay(site.openDay) && q.screenDay < site.openDay) add(`${p}.screenDay`, 'is before its site opened');
      if (site && isDay(site.closeDay)) {
        if (isDay(q.screenDay) && q.screenDay >= site.closeDay) add(`${p}.screenDay`, 'is on or after the day its site closed');
        if (isDay(q.enrollDay) && q.enrollDay >= site.closeDay) add(`${p}.enrollDay`, 'is on or after the day its site closed');
      }
      for (const k of ['enrollDay', 'randDay', 'endDay']) {
        if (q[k] != null && !inRange(q[k])) add(`${p}.${k}`, 'must be a day within the study, or null');
      }
      if (q.enrollDay != null && isDay(q.screenDay) && q.enrollDay < q.screenDay) add(`${p}.enrollDay`, 'is before screenDay');
      if (q.randDay != null) {
        if (q.enrollDay == null) add(`${p}.randDay`, 'set without enrollDay');
        else if (q.randDay < q.enrollDay) add(`${p}.randDay`, 'is before enrollDay');
      }
      if (q.endDay != null) {
        const last = Math.max(q.screenDay ?? 0, q.enrollDay ?? 0, q.randDay ?? 0);
        if (q.endDay < last) add(`${p}.endDay`, 'is before an earlier milestone');
      }
      if (q.arm != null && typeof q.arm !== 'string') add(`${p}.arm`, 'must be a string or null');
      if (!OUTCOMES.includes(q.outcome)) {
        add(`${p}.outcome`, `must be one of ${OUTCOMES.join(', ')}`);
      } else if (q.outcome === 'ongoing') {
        if (q.endDay != null) add(`${p}.endDay`, 'must be null while the outcome is ongoing');
      } else if (q.outcome === 'screen-failed') {
        if (q.enrollDay != null) add(`${p}.enrollDay`, 'must be null for a screen failure');
        if (q.endDay == null) add(`${p}.endDay`, 'must give the day screening ended for a screen failure');
      } else {
        if (q.enrollDay == null) add(`${p}.enrollDay`, `must be set for outcome ${q.outcome}`);
        if (q.endDay == null) add(`${p}.endDay`, `must be set for outcome ${q.outcome}`);
      }
    });
  }

  // events
  const events = new Map();
  if (!Array.isArray(study.events)) {
    add('events', 'must be an array');
  } else {
    study.events.forEach((e, i) => {
      const p = `events[${i}]`;
      if (!isObject(e)) return add(p, 'must be an object');
      if (!isId(e.id)) add(`${p}.id`, 'must be a non-empty string');
      else if (events.has(e.id)) add(`${p}.id`, `duplicate id ${e.id}`);
      else events.set(e.id, e);
      if (typeof e.type !== 'string' || e.type === '') add(`${p}.type`, 'must be a non-empty string');
      if (typeof e.workflow !== 'string' || e.workflow === '') add(`${p}.workflow`, 'must be a non-empty string');
      if (!inRange(e.day)) add(`${p}.day`, 'must be a day within the study');
      if (e.participant != null) {
        const q = participants.get(e.participant);
        if (!q) add(`${p}.participant`, `unknown participant ${JSON.stringify(e.participant)}`);
        else if (e.site != null && e.site !== q.site) add(`${p}.site`, `is not participant ${q.id}'s site`);
      }
      if (e.site != null && !sites.has(e.site)) add(`${p}.site`, `unknown site ${JSON.stringify(e.site)}`);
    });
    // parents: must exist, come no later than the child, and not form a cycle
    study.events.forEach((e, i) => {
      if (!isObject(e) || e.parent == null) return;
      const p = `events[${i}].parent`;
      const parent = events.get(e.parent);
      if (!parent) return add(p, `unknown event ${JSON.stringify(e.parent)}`);
      if (isDay(parent.day) && isDay(e.day) && parent.day > e.day) add(p, 'is later than the event');
      const seen = new Set([e.id]);
      let cur = parent;
      while (cur) {
        if (seen.has(cur.id)) {
          add(p, 'forms a cycle');
          break;
        }
        seen.add(cur.id);
        cur = cur.parent != null ? events.get(cur.parent) : null;
      }
    });
  }

  // tables
  if (!isObject(study.tables)) {
    add('tables', 'must be an object');
  } else {
    for (const [name, t] of Object.entries(study.tables)) {
      const p = `tables.${name}`;
      if (!TABLE_NAME_PATTERN.test(name)) add(p, 'table name must be letters, digits and underscores');
      if (!isObject(t)) {
        add(p, 'must be an object');
        continue;
      }
      if (!Array.isArray(t.columns) || t.columns.some((c) => typeof c !== 'string' || c === '')) {
        add(`${p}.columns`, 'must be an array of non-empty strings');
        continue;
      }
      if (new Set(t.columns).size !== t.columns.length) add(`${p}.columns`, 'has a repeated column');
      const col = t.columns.indexOf(t.eventIdColumn);
      if (col < 0) add(`${p}.eventIdColumn`, 'must name one of the columns');
      let dayCol = -1;
      if (t.dayColumn != null) {
        dayCol = t.columns.indexOf(t.dayColumn);
        if (dayCol < 0) add(`${p}.dayColumn`, 'must name one of the columns when given');
      }
      if (!Array.isArray(t.rows)) {
        add(`${p}.rows`, 'must be an array');
        continue;
      }
      t.rows.forEach((r, j) => {
        if (!Array.isArray(r) || r.length !== t.columns.length) {
          add(`${p}.rows[${j}]`, `must be an array of ${t.columns.length} values`);
          return;
        }
        if (col >= 0 && !events.has(r[col])) add(`${p}.rows[${j}]`, `names unknown event ${JSON.stringify(r[col])}`);
        if (dayCol >= 0 && r[dayCol] != null && !inRange(dayOfDate(study, r[dayCol]))) {
          add(`${p}.rows[${j}]`, `${t.dayColumn} must be a date within the study, or empty`);
        }
      });
    }
  }

  // snapshots
  if (!Array.isArray(study.snapshots)) {
    add('snapshots', 'must be an array');
  } else {
    study.snapshots.forEach((d, i) => {
      if (!inRange(d)) add(`snapshots[${i}]`, 'must be a day within the study');
      else if (i > 0 && !(d > study.snapshots[i - 1])) add(`snapshots[${i}]`, 'must be later than the one before');
    });
  }

  return problems;
}

/**
 * The calendar date of a study day.
 *
 * @param {{meta: {startDate: string}}} study
 * @param {number} day  Whole days after the start date (may be negative).
 * @returns {string}  The date as `YYYY-MM-DD`, or `''` if the start date or day is not usable.
 */
export function dateOf(study, day) {
  const start = parseDate(study && study.meta && study.meta.startDate);
  if (Number.isNaN(start) || !Number.isFinite(day)) return '';
  return new Date(start + Math.floor(day) * DAY_MS).toISOString().slice(0, 10);
}

const indexCache = new WeakMap();

function indexOf(study) {
  let idx = indexCache.get(study);
  if (idx) return idx;
  const rowsByEvent = new Map();
  const tableNames = Object.keys(study.tables || {}).sort();
  for (const name of tableNames) {
    const t = study.tables[name];
    const col = t.columns.indexOf(t.eventIdColumn);
    if (col < 0) continue;
    for (const row of t.rows) {
      const id = row[col];
      let byTable = rowsByEvent.get(id);
      if (!byTable) rowsByEvent.set(id, (byTable = new Map()));
      let list = byTable.get(name);
      if (!list) byTable.set(name, (list = []));
      list.push(row);
    }
  }
  const eventsByParticipant = new Map();
  (study.events || []).forEach((e, order) => {
    if (e.participant == null) return;
    let list = eventsByParticipant.get(e.participant);
    if (!list) eventsByParticipant.set(e.participant, (list = []));
    list.push({ e, order });
  });
  for (const [pid, list] of eventsByParticipant) {
    list.sort((a, b) => a.e.day - b.e.day || a.order - b.order);
    eventsByParticipant.set(pid, Object.freeze(list.map((x) => x.e)));
  }
  const eventsById = new Map((study.events || []).map((e) => [e.id, e]));
  idx = { rowsByEvent, eventsByParticipant, eventsById };
  indexCache.set(study, idx);
  return idx;
}

/**
 * The rows one event wrote, grouped by table (tables in name order).
 *
 * @param {object} study
 * @param {string} eventId
 * @returns {Array<{table: string, columns: string[], rows: Array<Array<*>>}>}
 */
export function rowsForEvent(study, eventId) {
  const byTable = indexOf(study).rowsByEvent.get(eventId);
  if (!byTable) return [];
  return Array.from(byTable, ([table, rows]) => ({
    table,
    columns: study.tables[table].columns.slice(),
    rows: rows.slice(),
  }));
}

/**
 * The events of one participant, by day and then by their order in the study.
 *
 * @param {object} study
 * @param {string} participantId
 * @returns {ReadonlyArray<object>}
 */
export function eventsForParticipant(study, participantId) {
  return indexOf(study).eventsByParticipant.get(participantId) || Object.freeze([]);
}

/**
 * Find one event by id.
 *
 * @param {object} study
 * @param {string} eventId
 * @returns {object|null}
 */
export function eventById(study, eventId) {
  return indexOf(study).eventsById.get(eventId) || null;
}

/**
 * Find one participant by id.
 *
 * @param {object} study
 * @param {string} participantId
 * @returns {object|null}
 */
export function participantById(study, participantId) {
  return (study.participants || []).find((p) => p.id === participantId) || null;
}

/**
 * Find one site by id.
 *
 * @param {object} study
 * @param {string} siteId
 * @returns {object|null}
 */
export function siteById(study, siteId) {
  return (study.sites || []).find((s) => s.id === siteId) || null;
}

/**
 * A site's risk flag on a day: the flag of its last entry in `flags` on or
 * before that day. Going back in time gives the earlier flag.
 *
 * @param {{flags?: Array<{day: number, flag: ?string}>}} site
 * @param {number} day
 * @returns {?('green'|'amber'|'red')}  `null` before the first entry, for a
 *   review with no result, or when the site has no `flags` (or malformed ones).
 */
export function siteFlagAt(site, day) {
  const list = site && Array.isArray(site.flags) ? site.flags : null;
  if (!list) return null;
  let found = null;
  for (const f of list) {
    if (!isObject(f) || !(f.day <= day)) continue;
    found = SITE_FLAGS.includes(f.flag) ? f.flag : null;
  }
  return found;
}
