import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  validateStudy,
  dateOf,
  parseDate,
  rowsForEvent,
  eventsForParticipant,
  eventById,
  participantById,
  siteById,
  OUTCOMES,
  SITE_FLAGS,
  siteFlagAt,
} from '../core/study.js';
import { tinyStudy, EVENT_DATE_COLUMNS } from './fixtures/tiny-study.js';

test('the fixture is valid and has the promised shape', () => {
  const s = tinyStudy();
  assert.deepEqual(validateStudy(s), []);
  assert.equal(s.sites.length, 3);
  assert.equal(s.participants.length, 8);
  assert.ok(s.events.length >= 55 && s.events.length <= 75, `about 60 events, got ${s.events.length}`);
  assert.equal(s.snapshots.length, 2);
  for (const t of ['SUBJ', 'ENROLL', 'VISIT', 'Raw_AE', 'LB']) assert.ok(s.tables[t].rows.length > 0, t);
  const outcomes = new Set(s.participants.map((p) => p.outcome));
  for (const o of OUTCOMES) assert.ok(outcomes.has(o), `fixture has a participant with outcome ${o}`);
  // every participant event chain reaches the study event
  for (const e of s.events) {
    let cur = e;
    while (cur.parent) cur = eventById(s, cur.parent);
    assert.equal(cur.id, 'E001', e.id);
  }
  assert.match(s.meta.source, /made up/);
});

test('the fixture rows carry the date of the event that wrote them', () => {
  const s = tinyStudy();
  for (const [table, col] of Object.entries(EVENT_DATE_COLUMNS)) {
    const t = s.tables[table];
    const i = t.columns.indexOf(col);
    const e = t.columns.indexOf(t.eventIdColumn);
    for (const row of t.rows) {
      assert.equal(row[i], dateOf(s, eventById(s, row[e]).day), `${table} ${row[e]}`);
    }
  }
});

test('dateOf and parseDate', () => {
  const s = tinyStudy();
  assert.equal(dateOf(s, 0), '2027-01-04');
  assert.equal(dateOf(s, 28), '2027-02-01');
  assert.equal(dateOf(s, 120), '2027-05-04');
  assert.equal(dateOf(s, -4), '2026-12-31');
  assert.equal(dateOf(s, 2.9), '2027-01-06');
  assert.equal(dateOf(s, NaN), '');
  assert.equal(dateOf({ meta: { startDate: 'soon' } }, 1), '');
  // across a leap day
  assert.equal(dateOf({ meta: { startDate: '2028-02-28' } }, 1), '2028-02-29');
  assert.ok(Number.isNaN(parseDate('2027-02-30')));
  assert.ok(Number.isNaN(parseDate('2027-2-3')));
  assert.equal(parseDate('2027-01-04'), Date.UTC(2027, 0, 4));
});

test('rowsForEvent returns the rows an event wrote, with real columns', () => {
  const s = tinyStudy();
  const lb = rowsForEvent(s, 'E105');
  assert.equal(lb.length, 1);
  assert.equal(lb[0].table, 'LB');
  assert.deepEqual(lb[0].columns, s.tables.LB.columns);
  assert.equal(lb[0].rows.length, 2);
  assert.deepEqual(
    lb[0].rows.map((r) => r[lb[0].columns.indexOf('lbtstnam')]),
    ['Hemoglobin', 'ALT'],
  );
  assert.deepEqual(rowsForEvent(s, 'E109'), []); // a query that wrote nothing here
  assert.deepEqual(rowsForEvent(s, 'nope'), []);
  // returned arrays are copies
  lb[0].columns.push('x');
  assert.equal(rowsForEvent(s, 'E105')[0].columns.includes('x'), false);
});

test('eventsForParticipant returns events by day, then study order', () => {
  const s = tinyStudy();
  const ids = eventsForParticipant(s, 'P001').map((e) => e.id);
  assert.deepEqual(ids, ['E101', 'E102', 'E103', 'E104', 'E105', 'E106', 'E107', 'E108', 'E109', 'E110', 'E111', 'E112']);
  const days = eventsForParticipant(s, 'P004').map((e) => e.day);
  assert.deepEqual(days, days.slice().sort((a, b) => a - b));
  assert.deepEqual(eventsForParticipant(s, 'P999'), []);
  let total = 0;
  for (const p of s.participants) total += eventsForParticipant(s, p.id).length;
  assert.equal(total, s.events.filter((e) => e.participant).length);
});

test('lookups', () => {
  const s = tinyStudy();
  assert.equal(participantById(s, 'P004').outcome, 'died');
  assert.equal(participantById(s, 'nope'), null);
  assert.equal(siteById(s, 'S02').name, 'Site Bravo');
  assert.equal(siteById(s, 'nope'), null);
  assert.equal(eventById(s, 'E410').type, 'death');
  assert.equal(eventById(s, 'nope'), null);
});

/** Apply a change to a fresh fixture and return the problems. */
function problemsAfter(change) {
  const s = tinyStudy();
  change(s);
  return validateStudy(s);
}

test('validateStudy finds broken inputs', () => {
  const cases = [
    ['not an object', () => null, /study: must be an object/],
    ['meta missing', (s) => delete s.meta, /^meta: must be an object/],
    ['bad start date', (s) => (s.meta.startDate = '2027-13-01'), /meta\.startDate/],
    ['negative end day', (s) => (s.meta.endDay = -1), /meta\.endDay/],
    ['duplicate site', (s) => (s.sites[1].id = 'S01'), /sites\[1\]\.id: duplicate/],
    ['site closes before opening', (s) => (s.sites[1].closeDay = 2), /sites\[1\]\.closeDay: is before openDay/],
    ['unknown site', (s) => (s.participants[0].site = 'S09'), /participants\[0\]\.site: unknown site/],
    ['screened before site opened', (s) => (s.participants[2].screenDay = 2), /participants\[2\]\.screenDay: is before its site opened/],
    [
      'screened and enrolled after the site closed',
      (s) => Object.assign(s.participants[7], { screenDay: 112, enrollDay: 115, randDay: 115 }),
      /participants\[7\]\.screenDay: is on or after the day its site closed/,
    ],
    [
      'enrolled after the site closed',
      (s) => Object.assign(s.participants[7], { enrollDay: 110, randDay: 110 }),
      /participants\[7\]\.enrollDay: is on or after the day its site closed/,
    ],
    ['enrolled before screened', (s) => (s.participants[0].enrollDay = 5), /participants\[0\]\.enrollDay: is before screenDay/],
    ['randomized without enrollment', (s) => (s.participants[5].enrollDay = null), /randDay: set without enrollDay/],
    ['bad outcome', (s) => (s.participants[0].outcome = 'lost'), /participants\[0\]\.outcome/],
    ['ongoing with an end day', (s) => (s.participants[5].endDay = 99), /endDay: must be null while the outcome is ongoing/],
    ['screen failure with enrollment', (s) => (s.participants[1].enrollDay = 13), /enrollDay: must be null for a screen failure/],
    ['completed without end', (s) => (s.participants[0].endDay = null), /endDay: must be set for outcome completed/],
    ['day past the end', (s) => (s.events[5].day = 500), /events\[5\]\.day/],
    ['duplicate event', (s) => (s.events[5].id = 'E101'), /events\[5\]\.id: duplicate/],
    ['unknown parent', (s) => (s.events[5].parent = 'E999'), /events\[5\]\.parent: unknown event/],
    ['parent later than child', (s) => (s.events.find((e) => e.id === 'E105').day = 13), /parent: is later than the event/],
    [
      'parent cycle',
      (s) => {
        s.events.find((e) => e.id === 'E001').parent = 'E112';
        s.events.find((e) => e.id === 'E001').day = 90;
      },
      /forms a cycle/,
    ],
    ['event of unknown participant', (s) => (s.events[5].participant = 'P999'), /events\[5\]\.participant: unknown participant/],
    ['event at the wrong site', (s) => (s.events[5].site = 'S03'), /events\[5\]\.site: is not participant/],
    ['row with unknown event', (s) => (s.tables.LB.rows[0][0] = 'E999'), /tables\.LB\.rows\[0\]: names unknown event/],
    ['short row', (s) => s.tables.LB.rows[0].pop(), /tables\.LB\.rows\[0\]: must be an array of 8 values/],
    ['bad event id column', (s) => (s.tables.LB.eventIdColumn = 'evt'), /tables\.LB\.eventIdColumn/],
    ['repeated column', (s) => (s.tables.LB.columns[1] = 'event_id'), /tables\.LB\.columns: has a repeated column/],
    ['bad table name', (s) => (s.tables['Raw AE'] = s.tables.Raw_AE), /table name must be/],
    ['snapshots out of order', (s) => (s.snapshots = [60, 30]), /snapshots\[1\]: must be later/],
    ['snapshot past the end', (s) => (s.snapshots = [999]), /snapshots\[0\]/],
    ['departments not an array', (s) => (s.departments = {}), /departments: must be an array/],
    ['duplicate department', (s) => (s.departments = [{ id: 'd', name: 'A' }, { id: 'd', name: 'B' }]), /departments\[1\]\.id: duplicate/],
  ];
  for (const [name, change, pattern] of cases) {
    const problems = name === 'not an object' ? validateStudy(null) : problemsAfter(change);
    assert.ok(problems.length > 0, `${name}: expected a problem`);
    assert.ok(
      problems.some((p) => pattern.test(p)),
      `${name}: expected ${pattern}, got\n  ${problems.join('\n  ')}`,
    );
  }
});

test('validateStudy accepts optional departments', () => {
  const problems = problemsAfter((s) => {
    s.departments = [
      { id: 'lab', name: 'Lab' },
      { id: 'pharmacy', name: 'Pharmacy' },
    ];
  });
  assert.deepEqual(problems, []);
});

test('site flags are optional: a study with and without them is valid', () => {
  assert.deepEqual(SITE_FLAGS, ['green', 'amber', 'red']);
  assert.deepEqual(problemsAfter(() => {}), []);
  assert.deepEqual(
    problemsAfter((s) => {
      s.sites[0].flags = [];
      s.sites[1].flags = [{ day: 0, flag: 'green' }, { day: 30, flag: 'red' }, { day: 120, flag: null }];
    }),
    [],
  );
});

test('malformed site flags are named by path', () => {
  const cases = [
    ['not an array', (s) => (s.sites[0].flags = 'red'), /sites\[0\]\.flags: must be an array/],
    ['not an object', (s) => (s.sites[0].flags = ['red']), /sites\[0\]\.flags\[0\]: must be an object/],
    ['day beyond the study', (s) => (s.sites[1].flags = [{ day: 121, flag: 'green' }]), /sites\[1\]\.flags\[0\]\.day/],
    ['day not a whole number', (s) => (s.sites[1].flags = [{ day: 1.5, flag: 'green' }]), /flags\[0\]\.day/],
    ['days out of order', (s) => (s.sites[1].flags = [{ day: 30, flag: 'green' }, { day: 30, flag: 'red' }]), /sites\[1\]\.flags\[1\]\.day: must be later/],
    ['unknown flag', (s) => (s.sites[2].flags = [{ day: 3, flag: 'purple' }]), /sites\[2\]\.flags\[0\]\.flag: must be one of/],
    ['flag missing', (s) => (s.sites[2].flags = [{ day: 3 }]), /flags\[0\]\.flag/],
  ];
  for (const [name, change, pattern] of cases) {
    const problems = problemsAfter(change);
    assert.ok(problems.some((p) => pattern.test(p)), `${name}: expected ${pattern}, got ${problems.join(' | ')}`);
  }
});

test('siteFlagAt: no flag before the first entry, each entry holds until the next, and the past stays', () => {
  const site = { flags: [{ day: 10, flag: 'green' }, { day: 40, flag: 'red' }, { day: 70, flag: null }, { day: 90, flag: 'amber' }] };
  const at = (d) => siteFlagAt(site, d);
  assert.deepEqual([0, 9].map(at), [null, null]);
  assert.deepEqual([10, 39].map(at), ['green', 'green']);
  assert.deepEqual([40, 69].map(at), ['red', 'red']);
  assert.deepEqual([70, 89].map(at), [null, null]); // a review with no result
  assert.equal(at(90), 'amber');
  assert.equal(at(500), 'amber');
  // going back in time shows the earlier flag
  assert.deepEqual([95, 50, 15, 5].map(at), ['amber', 'red', 'green', null]);
  // a site with no flags, or flags that are not a list, has none
  assert.equal(siteFlagAt({}, 50), null);
  assert.equal(siteFlagAt({ flags: 'red' }, 50), null);
  assert.equal(siteFlagAt(null, 50), null);
});
