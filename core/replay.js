/**
 * A seekable replay over a study.
 *
 * `createReplay(study)` indexes the study once. `at(day)` then answers "what
 * did the study look like at the end of this day?" for any day, in any order.
 * Nothing is carried from one call to the next, so jumping straight to a day
 * gives exactly what stepping to it would.
 *
 * Rows count from their event's day, or, in a table that names a `dayColumn`,
 * from the date in that column (an empty cell falls back to the event's day).
 *
 * Cost per call: statuses are a direct function of each participant's
 * milestone days (one pass over participants, which the returned Map needs
 * anyway); row counts and enrollment per site are binary searches in sorted
 * per-table and per-site day arrays; the phase and the day's events are array
 * lookups.
 *
 * Participant status on a day (see {@link statusOf}):
 *
 * - `waiting` before `screenDay`;
 * - `screening` from `screenDay` until enrolled (or, for a screen failure, until `endDay`);
 * - `screen-failed` from `endDay` for a screen failure;
 * - `enrolled` from `enrollDay` until `randDay`;
 * - `on-treatment` from `randDay` until `endDay`;
 * - `completed`, `withdrew` or `died` (the outcome) from `endDay`.
 *
 * Study phase on a day (see {@link phaseBounds}), with these boundaries taken
 * from the data:
 *
 * - first screening: the earliest `screenDay`;
 * - last recruitment: the latest enrollment day or screen-failure end day
 *   (open-ended while anyone is still screening);
 * - last treatment: the latest end of treatment among enrolled participants,
 *   being the day of their `treatment_end` event, or their `endDay` if they
 *   have none (open-ended while anyone enrolled is still on study);
 * - last activity: the later of the last `endDay` of an enrolled participant
 *   (open-ended while anyone is on study) and the day of the last event.
 *
 * The phase is `start-up` before first screening, `enrolling` up to and
 * including last recruitment, `treatment` up to last treatment, `follow-up` up
 * to last activity, and `closed` after it. The phases are tested in that order,
 * so the phase never goes backwards as the day grows, even when the boundaries
 * fall out of order. A study with no participants stays in `start-up`.
 *
 * The study's last day (`meta.endDay`) is `closed` whenever nothing is
 * open-ended (no one still screening or on study), even if the last activity
 * falls on that day. Simulated studies usually end on their last data day, and
 * without this rule they would never be seen closed.
 *
 * @module core/replay
 */

import { validateStudy, dateOf, dayOfDate } from './study.js';

/**
 * The study phases, in order.
 * @type {ReadonlyArray<'start-up'|'enrolling'|'treatment'|'follow-up'|'closed'>}
 */
export const PHASES = Object.freeze(['start-up', 'enrolling', 'treatment', 'follow-up', 'closed']);

/**
 * A participant's status at the end of a day.
 *
 * @param {{screenDay: number, enrollDay: ?number, randDay: ?number, endDay: ?number, outcome: string}} p
 * @param {number} day
 * @returns {'waiting'|'screening'|'screen-failed'|'enrolled'|'on-treatment'|'completed'|'withdrew'|'died'}
 */
export function statusOf(p, day) {
  if (day < p.screenDay) return 'waiting';
  if (p.outcome === 'screen-failed') {
    return p.endDay != null && day >= p.endDay ? 'screen-failed' : 'screening';
  }
  if (p.enrollDay == null || day < p.enrollDay) return 'screening';
  if (p.endDay != null && day >= p.endDay && p.outcome !== 'ongoing') return p.outcome;
  if (p.randDay != null && day >= p.randDay) return 'on-treatment';
  return 'enrolled';
}

/**
 * Work out the phase boundaries of a study (see the module notes).
 * `Infinity` means open-ended.
 *
 * @param {object} study  A valid study.
 * @returns {{firstScreen: number, lastRecruit: number, lastTreatment: number, lastActivity: number}}
 */
export function phaseBounds(study) {
  const participants = study.participants;
  if (participants.length === 0) {
    return { firstScreen: Infinity, lastRecruit: Infinity, lastTreatment: Infinity, lastActivity: Infinity };
  }
  const treatmentEndEvent = new Map();
  let lastEventDay = -Infinity;
  for (const e of study.events) {
    if (e.day > lastEventDay) lastEventDay = e.day;
    if (e.type === 'treatment_end' && e.participant != null) {
      const prev = treatmentEndEvent.get(e.participant);
      if (prev === undefined || e.day < prev) treatmentEndEvent.set(e.participant, e.day);
    }
  }
  let firstScreen = Infinity;
  let lastRecruit = -Infinity;
  let lastTreatment = -Infinity;
  let lastOnStudy = -Infinity;
  for (const p of participants) {
    firstScreen = Math.min(firstScreen, p.screenDay);
    let recruit;
    if (p.enrollDay != null) recruit = p.enrollDay;
    else if (p.outcome === 'screen-failed' && p.endDay != null) recruit = p.endDay;
    else recruit = Infinity;
    lastRecruit = Math.max(lastRecruit, recruit);
    if (p.enrollDay != null) {
      const end = p.endDay != null ? p.endDay : Infinity;
      const tx = treatmentEndEvent.has(p.id) ? treatmentEndEvent.get(p.id) : end;
      lastTreatment = Math.max(lastTreatment, tx);
      lastOnStudy = Math.max(lastOnStudy, end);
    }
  }
  return {
    firstScreen,
    lastRecruit,
    lastTreatment,
    lastActivity: Math.max(lastOnStudy, lastEventDay),
  };
}

/**
 * The phase on a day, given the boundaries from {@link phaseBounds}.
 *
 * @param {ReturnType<typeof phaseBounds>} b
 * @param {number} day
 * @param {number} [lastDay]  The study's last day. When given, that day (and
 *   any later one) is `closed` once nothing is open-ended.
 * @returns {'start-up'|'enrolling'|'treatment'|'follow-up'|'closed'}
 */
export function phaseOn(b, day, lastDay) {
  if (day < b.firstScreen) return 'start-up';
  const settled = b.lastRecruit !== Infinity && b.lastTreatment !== Infinity && b.lastActivity !== Infinity;
  if (lastDay != null && day >= lastDay && settled) return 'closed';
  if (day <= b.lastRecruit) return 'enrolling';
  if (day <= b.lastTreatment) return 'treatment';
  if (day <= b.lastActivity) return 'follow-up';
  return 'closed';
}

/** Number of items in a sorted array that are <= value. */
function countUpTo(sorted, value) {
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
 * @typedef {object} DayState
 * @property {number} day                         The day asked for, clamped to the study.
 * @property {string} date                        Its date, `YYYY-MM-DD`.
 * @property {string} phase                       One of {@link PHASES}.
 * @property {Map<string, string>} statuses       Participant id to status.
 * @property {Record<string, number>} statusCounts  Participants per status (every status listed).
 * @property {Record<string, number>} counts       Rows written so far, per table.
 * @property {Record<string, number>} totals       Rows in the whole study, per table.
 * @property {Set<string>} openSites              Sites open on the day.
 * @property {Map<string, number>} enrolledBySite  Participants enrolled so far, per site (every site listed).
 * @property {object[]} events                    The events of the day, in study order.
 * @property {?number} snapshot                   The latest snapshot day at or before the day, or null.
 */

/**
 * @typedef {object} Replay
 * @property {object} study               The study it replays.
 * @property {number} firstDay            0.
 * @property {number} lastDay             `study.meta.endDay`.
 * @property {ReturnType<typeof phaseBounds>} bounds  Phase boundaries.
 * @property {(day: number) => DayState} at  The state at the end of a day.
 * @property {(day: number) => number} clampDay  Turn any number into a day of the study.
 */

/**
 * Index a study for replay.
 *
 * A site is open from its `openDay` up to, but not including, its `closeDay`.
 *
 * @param {object} study
 * @param {{validate?: boolean}} [options]
 *   `validate` (default true): check the study first and throw a TypeError
 *   listing the first problems if it is not valid.
 * @returns {Replay}
 */
export function createReplay(study, options = {}) {
  if (options.validate !== false) {
    const problems = validateStudy(study);
    if (problems.length > 0) {
      const shown = problems.slice(0, 5).join('; ');
      const more = problems.length > 5 ? `; and ${problems.length - 5} more` : '';
      throw new TypeError(`createReplay: invalid study: ${shown}${more}`);
    }
  }

  const lastDay = study.meta.endDay;
  const eventDay = new Map(study.events.map((e) => [e.id, e.day]));

  // events per day, in study order
  const eventsByDay = Array.from({ length: lastDay + 1 }, () => []);
  for (const e of study.events) eventsByDay[e.day].push(e);

  // row days per table, sorted
  const tableNames = Object.keys(study.tables).sort();
  const rowDays = new Map();
  const totals = {};
  for (const name of tableNames) {
    const t = study.tables[name];
    const col = t.columns.indexOf(t.eventIdColumn);
    const dayCol = t.dayColumn != null ? t.columns.indexOf(t.dayColumn) : -1;
    const rowDay = (r) => {
      if (dayCol >= 0 && r[dayCol] != null) {
        const d = dayOfDate(study, r[dayCol]);
        if (Number.isInteger(d)) return d;
      }
      return eventDay.get(r[col]);
    };
    const days = t.rows.map(rowDay).filter((d) => d !== undefined);
    days.sort((a, b) => a - b);
    rowDays.set(name, days);
    totals[name] = t.rows.length;
  }

  // enrollment days per site, sorted
  const enrollDays = new Map(study.sites.map((s) => [s.id, []]));
  for (const p of study.participants) {
    if (p.enrollDay != null && enrollDays.has(p.site)) enrollDays.get(p.site).push(p.enrollDay);
  }
  for (const list of enrollDays.values()) list.sort((a, b) => a - b);

  // phase per day
  const bounds = Object.freeze(phaseBounds(study));
  const phaseByDay = Array.from({ length: lastDay + 1 }, (_, d) => phaseOn(bounds, d, lastDay));

  const snapshots = study.snapshots.slice().sort((a, b) => a - b);

  function clampDay(day) {
    if (typeof day !== 'number' || Number.isNaN(day)) throw new TypeError('replay: day must be a number');
    if (day === -Infinity) return 0;
    if (day === Infinity) return lastDay;
    return Math.min(lastDay, Math.max(0, Math.floor(day)));
  }

  function at(dayIn) {
    const day = clampDay(dayIn);
    const statuses = new Map();
    const statusCounts = {
      waiting: 0,
      screening: 0,
      'screen-failed': 0,
      enrolled: 0,
      'on-treatment': 0,
      completed: 0,
      withdrew: 0,
      died: 0,
    };
    for (const p of study.participants) {
      const s = statusOf(p, day);
      statuses.set(p.id, s);
      statusCounts[s] += 1;
    }
    const counts = {};
    for (const name of tableNames) counts[name] = countUpTo(rowDays.get(name), day);
    const openSites = new Set();
    for (const s of study.sites) {
      if (s.openDay <= day && (s.closeDay == null || day < s.closeDay)) openSites.add(s.id);
    }
    const enrolledBySite = new Map();
    for (const [site, days] of enrollDays) enrolledBySite.set(site, countUpTo(days, day));
    const k = countUpTo(snapshots, day);
    return {
      day,
      date: dateOf(study, day),
      phase: phaseByDay[day],
      statuses,
      statusCounts,
      counts,
      totals: { ...totals },
      openSites,
      enrolledBySite,
      events: eventsByDay[day].slice(),
      snapshot: k > 0 ? snapshots[k - 1] : null,
    };
  }

  return { study, firstDay: 0, lastDay, bounds, at, clampDay };
}
