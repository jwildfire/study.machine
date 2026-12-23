// The study.builder adapter, on a small made-up study in study.builder's opened shape
// (test/fixtures/tiny-built-study.js). No network and no real data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fromStudyBuilder, parseCsv, DOMAINS, STUDYBUILDER_SOURCE } from '../adapter/studybuilder.js';
import { validateStudy, dayOfDate, rowsForEvent, siteFlagAt } from '../core/study.js';
import { createReplay } from '../core/replay.js';
import { VIEW_IDS, mountView } from '../views/index.js';
import { checkHandle } from '../core/contract.js';
import { tinyBuiltStudy } from './fixtures/tiny-built-study.js';
import { createFakeDocument } from './helpers/fake-dom.js';

const study = fromStudyBuilder(tinyBuiltStudy());
const byId = new Map(study.events.map((e) => [e.id, e]));
const person = (id) => study.participants.find((p) => p.id === id);
const P = (site, id) => `study/site:${site}/participant:${id}`;

test('parseCsv reads values as Sim Study does', () => {
  const { columns, records, skipped } = parseCsv('"a","b","c","d"\n"x, ""y""",2,NA,2030-01-02\n"7",,"",3\nbad,line\n');
  assert.deepEqual(columns, ['a', 'b', 'c', 'd']);
  assert.deepEqual(records, [
    { a: 'x, "y"', b: 2, c: null, d: '2030-01-02' },
    { a: '7', b: null, c: '', d: 3 },
  ]);
  assert.equal(skipped, 1);
  assert.deepEqual(parseCsv('').records, []);
});

test('the adapted study is valid, and its clock is the page clock', () => {
  assert.deepEqual(validateStudy(study), []);
  assert.equal(study.meta.startDate, '2030-01-01'); // the earliest site activation
  assert.equal(study.meta.endDay, 89); // the snapshot, 2030-03-31
  assert.equal(study.meta.title, 'TINY-01');
  assert.equal(study.meta.seed, 7);
  assert.match(study.meta.source, /study\.builder study TINY-01, snapshot 2030-03-31/);
  assert.equal(study.meta.sourceInfo.name, STUDYBUILDER_SOURCE);
  assert.deepEqual(study.snapshots, [30, 89]); // the history entry with a problem is left out
  assert.equal(fromStudyBuilder(tinyBuiltStudy(), { title: 'Made up', snapshots: 'none' }).meta.title, 'Made up');
  assert.deepEqual(fromStudyBuilder(tinyBuiltStudy(), { snapshots: 'none' }).snapshots, []);
});

test('sites come from SITE, ordered by activation, named by city and country', () => {
  assert.deepEqual(
    study.sites.map((s) => [s.id, s.name, s.country, s.openDay, s.closeDay]),
    [
      ['SITE01', 'Northtown, Nowhere', 'Nowhere', 0, null],
      ['SITE02', 'Southtown, Nowhere', 'Nowhere', 2, null],
      ['SITE03', 'Easttown, Elsewhere', 'Elsewhere', 19, null],
    ],
  );
});

test('participants: milestones and outcomes from SUBJ, ENROLL, the first dose and STUDCOMP', () => {
  const view = (p) => [p.id, p.site, p.screenDay, p.enrollDay, p.randDay, p.arm, p.endDay, p.outcome];
  assert.deepEqual(study.participants.map(view), [
    ['P01', 'SITE01', 0, 8, 9, 'Arm A', 50, 'completed'],
    ['P02', 'SITE01', 4, null, null, null, 7, 'screen-failed'],
    ['P03', 'SITE02', 3, 11, 13, 'Arm B', 59, 'withdrew'],
    ['P04', 'SITE02', 5, 14, 15, 'Arm A', 58, 'died'],
    ['P05', 'SITE03', 24, 31, null, 'Arm B', null, 'ongoing'],
    ['P06', 'SITE03', 59, null, null, null, null, 'ongoing'],
  ]);
  assert.equal(study.meta.sourceInfo.participantsScreeningWithoutDecision, 1);
  assert.equal(study.meta.sourceInfo.deathsFromCompletion, 1);
});

test('events: one per dated row, typed and named as the datasim adapter names them', () => {
  assert.deepEqual(study.meta.sourceInfo.eventTypes, {
    study: 1,
    site: 3,
    participant: 6,
    enrollment: 5,
    randomization: 3,
    visit: 8,
    lab_panel: 3,
    lab: 5,
    ae: 2,
    pd: 1,
    treatment_end: 1,
    study_end: 3,
    death: 1,
  });
  const workflows = {};
  for (const e of study.events) workflows[e.type] = e.workflow;
  assert.deepEqual(workflows, {
    study: 'study',
    site: 'site',
    participant: 'participant',
    enrollment: 'enrollment',
    randomization: 'raw_randomization',
    visit: 'visit',
    lab_panel: 'lab_panel',
    lab: 'raw_lb',
    ae: 'adverse_event',
    pd: 'raw_pd',
    treatment_end: 'treatment_end',
    study_end: 'study_end',
    death: 'death',
  });
  // every event of a participant carries its participant and their site
  for (const e of study.events) {
    if (e.participant === null) continue;
    assert.equal(e.site, person(e.participant).site, e.id);
    assert.ok(e.id.startsWith(P(e.site, e.participant)), e.id);
  }
});

test('parents exist, are never later than the child, and form no loops', () => {
  for (const e of study.events) {
    if (e.parent === null) {
      assert.equal(e.id, 'study');
      continue;
    }
    const parent = byId.get(e.parent);
    assert.ok(parent, e.id);
    assert.ok(parent.day <= e.day, e.id);
    assert.ok(e.id.startsWith(e.parent + '/'), `${e.id} sits under its parent's path`);
  }
});

test('labs: one panel per participant and date, under the visit on that date', () => {
  const p01 = P('SITE01', 'P01');
  assert.equal(byId.get(`${p01}/visit:1/lab_panel:2029-12-30`).parent, `${p01}/visit:1`);
  assert.equal(byId.get(`${p01}/visit:2/lab_panel:2030-01-10`).day, 9);
  const labs = study.events.filter((e) => e.type === 'lab' && e.parent === `${p01}/visit:2/lab_panel:2030-01-10`);
  assert.equal(labs.length, 2);
  // a vital-signs row is written by the visit it was taken at
  const written = rowsForEvent(study, `${p01}/visit:2`).map((t) => t.table).sort();
  assert.deepEqual(written, ['Raw_VISIT', 'Raw_VS']);
});

test('the randomization comes from the first dose, under the enrollment', () => {
  const p01 = P('SITE01', 'P01');
  const r = byId.get(`${p01}/enrollment:1/randomization:1`);
  assert.equal(r.day, dayOfDate(study, '2030-01-10'));
  assert.equal(r.parent, `${p01}/enrollment:1`);
  assert.equal(rowsForEvent(study, r.id).length, 0, 'it writes no row');
});

test('a death the completion row gives becomes one death event under the study end', () => {
  const end = `${P('SITE02', 'P04')}/study_end:1`;
  const death = byId.get(`${end}/death:1`);
  assert.equal(death.type, 'death');
  assert.equal(death.day, byId.get(end).day);
});

test('a completion row with no answer is not a study end, and is written by the participant', () => {
  const p05 = P('SITE03', 'P05');
  assert.equal(byId.has(`${p05}/study_end:1`), false);
  const tables = rowsForEvent(study, p05).map((t) => t.table).sort();
  assert.deepEqual(tables, ['Raw_STUDCOMP', 'Raw_SUBJ']);
});

test('tables: Raw_ names, own columns and values, then event_id and row_dt', () => {
  assert.deepEqual(Object.keys(study.tables), [
    'Raw_STUDY',
    'Raw_SITE',
    'Raw_SUBJ',
    'Raw_ENROLL',
    'Raw_VISIT',
    'Raw_LB',
    'Raw_VS',
    'Raw_AE',
    'Raw_PD',
    'Raw_STUDCOMP',
    'Raw_SDRGCOMP',
  ]);
  for (const t of Object.values(study.tables)) assert.equal(t.eventIdColumn, 'event_id');
  assert.equal(study.tables.Raw_STUDY.dayColumn, undefined, 'the study row has no date');
  const ae = study.tables.Raw_AE;
  assert.equal(ae.dayColumn, 'row_dt');
  assert.deepEqual(ae.columns, ['studyid', 'subjid', 'aeser', 'mdrpt_nsv', 'aetoxgr', 'mincreated_dts', 'aest_dt', 'event_id', 'row_dt']);
  assert.deepEqual(ae.rows[0], ['TINY-01', 'P01', 'Y', 'Made-up term one', 3, '2030-01-31', '2030-01-15', `${P('SITE01', 'P01')}/ae:1`, '2030-01-15']);
  // the AE of a participant who is not in SUBJ is dropped, and counted
  assert.equal(ae.rows.length, 2);
  assert.equal(study.meta.sourceInfo.dropped.unknownParticipant, 1);
  // the flow view finds visit names in Raw_VISIT (instancename)
  assert.ok(study.tables.Raw_VISIT.columns.includes('instancename'));
});

test('rows dated outside the study count on its first or last day, and are counted', () => {
  const visit = study.tables.Raw_VISIT;
  const dayCol = visit.columns.indexOf('row_dt');
  const dateCol = visit.columns.indexOf('visit_dt');
  const early = visit.rows.find((r) => r[dateCol] === '2029-12-30');
  const late = visit.rows.find((r) => r[dateCol] === '2030-04-10');
  assert.equal(early[dayCol], '2030-01-01');
  assert.equal(late[dayCol], '2030-03-31');
  assert.equal(early[dateCol], '2029-12-30', 'the date column itself is kept as it was');
  assert.deepEqual([study.meta.sourceInfo.tables.Raw_VISIT.beforeStart, study.meta.sourceInfo.tables.Raw_VISIT.afterEnd], [1, 1]);
  assert.equal(study.meta.sourceInfo.tables.Raw_LB.beforeStart, 2);
});

test('the replay counts every row by the end, and the phase moves on', () => {
  const replay = createReplay(study);
  const last = replay.at(study.meta.endDay);
  for (const [name, t] of Object.entries(study.tables)) assert.equal(last.counts[name], t.rows.length, name);
  assert.equal(replay.at(0).phase, 'enrolling');
});

test('a study with data-management tables gets entry, query and data-change events', () => {
  const s = fromStudyBuilder(tinyBuiltStudy({ dataManagement: true }));
  assert.deepEqual(validateStudy(s), []);
  const p01 = P('SITE01', 'P01');
  const view = (e) => [e.id, e.parent, e.type, e.workflow, e.day];
  assert.deepEqual(
    s.events.filter((e) => ['entry', 'query', 'datachg'].includes(e.type)).map(view),
    [
      [`${p01}/entry:1`, p01, 'entry', 'data_entry', 11],
      [`${p01}/entry:1/query:1`, `${p01}/entry:1`, 'query', 'data_query', 13],
      [`${p01}/entry:1/datachg:1`, `${p01}/entry:1`, 'datachg', 'raw_datachg', 11],
      [`${p01}/datachg:1`, p01, 'datachg', 'data_change', 23],
    ],
  );
  // and the study without them has none of those tables
  for (const name of ['Raw_QUERY', 'Raw_DATAENT', 'Raw_DATACHG']) assert.equal(name in study.tables, false, name);
});

test('the adapter is deterministic and does not change its input', () => {
  const input = tinyBuiltStudy();
  const before = JSON.stringify(input);
  const a = fromStudyBuilder(input);
  const b = fromStudyBuilder(tinyBuiltStudy());
  assert.deepEqual(a, b);
  assert.equal(JSON.stringify(input), before);
});

test('tables given as records read the same as CSV text', () => {
  const input = tinyBuiltStudy();
  for (const t of input.layers[0].tables) {
    t.records = parseCsv(t.text).records;
    delete t.text;
  }
  assert.deepEqual(fromStudyBuilder(input), study);
});

test('a VISIT table that names visits only in `visit` gets a visitname copy for the flow view', () => {
  const input = tinyBuiltStudy();
  const v = input.layers[0].tables.find((t) => t.id === 'VISIT');
  v.text = '"visit_dt","visit","subjid"\n2030-01-10,"Baseline","P01"\n';
  const s = fromStudyBuilder(input);
  assert.deepEqual(validateStudy(s), []);
  assert.deepEqual(s.tables.Raw_VISIT.columns, ['visit_dt', 'visit', 'subjid', 'visitname', 'event_id', 'row_dt']);
  assert.equal(s.tables.Raw_VISIT.rows[0][3], 'Baseline');
  assert.equal(s.meta.sourceInfo.visitNameAdded, true);
});

test('without SITE dates the study starts on the earliest dated row, and ends on the last snapshot', () => {
  const input = tinyBuiltStudy();
  const site = input.layers[0].tables.find((t) => t.id === 'SITE');
  site.text = '"invid","City","Country"\n"SITE01","Northtown","Nowhere"\n"SITE02","Southtown","Nowhere"\n"SITE03","Easttown","Elsewhere"\n';
  delete input.snapshotDate;
  const s = fromStudyBuilder(input);
  assert.deepEqual(validateStudy(s), []);
  assert.equal(s.meta.startDate, '2029-12-30');
  assert.equal(s.meta.sourceInfo.startFrom, 'earliest row');
  assert.equal(s.meta.sourceInfo.endFrom, 'history');
  assert.equal(dayOfDate(s, '2030-03-31'), s.meta.endDay);
});

test('the adapter refuses what is not an opened study.builder study', () => {
  assert.throws(() => fromStudyBuilder(null), TypeError);
  assert.throws(() => fromStudyBuilder({}), /no raw layer/);
  assert.throws(() => fromStudyBuilder({ layers: [{ id: 'raw', tables: [] }] }), /no SITE table/);
  assert.throws(() => fromStudyBuilder({ layers: [{ id: 'raw', tables: [{ id: 'SITE', text: '"invid"\n"S1"\n' }] }] }), /no usable|no site activation/);
  const early = tinyBuiltStudy();
  early.snapshotDate = '2029-01-01';
  assert.throws(() => fromStudyBuilder(early), /before the first site activation/);
});

test('every known domain names its date columns', () => {
  assert.ok(Object.isFrozen(DOMAINS));
  for (const id of ['SITE', 'SUBJ', 'ENROLL', 'VISIT', 'LB', 'AE', 'PD', 'STUDCOMP', 'SDRGCOMP']) assert.ok(DOMAINS[id].length > 0, id);
});

/** A 2D context that accepts every drawing call. */
function quietContext() {
  const gradient = { addColorStop() {} };
  const base = { measureText: (t) => ({ width: String(t).length * 8 }), createLinearGradient: () => gradient, createRadialGradient: () => gradient };
  return new Proxy(base, {
    get: (target, prop) => (prop in target ? target[prop] : () => {}),
    set: (target, prop, value) => {
      target[prop] = value;
      return true;
    },
  });
}

function makeHost() {
  const doc = createFakeDocument();
  const make = doc.createElement.bind(doc);
  doc.createElement = (tag) => {
    const el = make(tag);
    if (tag === 'canvas') {
      const ctx = quietContext();
      el.getContext = (kind) => (kind === '2d' ? ctx : null);
    }
    return el;
  };
  doc.defaultView = { devicePixelRatio: 1, performance: { now: () => 0 }, requestAnimationFrame: () => 1, cancelAnimationFrame: () => {} };
  return doc.createElement('div');
}

for (const id of VIEW_IDS) {
  test(`the ${id} view mounts the adapted study and moves across every day`, () => {
    for (const s of [study, fromStudyBuilder(tinyBuiltStudy({ dataManagement: true }))]) {
      const el = makeHost();
      const handle = mountView(el, s, { view: id, reducedMotion: true });
      assert.deepEqual(checkHandle(handle), []);
      for (let d = 0; d <= s.meta.endDay; d++) handle.setDay(d);
      handle.setDay(0);
      handle.setDay(s.meta.endDay);
      handle.select({ kind: 'site', id: s.sites[0].id });
      handle.select(null);
      handle.destroy();
      assert.equal(el.childNodes.length, 0);
    }
  });
}

test('site flags come from the reviews, as counted by hand on the fixture', () => {
  const flagged = fromStudyBuilder(tinyBuiltStudy({ reviews: true }));
  assert.deepEqual(validateStudy(flagged), []);
  const flags = (id) => flagged.sites.find((s) => s.id === id).flags;
  // the review with a problem (day 59) is left out; days are the dates' days from 2030-01-01
  assert.deepEqual(flags('SITE01'), [{ day: 30, flag: 'amber' }, { day: 89, flag: 'red' }]);
  assert.deepEqual(flags('SITE02'), [{ day: 30, flag: 'green' }, { day: 89, flag: 'amber' }]); // its risk score of 2 does not count
  assert.deepEqual(flags('SITE03'), [{ day: 30, flag: null }, { day: 89, flag: 'green' }]); // no rows at the first review
  const site1 = flagged.sites.find((s) => s.id === 'SITE01');
  assert.deepEqual([29, 30, 88, 89].map((d) => siteFlagAt(site1, d)), [null, 'amber', 'amber', 'red']);
});

test('a study with no reviews has no site flags and is the same as before', () => {
  const plain = fromStudyBuilder(tinyBuiltStudy());
  assert.ok(plain.sites.every((s) => !('flags' in s)));
  // an opened study whose reviews have no Results table gives each site a flag of none, and is still valid
  const noTable = tinyBuiltStudy();
  noTable.at = () => ({ table: () => null });
  const empty = fromStudyBuilder(noTable);
  assert.deepEqual(validateStudy(empty), []);
  assert.deepEqual(empty.sites[0].flags, [{ day: 30, flag: null }, { day: 89, flag: null }]);
  // an `at` that throws is read as no result
  const throwing = tinyBuiltStudy();
  throwing.at = () => {
    throw new Error('made-up failure');
  };
  assert.deepEqual(fromStudyBuilder(throwing).sites[0].flags, [{ day: 30, flag: null }, { day: 89, flag: null }]);
  // everything but the flags is the same
  const flagged = fromStudyBuilder(tinyBuiltStudy({ reviews: true }));
  const strip = (s) => ({ ...s, sites: s.sites.map(({ flags, ...rest }) => rest) });
  assert.deepEqual(strip(flagged), strip(plain));
});

test('two reviews on one day count once, the later one; reviews outside the study move into it', () => {
  const o = tinyBuiltStudy({ reviews: true });
  const at = o.at;
  o.history = [
    { date: '2030-01-31', number: 1, problem: null },
    { date: '2030-03-31', number: 2, problem: null },
    { date: '2030-04-30', number: 3, problem: null }, // after the end: counts on the last day, 89
  ];
  o.at = (date) => (date === '2030-04-30' ? at('2030-01-31') : at(date));
  const f = fromStudyBuilder(o).sites.find((s) => s.id === 'SITE01').flags;
  assert.deepEqual(f, [{ day: 30, flag: 'amber' }, { day: 89, flag: 'amber' }]);
});
