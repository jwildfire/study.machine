import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createReplay, statusOf, phaseBounds, phaseOn, PHASES } from '../core/replay.js';
import { STATUSES } from '../core/palette.js';
import { tinyStudy } from './fixtures/tiny-study.js';

/**
 * A reference that only walks forward, written separately from core/replay.js:
 * it applies each day's changes to running state, one day at a time.
 */
function stepThrough(study) {
  const lastDay = study.meta.endDay;
  const changes = Array.from({ length: lastDay + 1 }, () => []);
  // order within a day: screening, screen failure, enrolled, on treatment, end
  for (const p of study.participants) {
    changes[p.screenDay].push([0, p.id, 'screening']);
    if (p.outcome === 'screen-failed') changes[p.endDay].push([1, p.id, 'screen-failed']);
    if (p.enrollDay != null) changes[p.enrollDay].push([2, p.id, 'enrolled']);
    if (p.randDay != null) changes[p.randDay].push([3, p.id, 'on-treatment']);
    if (p.endDay != null && ['completed', 'withdrew', 'died'].includes(p.outcome)) changes[p.endDay].push([4, p.id, p.outcome]);
  }
  for (const list of changes) list.sort((a, b) => a[0] - b[0]);
  const eventDay = new Map(study.events.map((e) => [e.id, e.day]));
  const rowsOnDay = Array.from({ length: lastDay + 1 }, () => ({}));
  for (const [name, t] of Object.entries(study.tables)) {
    const col = t.columns.indexOf(t.eventIdColumn);
    for (const r of t.rows) {
      const d = eventDay.get(r[col]);
      rowsOnDay[d][name] = (rowsOnDay[d][name] || 0) + 1;
    }
  }

  const status = new Map(study.participants.map((p) => [p.id, 'waiting']));
  const counts = Object.fromEntries(Object.keys(study.tables).map((n) => [n, 0]));
  const open = new Set();
  const enrolled = new Map(study.sites.map((s) => [s.id, 0]));
  const siteOf = new Map(study.participants.map((p) => [p.id, p.site]));
  const out = [];
  for (let day = 0; day <= lastDay; day += 1) {
    for (const [, pid, s] of changes[day]) {
      status.set(pid, s);
      if (s === 'enrolled') enrolled.set(siteOf.get(pid), enrolled.get(siteOf.get(pid)) + 1);
    }
    for (const [name, n] of Object.entries(rowsOnDay[day])) counts[name] += n;
    for (const s of study.sites) {
      if (s.openDay === day) open.add(s.id);
      if (s.closeDay === day) open.delete(s.id);
    }
    out.push({
      day,
      statuses: Object.fromEntries(status),
      counts: { ...counts },
      openSites: [...open].sort(),
      enrolledBySite: Object.fromEntries(enrolled),
      events: study.events.filter((e) => e.day === day).map((e) => e.id),
    });
  }
  return out;
}

/** Make a day state comparable with the reference. */
function plain(state) {
  return {
    day: state.day,
    statuses: Object.fromEntries(state.statuses),
    counts: Object.fromEntries(Object.entries(state.counts).sort()),
    openSites: [...state.openSites].sort(),
    enrolledBySite: Object.fromEntries(state.enrolledBySite),
    events: state.events.map((e) => e.id),
  };
}

function sortedCounts(ref) {
  return { ...ref, counts: Object.fromEntries(Object.entries(ref.counts).sort()) };
}

/** A small seeded random number generator (mulberry32), for repeatable shuffles. */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled(list, random) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

test('seeking forwards equals stepping, for every day', () => {
  const s = tinyStudy();
  const replay = createReplay(s);
  const ref = stepThrough(s);
  for (let day = replay.firstDay; day <= replay.lastDay; day += 1) {
    assert.deepEqual(plain(replay.at(day)), sortedCounts(ref[day]), `day ${day}`);
  }
});

test('seeking in random order equals stepping, and does not depend on the day before', () => {
  const s = tinyStudy();
  const replay = createReplay(s);
  const ref = stepThrough(s);
  const days = Array.from({ length: replay.lastDay + 1 }, (_, i) => i);
  for (const seed of [1, 2, 3, 42, 2027]) {
    for (const day of shuffled(days, rng(seed))) {
      assert.deepEqual(plain(replay.at(day)), sortedCounts(ref[day]), `seed ${seed}, day ${day}`);
    }
  }
  // the same day twice in a row, and after a far jump, gives the same answer
  const a = plain(replay.at(60));
  replay.at(0);
  replay.at(120);
  assert.deepEqual(plain(replay.at(60)), a);
  // a fresh replay agrees with a used one
  assert.deepEqual(plain(createReplay(s).at(60)), a);
});

test('totals on the last day equal the row count of each table', () => {
  const s = tinyStudy();
  const replay = createReplay(s);
  const last = replay.at(replay.lastDay);
  for (const [name, t] of Object.entries(s.tables)) {
    assert.equal(last.totals[name], t.rows.length, name);
    assert.equal(last.counts[name], t.rows.length, name);
  }
  const first = replay.at(0);
  assert.deepEqual(first.totals, last.totals);
  assert.equal(first.counts.SITE, 1);
  assert.equal(first.counts.SUBJ, 0);
});

test('statuses add up to the participant count every day', () => {
  const s = tinyStudy();
  const replay = createReplay(s);
  for (let day = 0; day <= replay.lastDay; day += 1) {
    const state = replay.at(day);
    assert.equal(state.statuses.size, s.participants.length, `day ${day}`);
    const sum = Object.values(state.statusCounts).reduce((a, b) => a + b, 0);
    assert.equal(sum, s.participants.length, `day ${day}`);
    for (const st of state.statuses.values()) assert.ok(STATUSES.includes(st), st);
    assert.deepEqual(Object.keys(state.statusCounts).sort(), [...STATUSES].sort());
  }
});

test('phase never goes backwards, and matches the rule on the fixture', () => {
  const s = tinyStudy();
  const replay = createReplay(s);
  let prev = -1;
  for (let day = 0; day <= replay.lastDay; day += 1) {
    const i = PHASES.indexOf(replay.at(day).phase);
    assert.ok(i >= prev, `day ${day}`);
    prev = i;
  }
  // first screening day 10, last recruitment day 53; two participants still on study
  assert.equal(replay.at(9).phase, 'start-up');
  assert.equal(replay.at(10).phase, 'enrolling');
  assert.equal(replay.at(53).phase, 'enrolling');
  assert.equal(replay.at(54).phase, 'treatment');
  assert.equal(replay.at(120).phase, 'treatment');
  assert.deepEqual({ ...replay.bounds }, { firstScreen: 10, lastRecruit: 53, lastTreatment: Infinity, lastActivity: Infinity });
});

test('a study where everyone finishes goes through all five phases', () => {
  const s = tinyStudy();
  // end the two ongoing participants, with a treatment end before the study end for one
  const p6 = s.participants.find((p) => p.id === 'P006');
  const p7 = s.participants.find((p) => p.id === 'P007');
  Object.assign(p6, { endDay: 95, outcome: 'completed' });
  Object.assign(p7, { endDay: 108, outcome: 'completed' });
  s.events.push({ id: 'E708', parent: 'E701', type: 'treatment_end', workflow: 'treatment_end', day: 101, participant: 'P007', site: 'S01' });
  s.events.push({ id: 'E709', parent: 'E701', type: 'study_end', workflow: 'study_end', day: 108, participant: 'P007', site: 'S01' });
  s.events.push({ id: 'E710', parent: 'E709', type: 'data_query', workflow: 'data_query', day: 112, participant: 'P007', site: 'S01' });
  const replay = createReplay(s);
  assert.deepEqual({ ...replay.bounds }, { firstScreen: 10, lastRecruit: 53, lastTreatment: 105, lastActivity: 112 });
  const seen = [];
  for (let day = 0; day <= replay.lastDay; day += 1) {
    const ph = replay.at(day).phase;
    if (seen[seen.length - 1] !== ph) seen.push(ph);
  }
  assert.deepEqual(seen, [...PHASES]);
  assert.equal(replay.at(105).phase, 'treatment');
  assert.equal(replay.at(106).phase, 'follow-up');
  assert.equal(replay.at(112).phase, 'follow-up');
  assert.equal(replay.at(113).phase, 'closed');
});

test('a study whose last activity falls on its last day ends closed', () => {
  const s = tinyStudy();
  Object.assign(s.participants.find((p) => p.id === 'P006'), { endDay: 95, outcome: 'completed' });
  Object.assign(s.participants.find((p) => p.id === 'P007'), { endDay: 120, outcome: 'completed' });
  s.events.push({ id: 'E708', parent: 'E701', type: 'study_end', workflow: 'study_end', day: 120, participant: 'P007', site: 'S01' });
  const replay = createReplay(s);
  assert.deepEqual({ ...replay.bounds }, { firstScreen: 10, lastRecruit: 53, lastTreatment: 120, lastActivity: 120 });
  assert.equal(replay.at(119).phase, 'treatment');
  assert.equal(replay.at(120).phase, 'closed');
  assert.equal(replay.at(Infinity).phase, 'closed');
});

test('the last day stays open while anyone is still on study or screening', () => {
  const s = tinyStudy();
  // two participants still on study: not closed on the last day
  assert.equal(createReplay(s).at(120).phase, 'treatment');
  // everyone ended, but one person still screening
  Object.assign(s.participants.find((p) => p.id === 'P006'), { endDay: 95, outcome: 'completed' });
  Object.assign(s.participants.find((p) => p.id === 'P007'), { endDay: 100, outcome: 'completed' });
  s.participants.push({ id: 'P009', site: 'S01', screenDay: 118, enrollDay: null, randDay: null, arm: null, endDay: null, outcome: 'ongoing' });
  const replay = createReplay(s);
  assert.equal(replay.bounds.lastRecruit, Infinity);
  assert.equal(replay.at(120).phase, 'enrolling');
  assert.equal(phaseOn(replay.bounds, 120, 120), 'enrolling');
});

test('phaseOn stays monotonic when boundaries are out of order', () => {
  const b = { firstScreen: 10, lastRecruit: 50, lastTreatment: 30, lastActivity: 40 };
  let prev = -1;
  for (let d = 0; d < 80; d += 1) {
    const i = PHASES.indexOf(phaseOn(b, d));
    assert.ok(i >= prev);
    prev = i;
  }
  assert.equal(phaseOn(b, 51), 'closed');
  const none = phaseBounds({ participants: [], events: [] });
  assert.equal(phaseOn(none, 1000), 'start-up');
});

test('statusOf follows each participant through their milestones', () => {
  const s = tinyStudy();
  const p = (id) => s.participants.find((x) => x.id === id);
  assert.equal(statusOf(p('P001'), 9), 'waiting');
  assert.equal(statusOf(p('P001'), 10), 'screening');
  assert.equal(statusOf(p('P001'), 14), 'on-treatment');
  assert.equal(statusOf(p('P001'), 89), 'on-treatment');
  assert.equal(statusOf(p('P001'), 90), 'completed');
  assert.equal(statusOf(p('P002'), 15), 'screening');
  assert.equal(statusOf(p('P002'), 16), 'screen-failed');
  assert.equal(statusOf(p('P003'), 19), 'enrolled');
  assert.equal(statusOf(p('P003'), 20), 'on-treatment');
  assert.equal(statusOf(p('P003'), 55), 'withdrew');
  assert.equal(statusOf(p('P004'), 70), 'died');
  assert.equal(statusOf(p('P007'), 44), 'enrolled');
  assert.equal(statusOf(p('P007'), 120), 'on-treatment');
});

test('day state details', () => {
  const s = tinyStudy();
  const replay = createReplay(s);
  const d = replay.at(14);
  assert.equal(d.date, '2027-01-18');
  assert.deepEqual(d.events.map((e) => e.id), ['E103', 'E104', 'E105']);
  assert.deepEqual([...d.openSites].sort(), ['S01', 'S02', 'S03']);
  assert.equal(d.enrolledBySite.get('S01'), 1);
  assert.equal(d.snapshot, null);
  assert.equal(replay.at(60).snapshot, 60);
  assert.equal(replay.at(119).snapshot, 60);
  assert.equal(replay.at(120).snapshot, 120);
  // Site Bravo is open from day 5 up to, not including, day 110
  assert.equal(replay.at(4).openSites.has('S02'), false);
  assert.equal(replay.at(5).openSites.has('S02'), true);
  assert.equal(replay.at(109).openSites.has('S02'), true);
  assert.equal(replay.at(110).openSites.has('S02'), false);
  assert.deepEqual(Object.fromEntries(replay.at(120).enrolledBySite), { S01: 2, S02: 3, S03: 2 });
});

test('days are clamped and floored; results are fresh objects', () => {
  const replay = createReplay(tinyStudy());
  assert.equal(replay.at(-5).day, 0);
  assert.equal(replay.at(10.7).day, 10);
  assert.equal(replay.at(10_000).day, 120);
  assert.equal(replay.at(Infinity).day, 120);
  assert.throws(() => replay.at(NaN), TypeError);
  assert.throws(() => replay.at('10'), TypeError);
  const a = replay.at(30);
  a.counts.LB = 999;
  a.events.length = 0;
  a.statuses.clear();
  const b = replay.at(30);
  assert.notEqual(b.counts.LB, 999);
  assert.ok(b.events.length > 0);
  assert.equal(b.statuses.size, 8);
});

test('createReplay refuses an invalid study unless told not to check', () => {
  const s = tinyStudy();
  s.participants[0].site = 'S09';
  assert.throws(() => createReplay(s), /createReplay: invalid study: participants\[0\]\.site/);
  const ok = tinyStudy();
  assert.doesNotThrow(() => createReplay(ok, { validate: false }));
});
