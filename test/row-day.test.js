// A table may name a dayColumn: the replay then counts each row from the date
// in that column instead of its event's day.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateStudy, dayOfDate, dateOf } from '../core/study.js';
import { createReplay } from '../core/replay.js';
import { tinyStudy } from './fixtures/tiny-study.js';

/** The fixture with an `entered_dt` column on LB: each row entered `lag` days after its event. */
function withEntered(lag) {
  const s = tinyStudy();
  const day = new Map(s.events.map((e) => [e.id, e.day]));
  const lb = s.tables.LB;
  lb.columns.push('entered_dt');
  for (const r of lb.rows) r.push(dateOf(s, Math.min(s.meta.endDay, day.get(r[0]) + lag)));
  lb.dayColumn = 'entered_dt';
  return s;
}

test('dayOfDate is the inverse of dateOf', () => {
  const s = tinyStudy();
  for (const d of [0, 1, 29, 120]) assert.equal(dayOfDate(s, dateOf(s, d)), d);
  assert.equal(dayOfDate(s, '2027-01-03'), -1);
  assert.ok(Number.isNaN(dayOfDate(s, 'not a date')));
  assert.ok(Number.isNaN(dayOfDate({ meta: {} }, '2027-01-04')));
});

test('a study with a dayColumn is valid; a bad column or date is caught', () => {
  assert.deepEqual(validateStudy(withEntered(3)), []);
  const noCol = withEntered(3);
  noCol.tables.LB.dayColumn = 'nope';
  assert.match(validateStudy(noCol).join('\n'), /tables\.LB\.dayColumn: must name one of the columns/);
  const late = withEntered(3);
  late.tables.LB.rows[0][8] = '2030-01-01';
  assert.match(validateStudy(late).join('\n'), /tables\.LB\.rows\[0\]: entered_dt must be a date within the study/);
  const junk = withEntered(3);
  junk.tables.LB.rows[1][8] = 'soon';
  assert.match(validateStudy(junk).join('\n'), /tables\.LB\.rows\[1\]: entered_dt/);
  const empty = withEntered(3);
  empty.tables.LB.rows[2][8] = null;
  assert.deepEqual(validateStudy(empty), []);
});

test('the replay counts rows from their dayColumn date, and from the event day when the cell is empty', () => {
  const plain = createReplay(tinyStudy());
  const lagged = createReplay(withEntered(3));
  for (let d = 0; d <= 120; d += 1) {
    const a = plain.at(d).counts;
    const b = lagged.at(d).counts;
    assert.equal(b.LB, plain.at(Math.max(0, d - 3)).counts.LB, `LB on day ${d}`);
    for (const t of Object.keys(a)) if (t !== 'LB') assert.equal(b[t], a[t], `${t} on day ${d}`);
  }
  // P001's first labs: event day 14, entered day 17
  assert.equal(lagged.at(16).counts.LB, 0);
  assert.equal(lagged.at(17).counts.LB, 2);
  const s = withEntered(3);
  for (const r of s.tables.LB.rows) r[8] = null;
  const back = createReplay(s);
  for (let d = 0; d <= 120; d += 1) assert.equal(back.at(d).counts.LB, plain.at(d).counts.LB);
});
