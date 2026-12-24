/**
 * The study.portfolio adapter: turn a study kept as a folder of tables (format
 * `study.portfolio/index/1`) into a study object (v0, see `core/study.js`).
 *
 * The layout is provisional. It is written down in jwildfire/study.viz,
 * docs/FOLDER_STUDY.md at 31bae8cee866d5018c879455b5e11c0265ba59aa: an
 * `index.json` that lists dated snapshots, their folders and every table with
 * its rows, columns, bytes and sha256, and one CSV file per table.
 *
 * The adapter fetches nothing: it asks its caller for each file's text. It uses
 * no DOM, no clock and no randomness, and the same files always give the same
 * study.
 *
 * The rules:
 *
 * - Tables: every table of the snapshot's `1_raw` folder, and no other file.
 *   They must be sim.data's raw tables, each with its columns `event_id` and
 *   `entered_dt`. Cells are text as the file has it, or null.
 * - Days: day 0 is the day the `Raw_STUDY` row was entered, which is sim.data's
 *   start date. The study ends on the snapshot's date. `snapshots` holds the
 *   days of the index's snapshots up to that date.
 * - Events: the folder has no event log, so the events are read back from the
 *   rows. An `event_id` is a path (`study/site:1/participant:14/ae:1`): its last
 *   part gives the type and the path before it the parent. The day is the row's
 *   own date (`EVENT_TABLES`), else its `entered_dt`; an eligibility criterion
 *   (`Raw_IE`) has no date of its own and is dated as its participant, as
 *   sim.data dates it. A lab panel writes no row; it is made from its labs' ids
 *   and dated as they are.
 * - What happened but was not entered by the snapshot's date has no row, so it
 *   is not in the study: a participant whose death is not entered yet is still
 *   on study. No event is made for it, even where another row's id names it.
 * - Everything after that (sites, participants, outcomes, arms, relinked
 *   parents, what is dropped and counted) is `core/datasim.js`'s work, by its
 *   rules. The arm is `Raw_Randomization.arm` as it is written: `Blinded` while
 *   the study's treatment codes are held.
 * - The index holds no seed, so `meta.seed` is 0 and `meta.sourceInfo.seed` null.
 *
 * @module adapter/portfolio
 */

import { parseDate } from '../core/study.js';
import { DATASIM_FORMAT, fromDatasimPrebuilt } from '../core/datasim.js';

/**
 * The index format this adapter reads.
 * @type {string}
 */
export const PORTFOLIO_FORMAT = 'study.portfolio/index/1';

const DAY_MS = 86400000;
const RAW_FOLDER = '1_raw';
const TABLE_ID_PATTERN = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;

// the provisional limits FOLDER_STUDY.md gives a reader, checked before any file is asked for
const MIB = 1024 * 1024;
const MAX_TABLES = 500;
const MAX_TABLE_MIB = 64;
// and some of our own: a row is made into an object with a property for each column
const MAX_COLUMNS = 1000;
// Memory goes by the rows and the values (rows times columns) as well as the bytes: each row becomes an
// object and an event, each value a string, and an id's path is copied. sim.data's tables take about 14
// bytes a value and 134 a row, so an honest one reaches 64 MiB at about 4.8 million values, and an honest
// study 750,000 rows at about 96 MiB. So 128 MiB in all is enough, and tighter than the 256 MiB
// FOLDER_STUDY.md gives. A study of 1,000 people over two years has 372,000 rows and 3.5 million values.
const MAX_ALL_MIB = 128;
const MAX_ALL_ROWS = 750000;
const MAX_TABLE_VALUES = 5000000;
const MAX_ALL_VALUES = 10000000;
// Every step up an event id's path is looked for on its own, so the time goes by the square of its parts:
// one id of 40,000 parts, 0.15 MiB, took 11 seconds. The same study of 1,000 people has 9 at most.
const MAX_ID_PARTS = 50;
const TOO_DEEP = new RegExp(`^(?:[^/]*/){${MAX_ID_PARTS}}`);

const FATAL_AE = 'Raw_AE of a death';

/**
 * The tables whose events carry a date of their own or a workflow other than
 * `raw_<table>`. An event with rows in several tables is read from the first: a
 * visit's vital signs and response have the visit's own id. The events are listed
 * in this order, so parents come before their children. For that the adverse event
 * a death writes, sim.data's fatal one, has its own place.
 */
const EVENT_TABLES = new Map([
  ['Raw_STUDY', { workflow: 'study' }],
  ['Raw_SITE', { workflow: 'site' }],
  ['Raw_SUBJ', { workflow: 'participant' }],
  ['Raw_IE', {}],
  ['Raw_Baseline', { date: 'scan_dt' }],
  ['Raw_ENROLL', { date: 'enroll_dt', workflow: 'enrollment' }],
  ['Raw_Randomization', { date: 'rgmn_dt' }],
  ['Raw_VISIT', { date: 'visit_dt', workflow: 'visit' }],
  ['Raw_LB', { date: 'lb_dt' }],
  ['Raw_PK', { date: 'pkdat' }],
  ['Raw_EG', { date: 'eg_dt' }],
  ['Raw_QS', { date: 'qs_dt' }],
  ['Raw_SDRGCOMP', { date: 'treatment_end_dt', workflow: 'treatment_end' }],
  ['Raw_AE', { date: 'aest_dt', workflow: 'adverse_event' }],
  ['Raw_ConMeds', { date: 'cmst_dt', workflow: 'conmed' }],
  ['Raw_PD', { date: 'deviationdate' }],
  ['Raw_AntiCancer', { date: 'cmst_dt' }],
  ['Raw_STUDCOMP', { date: 'study_end_dt', workflow: 'study_end' }],
  ['Raw_Consents', { date: 'cons_dt' }],
  ['Raw_Death', { date: 'death_dt', workflow: 'death' }],
  [FATAL_AE, { date: 'aest_dt', workflow: 'raw_ae' }],
  ['Raw_DATAENT', { workflow: 'data_entry' }],
  ['Raw_DATACHG', {}],
  ['Raw_QUERY', { workflow: 'data_query' }],
]);

function isObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}
function isCount(v) {
  return Number.isSafeInteger(v) && v >= 0;
}

/** A value from a file, quoted and cut short for a message. */
function said(value) {
  const text = typeof value === 'string' ? value : String(JSON.stringify(value));
  return JSON.stringify(text.length > 80 ? `${text.slice(0, 80)}...` : text);
}

/**
 * Read a CSV file by the rules study.portfolio writes them with (`table_csv` in
 * its `portfolio/run.R`): the first line names the columns, a value with a
 * comma, a quote or a line break is quoted with its quotes doubled, an empty
 * field is a missing value (null), `""` is an empty text, and every line ends
 * with `\n`. Every other value is text as written. Anything else is refused.
 *
 * @param {string} text
 * @param {string[]} [expected]  The columns the file must have. One that has others is refused
 *   at the first that differs, before any row is read.
 * @param {number} [expectedRows]  The most rows the file may have, its header not counted (default:
 *   any number). One that has more is refused where the first row too many starts.
 * @returns {{columns: string[], rows: Array<Array<?string>>}}
 * @throws {Error}  Saying which row of the file is wrong, and how.
 */
export function parseTable(text, expected, expectedRows = Infinity) {
  const cell = /(?:"([^"]*(?:""[^"]*)*)"|([^",\r\n]*))([,\n])/y;
  const lines = [];
  let line = [];
  if (!text.endsWith('\n')) throw new Error('it does not end with a whole line');
  while (cell.lastIndex < text.length) {
    // checked before the row is read, so none of it is; lines holds the header too
    if (line.length === 0 && lines.length > expectedRows) throw new Error(`it has more than the ${expectedRows} rows the index lists`);
    const m = cell.exec(text);
    if (m === null) {
      throw new Error(`${lines.length === 0 ? 'the header' : `row ${lines.length}`} is not plain CSV: a quote or a line end is out of place`);
    }
    const value = m[1] !== undefined ? m[1].replaceAll('""', '"') : m[2] === '' ? null : m[2];
    line.push(value);
    const ends = m[3] === '\n';
    // checked value by value, so a line that is too long is not read to its end
    if (lines.length === 0) {
      if (expected && (value !== expected[line.length - 1] || (ends && line.length < expected.length))) {
        throw new Error('its columns are not the ones the index lists');
      }
    } else if (line.length > lines[0].length || (ends && line.length < lines[0].length)) {
      throw new Error(`row ${lines.length} does not have one value for each of the ${lines[0].length} columns`);
    }
    if (!ends) continue;
    lines.push(line);
    line = [];
  }
  const columns = lines.shift();
  if (columns.some((c) => !c)) throw new Error('a column has no name');
  if (new Set(columns).size !== columns.length) throw new Error('two columns have the same name');
  return { columns, rows: lines };
}

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

/**
 * The SHA-256 checksum of some bytes (FIPS 180-4). The browser's own is not
 * used because a page served over plain http from another machine has none.
 *
 * @param {Uint8Array} bytes
 * @returns {string}  64 lower-case hex digits.
 */
export function sha256(bytes) {
  const size = ((bytes.length + 8) >> 6) * 64 + 64;
  const padded = new Uint8Array(size);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(size - 8, Math.floor(bytes.length / 0x20000000));
  view.setUint32(size - 4, (bytes.length << 3) >>> 0);
  const hash = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const w = new Uint32Array(64);
  const turn = (x, n) => (x >>> n) | (x << (32 - n));
  for (let at = 0; at < size; at += 64) {
    for (let i = 0; i < 16; i += 1) w[i] = view.getUint32(at + i * 4);
    for (let i = 16; i < 64; i += 1) {
      const x = w[i - 15];
      const y = w[i - 2];
      w[i] = w[i - 16] + (turn(x, 7) ^ turn(x, 18) ^ (x >>> 3)) + w[i - 7] + (turn(y, 17) ^ turn(y, 19) ^ (y >>> 10));
    }
    let [a, b, c, d, e, f, g, h] = hash;
    for (let i = 0; i < 64; i += 1) {
      const t1 = (h + (turn(e, 6) ^ turn(e, 11) ^ turn(e, 25)) + ((e & f) ^ (~e & g)) + SHA256_K[i] + w[i]) | 0;
      const t2 = ((turn(a, 2) ^ turn(a, 13) ^ turn(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      h = g;
      g = f;
      f = e;
      e = (d + t1) | 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) | 0;
    }
    [a, b, c, d, e, f, g, h].forEach((x, i) => {
      hash[i] += x;
    });
  }
  return Array.from(hash, (x) => x.toString(16).padStart(8, '0')).join('');
}

/** The raw tables the index lists for one snapshot, each entry checked. */
function rawTablesOf(index, date) {
  if (!isObject(index) || index.format !== PORTFOLIO_FORMAT) {
    throw new Error(`This study's index has the format ${said(isObject(index) ? index.format : index)}; only ${PORTFOLIO_FORMAT} can be read.`);
  }
  const snapshots = index.snapshots;
  const dates = Array.isArray(snapshots) ? snapshots.map((s) => (isObject(s) ? s.date : null)) : [];
  if (dates.length === 0 || dates.some((d, i) => Number.isNaN(parseDate(d)) || (i > 0 && !(d > dates[i - 1])))) {
    throw new Error("This study's index must list its snapshots by date (YYYY-MM-DD), oldest first and one to a date.");
  }
  const asOf = date ?? dates.at(-1);
  const at = dates.indexOf(asOf);
  if (at < 0) throw new Error(`This study has no snapshot dated ${said(asOf)}. Its snapshots run from ${dates[0]} to ${dates.at(-1)}.`);
  const folders = Array.isArray(snapshots[at].folders) ? snapshots[at].folders : [];
  const [raw, another] = folders.filter((f) => isObject(f) && f.path === RAW_FOLDER);
  if (another) throw new Error(`The snapshot of ${asOf} lists the folder ${RAW_FOLDER} more than once.`);
  if (!raw || !Array.isArray(raw.tables) || raw.tables.length === 0) {
    throw new Error(`The snapshot of ${asOf} has no raw tables (folder ${RAW_FOLDER}), and a study is drawn day by day from those.`);
  }
  if (raw.tables.length > MAX_TABLES) {
    throw new Error(`The snapshot of ${asOf} lists ${raw.tables.length} raw tables, and at most ${MAX_TABLES} can be read.`);
  }
  const ids = new Set();
  let bytes = 0;
  let rows = 0;
  let values = 0;
  for (const t of raw.tables) {
    const id = isObject(t) ? t.id : t;
    const good =
      isObject(t) && typeof id === 'string' && TABLE_ID_PATTERN.test(id) && !ids.has(id) && t.file === `${id}.csv` &&
      isCount(t.rows) && isCount(t.bytes) && Array.isArray(t.columns) && /^[0-9a-f]{64}$/.test(t.sha256);
    if (!good) {
      throw new Error(`The index's entry for the raw table ${said(id)} is not usable: it needs its own id (letters, digits and _, 64 at most), the file <id>.csv, rows, columns, bytes and sha256.`);
    }
    if (t.columns.length > MAX_COLUMNS) throw new Error(`The raw table ${id} has ${t.columns.length} columns, and at most ${MAX_COLUMNS} can be read.`);
    const odd = t.columns.findIndex((c) => typeof c !== 'string' || c === '');
    if (odd >= 0) throw new Error(`The index's entry for the raw table ${id} lists the column ${said(t.columns[odd])}, and a column's name must be a text that is not empty.`);
    for (const c of ['event_id', 'entered_dt']) {
      if (!t.columns.includes(c)) throw new Error(`The raw table ${id} has no column ${c}; only raw tables made by sim.data can be drawn.`);
    }
    if (t.bytes > MAX_TABLE_MIB * MIB) throw new Error(`The raw table ${id} is over ${MAX_TABLE_MIB} MiB, the most that can be read.`);
    const size = t.rows * t.columns.length;
    if (size > MAX_TABLE_VALUES) throw new Error(`The raw table ${id} has ${size} values (rows times columns), and at most ${MAX_TABLE_VALUES} can be read.`);
    ids.add(id);
    bytes += t.bytes;
    rows += t.rows;
    values += size;
  }
  if (bytes > MAX_ALL_MIB * MIB) throw new Error(`The raw tables of ${asOf} are over ${MAX_ALL_MIB} MiB in all, the most that can be read.`);
  if (rows > MAX_ALL_ROWS) throw new Error(`The raw tables of ${asOf} have ${rows} rows in all, and at most ${MAX_ALL_ROWS} can be read.`);
  if (values > MAX_ALL_VALUES) throw new Error(`The raw tables of ${asOf} have ${values} values (rows times columns) in all, and at most ${MAX_ALL_VALUES} can be read.`);
  for (const id of ['Raw_STUDY', 'Raw_SITE', 'Raw_SUBJ']) {
    if (!ids.has(id)) throw new Error(`The snapshot of ${asOf} has no table ${id}, and the study cannot be drawn without it.`);
  }
  return { asOf, dates: dates.slice(0, at + 1), entries: raw.tables };
}

/** Read one file's text into rows, refusing one that is not the file the index lists. */
function checkedTable(entry, path, text) {
  const refuse = (why) => {
    throw new Error(`${path} ${why}.`);
  };
  if (typeof text !== 'string') refuse('was not given as text');
  const bytes = new TextEncoder().encode(text);
  if (bytes.length !== entry.bytes) refuse(`has ${bytes.length} bytes, but the index says ${entry.bytes}`);
  if (sha256(bytes) !== entry.sha256) refuse('does not match its sha256 in the index');
  let table;
  try {
    table = parseTable(text, entry.columns, entry.rows);
  } catch (err) {
    refuse(`could not be read: ${err.message}`);
  }
  if (table.rows.length !== entry.rows) refuse(`has ${table.rows.length} rows, but the index says ${entry.rows}`);
  const at = table.columns.indexOf('event_id');
  const deep = table.rows.find((r) => r[at] !== null && TOO_DEEP.test(r[at]));
  if (deep) refuse(`has the event id ${said(deep[at])}, and one of more than ${MAX_ID_PARTS} parts cannot be read`);
  // fromEntries makes a plain property of any name, __proto__ too
  return { id: entry.id, records: table.rows.map((r) => Object.fromEntries(table.columns.map((c, i) => [c, r[i]]))) };
}

/**
 * The parent's id and the type in an event id. The last part starts at the last
 * `/` with a `word:` after it, since a score's name may hold a `/` of its own.
 */
function readId(id) {
  const [, parent = null, type = id] = /^(.*)\/([a-z_]+):/s.exec(id) ?? [];
  return { parent, type };
}

/** The event log the rows' ids and dates give. */
function eventLogFrom(tables) {
  const byId = new Map(tables.map((t) => [t.id, t.records]));
  const screened = new Map(byId.get('Raw_SUBJ').map((r) => [r.event_id, r.entered_dt]));
  const isFatal = (r) => /\/death:[^/]*\/[^/]*$/.test(r.event_id);
  const ae = byId.get('Raw_AE') ?? [];
  byId.set('Raw_AE', ae.filter((r) => !isFatal(r))).set(FATAL_AE, ae.filter(isFatal));
  const events = new Map();
  const add = (id, day, workflow) => {
    if (events.has(id)) return;
    const { parent, type } = readId(id);
    events.set(id, { event_id: id, parent_id: parent, event_type: type, workflow, event_dt: day });
  };
  const others = tables.map((t) => t.id).filter((id) => !EVENT_TABLES.has(id));
  for (const name of [...EVENT_TABLES.keys(), ...others]) {
    const { date = 'entered_dt', workflow = name.toLowerCase() } = EVENT_TABLES.get(name) ?? {};
    for (const r of byId.get(name) ?? []) {
      const id = r.event_id;
      if (id === null) continue;
      const { parent } = readId(id);
      const day = (name === 'Raw_IE' ? screened.get(parent) : r[date]) ?? r.entered_dt;
      if (name === 'Raw_LB' && /\/lab_panel:[^/]*$/.test(parent)) add(parent, day, 'lab_panel');
      add(id, day, workflow);
    }
  }
  return Array.from(events.values());
}

/**
 * Read one snapshot of a study.portfolio study into a study object.
 *
 * @param {object} index  The study's `index.json`, already parsed.
 * @param {function(string, {bytes: number}): (string|Promise<string>)} readTable  Gives the text
 *   of one CSV file from its path in the study's folder, such as
 *   `snapshots/2024-12-31/1_raw/Raw_AE.csv`. `bytes` is the size the index gives: the host should
 *   stop reading past it, since the size is checked here only once the whole text is given.
 * @param {object} [options]
 * @param {string} [options.date]  The snapshot to read, as `YYYY-MM-DD` (default: the last).
 * @param {string} [options.title]  The study title (default: the index's name, else its study id).
 * @returns {Promise<object>}  A study object (v0) that passes `validateStudy`, with the counts
 *   of what was dropped or relinked in `meta.sourceInfo`.
 * @throws {Error}  (By the promise.) When the index cannot be read or a file is not the one it
 *   lists, in a sentence that names it.
 */
export async function readPortfolioStudy(index, readTable, options = {}) {
  const { asOf, dates, entries } = rawTablesOf(index, options.date);
  const tables = await Promise.all(
    entries.map(async (entry) => {
      const path = `snapshots/${asOf}/${RAW_FOLDER}/${entry.file}`;
      return checkedTable(entry, path, await readTable(path, { bytes: entry.bytes }));
    }),
  );
  const [first] = tables.find((t) => t.id === 'Raw_STUDY').records;
  const startDate = first && first.entered_dt;
  if (!(parseDate(startDate) <= parseDate(asOf))) {
    throw new Error(`The snapshot of ${asOf} has no start date: the first row of Raw_STUDY must be entered on a date on or before it.`);
  }

  const text = (v) => (typeof v === 'string' && v !== '' ? v : null);
  const studyId = text(index.study_id) ?? 'study.portfolio study';
  const note = isObject(index.source) ? text(index.source.note) : null;
  const study = fromDatasimPrebuilt(
    {
      format: DATASIM_FORMAT,
      params: { start_dt: startDate, study_id: studyId },
      as_of: asOf,
      tables,
      event_log: { records: eventLogFrom(tables) },
    },
    { title: options.title || text(index.name) || studyId },
  );
  study.meta.source = `study.portfolio study ${studyId}, snapshot of ${asOf}${note ? `. ${note}` : ''}`;
  Object.assign(study.meta.sourceInfo, { name: 'study.portfolio', version: null, format: PORTFOLIO_FORMAT, seed: null, studyId, note });
  study.snapshots = dates.map((d) => (parseDate(d) - parseDate(startDate)) / DAY_MS).filter((d) => d >= 0);
  return study;
}
