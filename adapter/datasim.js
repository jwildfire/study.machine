/**
 * The datasim adapter: turn datasim's prebuilt study (format
 * `datasim-prebuilt/1`) into a study object (v0, see `core/study.js`).
 *
 * It is pure: it takes an already-parsed object and returns a new study
 * object. No DOM, no network, no clock, no randomness; the same input always
 * gives the same output. Each table and the event log are read once.
 *
 * The rules:
 *
 * - Days: whole days from `params.start_dt` (day 0); the study ends on `as_of`
 *   (`meta.endDay`). Only an event's date and a row's `entered_dt` are turned
 *   into days; other date columns stay as datasim wrote them.
 * - Meta: the title is `<study_id> (datasim <version>, seed <seed>)` unless
 *   `options.title` is given; `seed` is datasim's seed; `source` is a line of
 *   text (the study object wants a string) and `sourceInfo` holds the details.
 * - Events: one per event-log record, in the log's order. `event_id` is the id,
 *   `event_type` the type, `workflow` the workflow, `event_dt` the day. The
 *   site and participant come from the id's path
 *   (`study/site:1/participant:14/ae:1`). The parent is `parent_id` when that
 *   event is kept and not later; otherwise the nearest kept ancestor on the
 *   path that is not later (datasim's own parent is kept as `sourceParent`).
 * - Sites: the `site` events, by site number. Id: the `pi_number` of the
 *   site's `Raw_SITE` row (the `invid` other tables carry), else the path
 *   segment (`site:3`). Name: city and country from that row. Open day:
 *   `site_active_dt`, else the site event's day. No site closes.
 * - Participants: the `participant` events, by participant number, joined by
 *   event path to their rows. Id: `Raw_SUBJ.subjid`, else the path segment.
 *   Screen day: the participant event's day. Then:
 *   - `Raw_ENROLL.enrollyn` is `N`: screen failure, ending on the day of the
 *     enrollment event (`enroll_dt`);
 *   - enrolled (`enrollyn` is `Y`, or with no `Raw_ENROLL` row a randomization):
 *     enroll day from the enrollment event (`enroll_dt`), randomization day and
 *     arm from the randomization event and `Raw_Randomization` (`rgmn_dt`,
 *     `arm`), and the ending from, in order: a `Raw_Death` row, a `death` event
 *     or `Raw_STUDCOMP.compreas` of `Death` (died, on the death day, else the
 *     study-end day); `Raw_STUDCOMP.compyn` `Y` (completed) or `N` (withdrew,
 *     whatever the reason), on the study-end day (`compdt`); else ongoing;
 *   - neither: still screening (ongoing, never enrolled).
 *   An event's day wins over the matching row date; they agree in datasim's
 *   output. A milestone that would come before an earlier one is moved up to
 *   it, and counted in `sourceInfo.adjusted`.
 * - Tables: datasim's ids as names, in datasim's order. Columns: the union of
 *   the record keys, in first-seen order (a missing key is null). Values as
 *   they are. `eventIdColumn` is `event_id`; `dayColumn` is `entered_dt`, so
 *   the replay counts a row from the day it reached the database. Each table
 *   also carries `rowsTotal` (datasim's count before trimming) and `trimmed`.
 * - Snapshots: none (datasim's prebuilt study has no snapshot days), unless
 *   `options.snapshots` is `monthly`.
 *
 * What does not fit is dropped (an event outside the study, a repeated id, an
 * event under a site or participant that is not there, a row whose event is
 * not kept or whose `entered_dt` is not a date within the study) or relinked
 * (a parent that is missing or later), and counted in `meta.sourceInfo`;
 * nothing is thrown for it.
 *
 * @module adapter/datasim
 */

import { parseDate } from '../core/study.js';

/**
 * The prebuilt format this adapter reads.
 * @type {string}
 */
export const DATASIM_FORMAT = 'datasim-prebuilt/1';

const DAY_MS = 86400000;
const TABLE_NAME_PATTERN = /^[A-Za-z][A-Za-z0-9_]*$/;
const EVENT_ID_COLUMN = 'event_id';
const DAY_COLUMN = 'entered_dt';

function isObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/** The number in a path segment such as `site:12`, or Infinity. */
function segmentNumber(segment) {
  const m = /:(\d+)$/.exec(segment);
  return m ? Number(m[1]) : Infinity;
}

/**
 * Split an event id into the path of its site and of its participant.
 *
 * @param {string} id  For example `study/site:1/participant:14/ae:1`.
 * @returns {{site: ?string, participant: ?string}}  Path prefixes, e.g.
 *   `study/site:1` and `study/site:1/participant:14`, or null.
 */
export function eventPath(id) {
  const out = { site: null, participant: null };
  if (typeof id !== 'string') return out;
  const parts = id.split('/');
  for (let i = 0; i < parts.length; i += 1) {
    const kind = parts[i].split(':')[0];
    if (kind === 'site' && out.site === null) out.site = parts.slice(0, i + 1).join('/');
    else if (kind === 'participant' && out.participant === null) out.participant = parts.slice(0, i + 1).join('/');
  }
  return out;
}

/**
 * The first day of each calendar month from `startDate` through `endDay`
 * (day 0 when the study starts on the 1st).
 *
 * @param {string} startDate  `YYYY-MM-DD`.
 * @param {number} endDay
 * @returns {number[]}
 */
export function monthlyDays(startDate, endDay) {
  const start = parseDate(startDate);
  if (Number.isNaN(start)) return [];
  const d = new Date(start);
  const days = [];
  let y = d.getUTCFullYear();
  let m = d.getUTCMonth() + (d.getUTCDate() === 1 ? 0 : 1);
  for (;;) {
    const day = Math.round((Date.UTC(y, m, 1) - start) / DAY_MS);
    if (day > endDay) break;
    days.push(day);
    m += 1;
  }
  return days;
}

/**
 * Turn datasim's prebuilt study into a study object.
 *
 * @param {object} prebuilt  The parsed `prebuilt.json`.
 * @param {object} [options]
 * @param {string} [options.title]  The study title (default: the study id, datasim version and seed).
 * @param {'none'|'monthly'} [options.snapshots='none']  datasim's prebuilt study has no
 *   snapshot days, so there are none by default; `monthly` puts one on the 1st of each month.
 * @returns {object}  A study object (v0) that passes `validateStudy`, with the
 *   counts of what was trimmed, dropped or relinked in `meta.sourceInfo`.
 * @throws {TypeError}  When the input is not a datasim prebuilt study with a
 *   usable start date and as-of date.
 */
export function fromDatasimPrebuilt(prebuilt, options = {}) {
  if (!isObject(prebuilt)) throw new TypeError('fromDatasimPrebuilt: needs the parsed prebuilt object');
  if (prebuilt.format !== DATASIM_FORMAT) {
    throw new TypeError(`fromDatasimPrebuilt: format must be ${DATASIM_FORMAT}, not ${JSON.stringify(prebuilt.format)}`);
  }
  const params = isObject(prebuilt.params) ? prebuilt.params : {};
  const startDate = params.start_dt;
  const start = parseDate(startDate);
  if (Number.isNaN(start)) throw new TypeError('fromDatasimPrebuilt: params.start_dt must be a date as YYYY-MM-DD');
  const dayOf = (text) => {
    if (typeof text !== 'string') return NaN;
    const ms = parseDate(text.slice(0, 10));
    return Number.isNaN(ms) ? NaN : Math.round((ms - start) / DAY_MS);
  };
  // a cell the replay reads as a day must be exactly YYYY-MM-DD
  const exactDayOf = (text) => {
    const ms = parseDate(text);
    return Number.isNaN(ms) ? NaN : Math.round((ms - start) / DAY_MS);
  };
  const endDay = exactDayOf(prebuilt.as_of);
  if (!Number.isInteger(endDay) || endDay < 0) {
    throw new TypeError('fromDatasimPrebuilt: as_of must be a date as YYYY-MM-DD, on or after params.start_dt');
  }
  const inStudy = (d) => Number.isInteger(d) && d >= 0 && d <= endDay;

  const tableList = Array.isArray(prebuilt.tables) ? prebuilt.tables.filter((t) => isObject(t) && Array.isArray(t.records)) : [];
  const tableById = new Map();
  for (const t of tableList) if (typeof t.id === 'string' && !tableById.has(t.id)) tableById.set(t.id, t);
  const trimmedList = Array.isArray(prebuilt.trimmed) ? prebuilt.trimmed.filter((x) => typeof x === 'string') : [];
  const log = isObject(prebuilt.event_log) && Array.isArray(prebuilt.event_log.records) ? prebuilt.event_log : { records: [] };

  const droppedEvents = { outsideStudy: 0, duplicate: 0, noId: 0, unknownSite: 0, unknownParticipant: 0 };
  let parentsMissing = 0;
  let parentsLater = 0;

  // --- events, first pass: ids and days --------------------------------------
  /** @type {Map<string, {raw: object, day: number, path: {site: ?string, participant: ?string}}>} */
  const candidates = new Map();
  for (const raw of log.records) {
    if (!isObject(raw) || typeof raw.event_id !== 'string' || raw.event_id === '') {
      droppedEvents.noId += 1;
      continue;
    }
    const day = dayOf(raw.event_dt);
    if (!inStudy(day)) {
      droppedEvents.outsideStudy += 1;
      continue;
    }
    if (candidates.has(raw.event_id)) {
      droppedEvents.duplicate += 1;
      continue;
    }
    candidates.set(raw.event_id, { raw, day, path: eventPath(raw.event_id) });
  }

  // rows of the participant- and site-level tables, by the event that wrote them
  const rowsByEvent = (id) => {
    const m = new Map();
    const t = tableById.get(id);
    if (t) for (const r of t.records) if (isObject(r) && typeof r.event_id === 'string' && !m.has(r.event_id)) m.set(r.event_id, r);
    return m;
  };
  // the same, keyed by the participant's path (first row wins)
  const rowsByParticipant = (id) => {
    const m = new Map();
    const t = tableById.get(id);
    if (!t) return m;
    for (const r of t.records) {
      if (!isObject(r)) continue;
      const p = eventPath(r.event_id).participant;
      if (p !== null && !m.has(p)) m.set(p, r);
    }
    return m;
  };

  // --- sites ------------------------------------------------------------------
  const siteRows = rowsByEvent('Raw_SITE');
  const siteEvents = Array.from(candidates.values()).filter((c) => c.raw.event_type === 'site' && c.path.site === c.raw.event_id);
  siteEvents.sort((a, b) => segmentNumber(a.raw.event_id) - segmentNumber(b.raw.event_id) || (a.raw.event_id < b.raw.event_id ? -1 : 1));
  const siteIdByPath = new Map();
  const siteIds = new Set();
  const sites = [];
  for (const c of siteEvents) {
    const row = siteRows.get(c.raw.event_id);
    const segment = c.raw.event_id.split('/').pop();
    let id = row && typeof row.pi_number === 'string' && row.pi_number !== '' ? row.pi_number : segment;
    if (siteIds.has(id)) id = c.raw.event_id;
    siteIds.add(id);
    const country = row && typeof row.country === 'string' ? row.country : '';
    const place = row ? [row.city, country].filter((x) => typeof x === 'string' && x !== '').join(', ') : '';
    const activeDay = row ? dayOf(row.site_active_dt) : NaN;
    siteIdByPath.set(c.raw.event_id, id);
    sites.push({
      id,
      name: place || id,
      country,
      openDay: inStudy(activeDay) ? activeDay : c.day,
      closeDay: null,
    });
  }
  const siteOpen = new Map(sites.map((s) => [s.id, s.openDay]));

  // --- participants -----------------------------------------------------------
  const subjRows = rowsByEvent('Raw_SUBJ');
  const enrollRows = rowsByParticipant('Raw_ENROLL');
  const randRows = rowsByParticipant('Raw_Randomization');
  const compRows = rowsByParticipant('Raw_STUDCOMP');
  const deathRows = rowsByParticipant('Raw_Death');
  // milestone events per participant path: the first of each type
  const milestone = new Map();
  for (const c of candidates.values()) {
    const type = c.raw.event_type;
    if (c.path.participant === null || !['enrollment', 'randomization', 'study_end', 'death'].includes(type)) continue;
    let m = milestone.get(c.path.participant);
    if (!m) milestone.set(c.path.participant, (m = {}));
    if (m[type] === undefined || c.day < m[type]) m[type] = c.day;
  }

  const participantEvents = Array.from(candidates.values()).filter(
    (c) => c.raw.event_type === 'participant' && c.path.participant === c.raw.event_id && siteIdByPath.has(c.path.site),
  );
  participantEvents.sort(
    (a, b) => segmentNumber(a.raw.event_id) - segmentNumber(b.raw.event_id) || (a.raw.event_id < b.raw.event_id ? -1 : 1),
  );
  const participantIdByPath = new Map();
  const participantIds = new Set();
  const participants = [];
  const adjusted = { screenDayToSiteOpen: 0, enrollDayToScreenDay: 0, randDayToEnrollDay: 0, endDayToLastMilestone: 0 };
  let endedWithoutRow = 0; // a study-end sign with no usable outcome or day: kept ongoing
  let screeningWithoutDecision = 0;
  for (const c of participantEvents) {
    const pathId = c.raw.event_id;
    const site = siteIdByPath.get(c.path.site);
    const subj = subjRows.get(pathId);
    const segment = pathId.split('/').pop();
    let id = subj && typeof subj.subjid === 'string' && subj.subjid !== '' ? subj.subjid : segment;
    if (participantIds.has(id)) id = pathId;
    participantIds.add(id);
    const m = milestone.get(pathId) || {};
    const enroll = enrollRows.get(pathId);
    const rand = randRows.get(pathId);
    const comp = compRows.get(pathId);
    const death = deathRows.get(pathId);
    const pick = (eventDay, rowDate) => (inStudy(eventDay) ? eventDay : inStudy(dayOf(rowDate)) ? dayOf(rowDate) : null);

    let screenDay = c.day;
    if (screenDay < siteOpen.get(site)) {
      screenDay = siteOpen.get(site);
      adjusted.screenDayToSiteOpen += 1;
    }
    const p = { id, site, screenDay, enrollDay: null, randDay: null, arm: null, endDay: null, outcome: 'ongoing' };

    const enrolled = enroll ? enroll.enrollyn === 'Y' : rand !== undefined || m.randomization !== undefined;
    const screenFailed = enroll ? enroll.enrollyn === 'N' : false;
    if (screenFailed) {
      p.outcome = 'screen-failed';
      const decided = pick(m.enrollment, enroll.enroll_dt) ?? screenDay;
      if (decided < screenDay) adjusted.endDayToLastMilestone += 1;
      p.endDay = Math.max(screenDay, decided);
    } else if (enrolled) {
      const enrollDay = pick(m.enrollment, enroll && enroll.enroll_dt) ?? screenDay;
      if (enrollDay < screenDay) adjusted.enrollDayToScreenDay += 1;
      p.enrollDay = Math.max(screenDay, enrollDay);
      const randDay = pick(m.randomization, rand && rand.rgmn_dt);
      if (randDay !== null) {
        if (randDay < p.enrollDay) adjusted.randDayToEnrollDay += 1;
        p.randDay = Math.max(p.enrollDay, randDay);
        p.arm = rand && typeof rand.arm === 'string' && rand.arm !== '' ? rand.arm : null;
      }
      const diedDay = pick(m.death, death && death.death_dt);
      const compDay = pick(m.study_end, comp && comp.compdt);
      let endDay = null;
      if (death || m.death !== undefined || (comp && comp.compreas === 'Death')) {
        p.outcome = 'died';
        endDay = diedDay ?? compDay;
      } else if (comp && comp.compyn === 'Y') {
        p.outcome = 'completed';
        endDay = compDay;
      } else if (comp && comp.compyn === 'N') {
        p.outcome = 'withdrew';
        endDay = compDay;
      } else if (m.study_end !== undefined) {
        endedWithoutRow += 1;
      }
      if (p.outcome !== 'ongoing') {
        if (endDay === null) {
          // an ending with no usable day: keep them on study
          p.outcome = 'ongoing';
          endedWithoutRow += 1;
        } else {
          const last = Math.max(p.screenDay, p.enrollDay, p.randDay ?? 0);
          if (endDay < last) adjusted.endDayToLastMilestone += 1;
          p.endDay = Math.max(endDay, last);
        }
      }
    } else {
      screeningWithoutDecision += 1;
    }
    participantIdByPath.set(pathId, id);
    participants.push(p);
  }

  // --- events, second pass: site, participant and parent ------------------------
  const kept = new Map();
  for (const c of candidates.values()) {
    let site = null;
    let participant = null;
    if (c.path.site !== null) {
      site = siteIdByPath.get(c.path.site);
      if (site === undefined) {
        droppedEvents.unknownSite += 1;
        continue;
      }
    }
    if (c.path.participant !== null) {
      participant = participantIdByPath.get(c.path.participant);
      if (participant === undefined) {
        droppedEvents.unknownParticipant += 1;
        continue;
      }
    }
    kept.set(c.raw.event_id, { c, site, participant });
  }
  const events = [];
  for (const [id, { c, site, participant }] of kept) {
    const raw = c.raw;
    let parent = null;
    const given = typeof raw.parent_id === 'string' && raw.parent_id !== '' ? raw.parent_id : null;
    const fits = (pid) => pid !== id && kept.has(pid) && kept.get(pid).c.day <= c.day;
    if (given !== null && fits(given)) {
      parent = given;
    } else if (given !== null) {
      if (kept.has(given)) parentsLater += 1;
      else parentsMissing += 1;
      // the nearest ancestor on the event's path that is kept and not later
      const parts = id.split('/');
      for (let i = parts.length - 1; i > 0 && parent === null; i -= 1) {
        const pid = parts.slice(0, i).join('/');
        if (fits(pid)) parent = pid;
      }
    }
    const e = {
      id,
      parent,
      type: typeof raw.event_type === 'string' && raw.event_type !== '' ? raw.event_type : 'event',
      workflow: typeof raw.workflow === 'string' && raw.workflow !== '' ? raw.workflow : 'unknown',
      day: c.day,
      participant,
      site,
    };
    if (given !== null && parent !== given) e.sourceParent = given;
    events.push(e);
  }

  // --- tables -----------------------------------------------------------------
  const tables = {};
  const tableInfo = {};
  const droppedRows = {};
  const skippedTables = [];
  let droppedRowsTotal = 0;
  for (const t of tableList) {
    const name = t.id;
    if (typeof name !== 'string' || !TABLE_NAME_PATTERN.test(name) || Object.hasOwn(tables, name)) {
      skippedTables.push(String(name));
      continue;
    }
    const columns = [];
    const colIndex = new Map();
    const rows = [];
    let dropped = 0;
    for (const r of t.records) {
      if (!isObject(r)) {
        dropped += 1;
        continue;
      }
      // columns come from every record, kept or not
      for (const k of Object.keys(r)) {
        if (!colIndex.has(k)) {
          colIndex.set(k, columns.length);
          columns.push(k);
        }
      }
      const entered = r[DAY_COLUMN];
      if (!kept.has(r[EVENT_ID_COLUMN]) || (entered != null && !inStudy(exactDayOf(entered)))) {
        dropped += 1;
        continue;
      }
      const row = new Array(columns.length).fill(null);
      for (const k of Object.keys(r)) row[colIndex.get(k)] = r[k] === undefined ? null : r[k];
      rows.push(row);
    }
    // rows read before a later row added a column get null for it
    for (const row of rows) while (row.length < columns.length) row.push(null);
    if (!colIndex.has(EVENT_ID_COLUMN)) {
      if (t.records.length > 0) {
        skippedTables.push(name);
        continue;
      }
      // an empty table still names its event column
      columns.push(EVENT_ID_COLUMN);
      colIndex.set(EVENT_ID_COLUMN, 0);
    }
    const rowsTotal = Number.isInteger(t.rows_total) && t.rows_total >= t.records.length ? t.rows_total : t.records.length;
    const trimmed = trimmedList.includes(name) || rowsTotal > t.records.length;
    const table = { columns, rows, eventIdColumn: EVENT_ID_COLUMN };
    if (colIndex.has(DAY_COLUMN)) table.dayColumn = DAY_COLUMN;
    table.rowsTotal = rowsTotal;
    table.trimmed = trimmed;
    tables[name] = table;
    tableInfo[name] = { rowsTotal, records: t.records.length, rows: rows.length, trimmed };
    if (dropped > 0) {
      droppedRows[name] = dropped;
      droppedRowsTotal += dropped;
    }
  }

  // --- meta -------------------------------------------------------------------
  const version = typeof prebuilt.version === 'string' ? prebuilt.version : 'unknown';
  const seed = typeof prebuilt.seed === 'number' || typeof prebuilt.seed === 'string' ? prebuilt.seed : 0;
  const studyId = typeof params.study_id === 'string' && params.study_id !== '' ? params.study_id : 'datasim study';
  const title = typeof options.title === 'string' && options.title !== '' ? options.title : `${studyId} (datasim ${version}, seed ${seed})`;
  const logTotal = Number.isInteger(log.rows_total) && log.rows_total >= log.records.length ? log.rows_total : log.records.length;
  const droppedEventsTotal = Object.values(droppedEvents).reduce((a, b) => a + b, 0);

  return {
    meta: {
      title,
      seed,
      startDate,
      endDay,
      source: `datasim ${version} (${DATASIM_FORMAT}), seed ${seed}, as of ${prebuilt.as_of}; simulated data`,
      sourceInfo: {
        name: 'datasim',
        version,
        format: DATASIM_FORMAT,
        seed,
        asOf: prebuilt.as_of,
        rowLimit: Number.isInteger(prebuilt.row_limit) ? prebuilt.row_limit : null,
        trimmed: trimmedList.slice(),
        tables: tableInfo,
        eventLog: { rowsTotal: logTotal, records: log.records.length, kept: events.length, trimmed: trimmedList.includes('event_log') || logTotal > log.records.length },
        droppedRows,
        droppedRowsTotal,
        droppedEvents,
        droppedEventsTotal,
        parentsMissing,
        parentsLater,
        skippedTables,
        participantsKeptOngoing: endedWithoutRow,
        participantsScreeningWithoutDecision: screeningWithoutDecision,
        adjusted,
      },
    },
    sites,
    participants,
    events,
    tables,
    snapshots: options.snapshots === 'monthly' ? monthlyDays(startDate, endDay) : [],
  };
}
