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
  const d = 200;
  assert.equal(s.days[d].enrolled, study.participants.filter((p) => p.randDay != null && p.randDay <= d).length);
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
