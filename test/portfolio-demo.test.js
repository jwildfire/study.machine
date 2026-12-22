// The portfolio demo's record builder: made-up studies, deterministic, in the README's record shape.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { portfolioRecords, makeStudy, buildSeries, STUDY_SPECS, PLANNED } from '../demo/portfolio/records.js';
import { validateStudy } from '../core/study.js';
import { calendar, mountMap, mountCity } from '../portfolio/index.js';
import { createFakeDocument } from './helpers/fake-dom.js';

const records = portfolioRecords();
const playable = records.filter((r) => r.series);
const DAY = 86400000;

/** A record as plain JSON, Maps spelled out, so two builds can be compared. */
const plain = (value) => JSON.stringify(value, (k, v) => (v instanceof Map ? [...v] : v));

test('the same page always shows the same portfolio', () => {
  assert.equal(plain(portfolioRecords()), plain(records));
  for (const spec of STUDY_SPECS) assert.equal(plain(makeStudy(spec)), plain(makeStudy(spec)), spec.id);
  const a = portfolioRecords();
  a[0].series.days[0].enrolled = 999;
  assert.notEqual(portfolioRecords()[0].series.days[0].enrolled, 999, 'each call builds fresh objects');
});

test('at least four playable studies and one plan, with different starts, phases, areas and targets', () => {
  assert.ok(playable.length >= 4, `${playable.length} playable`);
  const plans = records.filter((r) => r.planned === true);
  assert.ok(plans.length >= 1);
  assert.equal(plans.length, PLANNED.length);
  const ids = records.map((r) => r.id);
  assert.equal(new Set(ids).size, ids.length, 'ids are unique');
  for (const r of records) {
    assert.equal(typeof r.id, 'string');
    assert.ok(r.id.length > 0);
    assert.equal(typeof r.name, 'string');
    assert.equal(typeof r.country, 'string');
    assert.equal(typeof r.phase, 'string');
    assert.ok(Number.isInteger(r.target) && r.target > 0, `${r.id} target`);
  }
  for (const r of plans) {
    assert.equal(r.series, undefined);
    assert.equal(r.study, undefined);
    assert.ok(r.sites > 0 && r.months > 0, `${r.id} plan`);
  }
  assert.ok(new Set(playable.map((r) => r.series.start)).size === playable.length, 'different start days');
  assert.ok(new Set(records.map((r) => r.phase)).size >= 2, 'more than one phase');
  assert.ok(new Set(records.map((r) => r.country)).size >= 3, 'several therapeutic areas');
  assert.ok(new Set(records.map((r) => r.target)).size >= 4, 'different targets');
  const clock = calendar(records);
  assert.equal(clock.offsets.size, playable.length);
  assert.equal(Math.min(...clock.offsets.values()), 0, 'turn zero is the earliest start');
  assert.ok(clock.end > Math.max(...playable.map((r) => r.series.analysis)));
});

test('every playable study is a valid made-up v0 study', () => {
  for (const r of playable) {
    assert.deepEqual(validateStudy(r.study), [], r.id);
    assert.match(r.study.meta.source, /made up/);
    assert.equal(r.series.start, Date.parse(r.study.meta.startDate + 'T00:00:00Z'));
    assert.equal(r.series.start % DAY, 0, 'start is a UTC midnight');
  }
});

test('each series runs from day 0 through analysis, counts never fall, and flags wait for the first review', () => {
  for (const r of playable) {
    const s = r.series;
    const where = (d) => `${r.id} day ${d}`;
    assert.ok(Number.isInteger(s.analysis) && s.analysis > 0);
    assert.equal(s.days.length, s.analysis + 1, `${r.id} has one row per day, 0 through analysis`);
    assert.ok(s.first <= s.lastEnroll && s.lastEnroll < s.lock && s.lock < s.analysis, `${r.id} dates in order`);
    assert.equal(s.analysis, r.study.meta.endDay);
    for (const list of [s.sites, s.reviews]) {
      assert.ok(list.length > 0);
      list.forEach((e, i) => {
        assert.ok(Number.isInteger(e.day) && e.day >= 0 && e.day <= s.analysis);
        if (i) assert.ok(e.day >= list[i - 1].day, `${r.id} events in order`);
      });
    }
    assert.equal(s.sites.length, r.study.sites.length);
    const firstReview = s.reviews[0].day;
    s.days.forEach((row, d) => {
      for (const k of ['enrolled', 'sites', 'ae', 'pd', 'withdrawals']) assert.ok(Number.isInteger(row[k]) && row[k] >= 0, `${where(d)} ${k}`);
      assert.equal(typeof row.status, 'string');
      if (d > 0) {
        const prev = s.days[d - 1];
        for (const k of ['enrolled', 'ae', 'pd', 'withdrawals']) assert.ok(row[k] >= prev[k], `${where(d)}: ${k} fell`);
      }
      if (d < firstReview) assert.equal(row.flags, null, `${where(d)}: flags before the first review`);
      if (row.flags) {
        const f = row.flags;
        assert.ok(f.reviewed > 0 && f.red + f.amber <= f.reviewed, `${where(d)} flag counts`);
        assert.ok(f.bySite instanceof Map);
        assert.equal(f.bySite.size, f.red + f.amber);
        assert.equal([...f.bySite.values()].filter((v) => v === 2).length, f.red);
        assert.equal([...f.bySite.values()].filter((v) => v === 1).length, f.amber);
        for (const id of f.bySite.keys()) assert.ok(r.study.sites.some((x) => x.id === id), `${where(d)} flags a real site id`);
      }
    });
    const last = s.days[s.analysis];
    assert.equal(last.enrolled, r.target, `${r.id} enrolls its target`);
    assert.equal(last.status, 'Analysis done');
    assert.equal(s.days[0].status, 'Enrolling', `${r.id}: the first site opens on day 0`);
    assert.ok(s.days.some((row) => row.status === 'Follow-up'));
    assert.ok(s.days.some((row) => row.status === 'Data lock'));
    assert.ok(s.days.some((row) => row.flags && row.flags.red + row.flags.amber > 0), `${r.id} flags some site`);
  }
});

test('buildSeries counts the study it is given', () => {
  const study = makeStudy(STUDY_SPECS[0]);
  const s = buildSeries(study);
  // a day on which someone has enrolled but is not yet randomized, so the two counts differ
  const waiting = study.participants.find((p) => p.enrollDay != null && p.randDay > p.enrollDay);
  assert.ok(waiting, 'someone is randomized after enrolling');
  const gap = waiting.enrollDay;
  const byEnroll = study.participants.filter((p) => p.enrollDay != null && p.enrollDay <= gap).length;
  const byRand = study.participants.filter((p) => p.randDay != null && p.randDay <= gap).length;
  assert.notEqual(byEnroll, byRand);
  assert.equal(s.days[gap].enrolled, byEnroll, `day ${gap}: enrolled counts enrollments, not randomizations`);
  const d = 200;
  assert.equal(s.days[d].enrolled, study.participants.filter((p) => p.enrollDay != null && p.enrollDay <= d).length);
  assert.equal(s.days[d].sites, study.sites.filter((x) => x.openDay <= d).length);
  assert.equal(s.days[d].ae, study.events.filter((e) => e.type === 'adverse_event' && e.day <= d).length);
  assert.equal(s.days[d].pd, study.events.filter((e) => e.type === 'protocol_deviation' && e.day <= d).length);
  assert.equal(s.days[d].withdrawals, study.participants.filter((p) => p.outcome === 'withdrew' && p.endDay <= d).length);
});

test('the map and a city mount on the records, step through the calendar and clean up', () => {
  const doc = createFakeDocument();
  const world = doc.createElement('div');
  const detail = doc.createElement('div');
  const list = portfolioRecords();
  const clock = { ...calendar(list), turn: 0 };
  const asked = [];
  const map = mountMap(world, list, { clock, navigate: (id) => asked.push(id) });
  for (const layer of ['', 'enrollment', 'monitoring', 'safety', 'deviations']) {
    map.setLayer(layer);
    for (let turn = 0; turn <= clock.end; turn += 97) map.setDay(turn);
  }
  map.setDay(clock.end);
  assert.equal(world.byClass('pf-city').length, list.length);
  const want = list.find((c) => c.series);
  const button = world.byClass('pf-city').find((b) => b.textContent.includes(want.name));
  assert.ok(button, 'the playable study has a town');
  button.dispatch('click');
  assert.deepEqual(asked, [want.id], 'a click asks for that study');
  const record = want;
  clock.turn = clock.offsets.get(record.id) + 120;
  const city = mountCity(detail, record, { clock, back: () => {} });
  for (let turn = 0; turn <= clock.end; turn += 61) city.setDay(turn);
  city.destroy();
  map.destroy();
  assert.equal(world.childNodes.length, 0);
  assert.equal(detail.childNodes.length, 0);
  assert.deepEqual(doc.forbidden, []);
});

test('enrolled is counted by enrollment day, as the city counts its sites', async () => {
  const { createReplay } = await import('../core/replay.js');
  for (const r of playable) {
    const replay = createReplay(r.study);
    for (const d of [0, 60, 150, r.series.lastEnroll - 1, r.series.lastEnroll, r.series.analysis]) {
      const bySite = [...replay.at(d).enrolledBySite.values()].reduce((n, k) => n + k, 0);
      assert.equal(r.series.days[d].enrolled, bySite, `${r.id} day ${d}`);
    }
  }
});

/**
 * A small hand-made study for the review cut-offs. Each entry of `counts` is
 * one site: [participants enrolled on day 1, events by day 5]. Events alternate
 * between adverse events and protocol deviations. One review on day 10.
 */
function reviewStudy(counts) {
  const sites = counts.map((_, i) => ({ id: 'R' + (i + 1), name: 'Made-up site ' + (i + 1), country: '', openDay: 0, closeDay: null }));
  const participants = [];
  const events = [{ id: 'E0', parent: null, type: 'study', workflow: 'study', day: 0, participant: null, site: null }];
  let k = 0;
  counts.forEach(([people, count], i) => {
    const site = sites[i].id;
    const ids = [];
    for (let j = 0; j < people; j++) {
      const id = `${site}-P${j + 1}`;
      ids.push(id);
      participants.push({ id, site, screenDay: 0, enrollDay: 1, randDay: 1, arm: 'A', endDay: 20, outcome: 'completed' });
    }
    for (let j = 0; j < count; j++) {
      const type = j % 2 ? 'protocol_deviation' : 'adverse_event';
      events.push({ id: 'X' + k++, parent: 'E0', type, workflow: type, day: 5, participant: ids[j % people], site });
    }
  });
  return {
    meta: { title: 'Review cut-offs (made up)', seed: 1, startDate: '2027-01-04', endDay: 30, source: 'made up for a test' },
    sites, participants, events, tables: {}, snapshots: [10],
  };
}

test('a review flags sites at 1.25 times the study rate amber and at 1.6 times red', () => {
  // the study's rate is 1 event per participant: 20 + 25 + 32 + 3 + 2 events over 20 + 20 + 20 + 20 + 2 participants
  const exact = reviewStudy([[20, 20], [20, 25], [20, 32], [20, 3], [2, 2]]);
  assert.deepEqual(validateStudy(exact), []);
  const s = buildSeries(exact, 20);
  assert.equal(s.days[9].flags, null, 'no flags before the review');
  const f = s.days[10].flags;
  assert.equal(f.reviewed, 4, 'the site with two participants is not reviewed');
  assert.equal(f.amber, 1);
  assert.equal(f.red, 1);
  assert.deepEqual([...f.bySite], [['R2', 1], ['R3', 2]], 'R1 at the rate: none; R2 at 1.25: amber; R3 at 1.6: red');
  assert.equal(s.days[30].flags, f, 'the latest review holds through analysis');

  // just under each cut-off: 1.595 is amber, not red; 1.245 is not flagged
  const under = reviewStudy([[200, 200], [200, 319], [200, 249], [200, 32]]);
  const g = buildSeries(under, 20).days[10].flags;
  assert.deepEqual([g.reviewed, g.red, g.amber], [4, 0, 1]);
  assert.deepEqual([...g.bySite], [['R2', 1]]);
});
