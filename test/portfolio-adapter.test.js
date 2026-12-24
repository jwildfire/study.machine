// The study.portfolio adapter, on a very small simulated study kept as a folder
// (test/fixtures/tiny-portfolio-study/, whose make.R says where it comes from).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { readPortfolioStudy, parseTable, sha256 } from '../adapter/portfolio.js';
import { fromDatasimPrebuilt } from '../adapter/datasim.js';
import { eventsForParticipant, validateStudy } from '../core/study.js';
import { VIEW_IDS, mountView } from '../views/index.js';
import { createFakeDocument } from './helpers/fake-dom.js';

const read = (path) => readFileSync(new URL(`./fixtures/tiny-portfolio-study/${path}`, import.meta.url), 'utf8');
const LAST = '2024-03-10';
const freshIndex = () => JSON.parse(read('index.json'));
const rawOf = (index) => index.snapshots.at(-1).folders[0].tables;
const hashOf = (text) => createHash('sha256').update(text).digest('hex');
const records = ({ columns, rows }) => rows.map((r) => Object.fromEntries(columns.map((c, i) => [c, r[i]])));
const study = await readPortfolioStudy(freshIndex(), read);

/** The study with some raw tables' text changed or added, and the index made to match. */
function readChanged(changes, options) {
  const index = freshIndex();
  for (const [id, text] of Object.entries(changes)) {
    let entry = rawOf(index).find((t) => t.id === id);
    if (!entry) rawOf(index).push((entry = { id, file: `${id}.csv` }));
    const { columns, rows } = parseTable(text);
    Object.assign(entry, { columns, rows: rows.length, bytes: Buffer.byteLength(text), sha256: hashOf(text) });
  }
  return readPortfolioStudy(index, (path) => changes[path.split('/').pop().replace('.csv', '')] ?? read(path), options);
}

/** The same run as sim.data's event log gives it, as a datasim prebuilt study. */
function prebuilt(keep = () => true) {
  return {
    format: 'datasim-prebuilt/1',
    params: { start_dt: '2024-01-01', study_id: 'tiny-study' },
    as_of: LAST,
    tables: rawOf(freshIndex()).map((t) => ({ id: t.id, records: records(parseTable(read(`snapshots/${LAST}/1_raw/${t.file}`))) })),
    event_log: { records: records(parseTable(read('events.csv'))).filter(keep) },
  };
}
const byId = (events) => [...events].sort((a, b) => (a.id < b.id ? -1 : 1));

test('the last snapshot is read into a valid study, from its raw tables only', async () => {
  const asked = [];
  const again = await readPortfolioStudy(freshIndex(), async (path, options) => {
    asked.push([path, options]);
    return read(path);
  });
  assert.deepEqual(asked, rawOf(freshIndex()).map((t) => [`snapshots/${LAST}/1_raw/${t.file}`, { bytes: t.bytes }]));
  assert.deepEqual(again, study, 'the same files give the same study');
  assert.deepEqual(validateStudy(study), []);
  const { title, seed, startDate, endDay, source, sourceInfo } = study.meta;
  assert.deepEqual({ title, seed, startDate, endDay }, { title: 'Tiny study', seed: 0, startDate: '2024-01-01', endDay: 69 });
  assert.match(source, /^study\.portfolio study tiny-study, snapshot of 2024-03-10\. Simulated with sim\.data/);
  assert.equal(sourceInfo.name, 'study.portfolio');
  assert.equal(sourceInfo.seed, null);
  assert.equal(sourceInfo.droppedRowsTotal + sourceInfo.droppedEventsTotal, 0);
  assert.deepEqual(study.snapshots, [45, 69]);
  assert.deepEqual(study.sites.map((s) => [s.id, s.openDay]), [['0X001', 2], ['0X002', 12]]);
  assert.deepEqual(study.participants.map((p) => [p.id, p.site, p.outcome, p.arm]), [
    ['S0001', '0X002', 'withdrew', 'Blinded'],
    ['S0002', '0X001', 'ongoing', 'Blinded'],
    ['S0003', '0X002', 'screen-failed', null],
    ['S0004', '0X002', 'ongoing', 'Blinded'],
  ]);
  assert.equal(Object.keys(study.tables).length, 25);
});

test('options pick an earlier snapshot and the title', async () => {
  const early = await readPortfolioStudy(freshIndex(), read, { date: '2024-02-15', title: 'Early' });
  assert.deepEqual(validateStudy(early), []);
  assert.equal(early.meta.title, 'Early');
  assert.equal(early.meta.endDay, 45);
  assert.deepEqual(early.snapshots, [45]);
});

test('the study is the one sim.data\'s event log gives, but for what was not entered yet', () => {
  const logged = fromDatasimPrebuilt(prebuilt());
  assert.deepEqual(study.sites, logged.sites);
  assert.deepEqual(study.tables, logged.tables);
  const mine = new Set(study.events.map((e) => e.id));
  assert.deepEqual(byId(study.events), byId(logged.events.filter((e) => mine.has(e.id))));
  const written = new Set(Object.values(study.tables).flatMap((t) => t.rows.map((r) => r[t.columns.indexOf('event_id')])));
  const missing = logged.events.filter((e) => !mine.has(e.id));
  assert.ok(missing.length > 0 && missing.every((e) => !written.has(e.id)), 'an event left out wrote no row');
  // S0002 died on 2024-03-06, and no row says so by 2024-03-10
  assert.deepEqual(missing.filter((e) => e.type === 'death').map((e) => e.participant), ['S0002']);
  assert.deepEqual(
    logged.participants.map((p) => (p.id === 'S0002' ? { ...p, outcome: 'ongoing', endDay: null } : p)),
    study.participants,
  );
  const entered = fromDatasimPrebuilt(prebuilt((e) => mine.has(e.event_id)));
  assert.deepEqual(study.participants, entered.participants);
});

// Rows made by hand in sim.data's shape, all entered days after they happened: how S0004's study ends in
// a death, and one row for each other table that the tiny study leaves empty or has not got.
const ENDING = {
  Raw_SDRGCOMP: 'tiny-study,S0004,N,2024-03-05,2024-03-08T00:00:00Z,2024-03-05,study/site:2/participant:4/treatment_end:1,2024-03-08',
  Raw_STUDCOMP: 'tiny-study,N,Death,2024-03-08T00:00:00Z,S0004,0X002,2024-03-05,study/site:2/participant:4/study_end:1,2024-03-08',
  Raw_Death: 'tiny-study,S0004,2024-03-05,Adverse Event,study/site:2/participant:4/study_end:1/death:1,2024-03-08',
  Raw_AE: 'tiny-study,S0004,Y,Pneumonia,Infections and infestations,5,N,Y,Fatal,Yes,Yes,2024-03-08T00:00:00Z,Y,2024-03-05,2024-03-05,lung infection,study/site:2/participant:4/study_end:1/death:1/ae:fatal,2024-03-08',
};
const OTHERS = {
  Raw_ConMeds: 'tiny-study,S0004,ACETAMINOPHEN,Fatigue,2024-02-01,2024-02-02,study/site:2/participant:4/ae:1/conmed:1,2024-02-06',
  Raw_AntiCancer: 'tiny-study,S0004,RADIOTHERAPY,2024-03-02,study/site:2/participant:4/anticancer:1,2024-03-08',
  Raw_Consents: 'tiny-study,S0001,2024-02-05,WITHDRAWAL OF CONSENT,MAIN STUDY CONSENT,study/site:2/participant:1/study_end:1/consent:1,2024-02-09',
  Raw_EG: 'studyid,subjid,visnam,eg_dt,egtstnam,egresn,egresu,event_id,entered_dt\n' +
    'tiny-study,S0004,VISIT 1,2024-01-25,"QTcF Interval, Aggregate",408,msec,study/site:2/participant:4/visit:2/ecg:1,2024-01-29',
  Raw_QS: 'studyid,subjid,visnam,qs_dt,qststnam,qsresn,event_id,entered_dt\n' +
    'tiny-study,S0004,VISIT 1,2024-01-25,Pain at rest/moving,26,study/site:2/participant:4/visit:2/score:Pain at rest/moving,2024-01-29',
};
const withRows = (added) => readChanged(Object.fromEntries(Object.entries(added).map(([id, row]) => {
  const file = rawOf(freshIndex()).find((t) => t.id === id)?.file;
  return [id, `${file ? read(`snapshots/${LAST}/1_raw/${file}`) : ''}${row}\n`];
})));

test('each table gives its events their own day, workflow and parent', async () => {
  const got = await withRows({ ...ENDING, ...OTHERS });
  assert.deepEqual(validateStudy(got), []);
  assert.equal(got.meta.sourceInfo.droppedRowsTotal + got.meta.sourceInfo.parentsMissing, 0);
  const four = 'study/site:2/participant:4';
  const events = new Map(got.events.map((e) => [e.id, e]));
  for (const [id, parent, type, workflow, day] of [
    [`${four}/treatment_end:1`, four, 'treatment_end', 'treatment_end', 64],
    [`${four}/study_end:1`, four, 'study_end', 'study_end', 64],
    [`${four}/study_end:1/death:1`, `${four}/study_end:1`, 'death', 'death', 64],
    [`${four}/study_end:1/death:1/ae:fatal`, `${four}/study_end:1/death:1`, 'ae', 'raw_ae', 64],
    [`${four}/ae:1/conmed:1`, `${four}/ae:1`, 'conmed', 'conmed', 31],
    [`${four}/anticancer:1`, four, 'anticancer', 'raw_anticancer', 61],
    ['study/site:2/participant:1/study_end:1/consent:1', 'study/site:2/participant:1/study_end:1', 'consent', 'raw_consents', 35],
    [`${four}/visit:2/ecg:1`, `${four}/visit:2`, 'ecg', 'raw_eg', 24],
    [`${four}/visit:2/score:Pain at rest/moving`, `${four}/visit:2`, 'score', 'raw_qs', 24],
  ]) {
    assert.deepEqual(events.get(id), { id, parent, type, workflow, day, participant: id.includes(four) ? 'S0004' : 'S0001', site: '0X002' });
  }
  const { outcome, endDay } = got.participants.find((p) => p.id === 'S0004');
  assert.deepEqual([outcome, endDay], ['died', 64]);
});

test('each event comes after its parent in the list, a fatal adverse event after its death too', async () => {
  const ended = await withRows(ENDING);
  for (const { events } of [study, ended]) {
    const seen = new Set([null]);
    for (const e of events) {
      assert.ok(seen.has(e.parent), e.id);
      seen.add(e.id);
    }
  }
  const lastDay = eventsForParticipant(ended, 'S0004').filter((e) => e.day === 64);
  assert.deepEqual(lastDay.map((e) => e.type), ['treatment_end', 'study_end', 'death', 'ae']);
});

test('a row under a death that is not entered yet gives no death away', async () => {
  const text = read(`snapshots/${LAST}/1_raw/Raw_AE.csv`);
  const id = 'study/site:1/participant:2/study_end:1/death:1/ae:fatal';
  const changed = await readChanged({ Raw_AE: text.replace('study/site:1/participant:2/ae:3', id) });
  assert.deepEqual(validateStudy(changed), []);
  assert.equal(changed.participants.find((p) => p.id === 'S0002').outcome, 'ongoing');
  assert.equal(changed.events.some((e) => e.type === 'death'), false);
  const ae = changed.events.find((e) => e.id === id);
  assert.deepEqual([ae.workflow, ae.parent], ['raw_ae', 'study/site:1/participant:2']);
});

for (const id of VIEW_IDS) {
  test(`the ${id} view draws the study on every day`, () => {
    const doc = createFakeDocument();
    const make = doc.createElement.bind(doc);
    const gradient = { addColorStop() {} };
    const base = { measureText: (t) => ({ width: String(t).length * 8 }), createLinearGradient: () => gradient, createRadialGradient: () => gradient };
    doc.createElement = (tag) => {
      const el = make(tag);
      if (tag === 'canvas') el.getContext = () => new Proxy({ ...base }, { get: (t, p) => (p in t ? t[p] : () => {}) });
      return el;
    };
    doc.defaultView = { devicePixelRatio: 1, performance: { now: () => 0 }, requestAnimationFrame: () => 1, cancelAnimationFrame: () => {} };
    const el = doc.createElement('div');
    const handle = mountView(el, study, { view: id, reducedMotion: true });
    for (let day = 0; day <= study.meta.endDay; day += 1) handle.setDay(day);
    handle.follow('S0002');
    handle.destroy();
    assert.equal(el.childNodes.length, 0);
  });
}

test('fields the adapter does not know are passed over, and text stays text', async () => {
  const index = freshIndex();
  index.extra = 1;
  index.name = '<img src=x>';
  index.snapshots[1].extra = {};
  index.snapshots[1].folders.unshift({ path: '9_new', tables: 'none' });
  index.snapshots[1].folders[1].extra = null;
  rawOf({ snapshots: [{ folders: [index.snapshots[1].folders[1]] }] })[0].extra = [];
  const got = await readPortfolioStudy(index, read);
  assert.equal(got.meta.title, '<img src=x>');
  assert.deepEqual(got.events, study.events);
  const site = read(`snapshots/${LAST}/1_raw/Raw_SITE.csv`);
  const odd = await readChanged({ Raw_SITE: site.replace('pi_first_name', '__proto__').replace('Joanne', '"<b>""J"", é</b>"') });
  const { columns, rows } = odd.tables.Raw_SITE;
  assert.equal(rows[0][columns.indexOf('__proto__')], '<b>"J", é</b>');
});

test('an index that cannot be read is refused in a plain sentence, before any file is asked for', async () => {
  const refused = async (change, message, options) => {
    const index = freshIndex();
    const never = () => assert.fail('no file is asked for');
    await assert.rejects(readPortfolioStudy(change(index) ?? index, never, options), { name: 'Error', message });
  };
  await refused((i) => { i.format = 'study.portfolio/index/2'; }, 'This study\'s index has the format "study.portfolio/index/2"; only study.portfolio/index/1 can be read.');
  await refused((i) => { i.format = 'x'.repeat(200); }, new RegExp(`"x{80}\\.\\.\\."`));
  await refused(() => [], /has the format "\[\]"/);
  await refused((i) => { delete i.snapshots; }, /must list its snapshots by date/);
  await refused((i) => { i.snapshots.reverse(); }, /oldest first/);
  await refused((i) => { i.snapshots[0].date = '2024-02-30'; }, /must list its snapshots by date/);
  await refused(() => {}, 'This study has no snapshot dated "2024-03-01". Its snapshots run from 2024-02-15 to 2024-03-10.', { date: '2024-03-01' });
  await refused((i) => { i.snapshots[1].folders[0].path = '3_adam'; }, 'The snapshot of 2024-03-10 has no raw tables (folder 1_raw), and a study is drawn day by day from those.');
  await refused((i) => { i.snapshots[1].folders[0].tables = []; }, /has no raw tables/);
  await refused((i) => { i.snapshots[1].folders.unshift({ path: '1_raw', tables: [] }); }, 'The snapshot of 2024-03-10 lists the folder 1_raw more than once.');
  await refused((i) => { i.snapshots[1].folders[0].tables = rawOf(i).filter((t) => t.id !== 'Raw_SUBJ'); }, /has no table Raw_SUBJ/);
  for (const bad of [
    { file: '../../Raw_AE.csv' }, { id: '../x', file: '../x.csv' }, { id: 'A'.repeat(65), file: `${'A'.repeat(65)}.csv` }, { id: 'Raw_LB', file: 'Raw_LB.csv' },
    { rows: -1 }, { rows: '3' }, { bytes: 1.5 }, { columns: 'a' }, { sha256: 'abc' },
  ]) {
    await refused((i) => { Object.assign(rawOf(i)[0], bad); }, /^The index's entry for the raw table ".*" is not usable/);
  }
  await refused((i) => { rawOf(i)[0] = null; }, /raw table "null" is not usable/);
  for (const [columns, message] of [
    [Array.from({ length: 1001 }, (_, i) => `c${i}`), 'The raw table Raw_AE has 1001 columns, and at most 1000 can be read.'],
    [['a', ''], 'The index\'s entry for the raw table Raw_AE lists the column "", and a column\'s name must be a text that is not empty.'],
    [['a', null], /lists the column "null", and/],
    [['studyid', 'entered_dt'], 'The raw table Raw_AE has no column event_id; only raw tables made by sim.data can be drawn.'],
    [['studyid', 'event_id'], 'The raw table Raw_AE has no column entered_dt; only raw tables made by sim.data can be drawn.'],
    [['a', ['x'.repeat(200)]], /lists the column "\[\\"x{78}\.\.\.", and/],
  ]) {
    await refused((i) => { rawOf(i).find((t) => t.id === 'Raw_AE').columns = columns; }, message);
  }
  const more = (n, bytes) => (i) => {
    const [first] = rawOf(i);
    for (let k = rawOf(i).length; k < n; k += 1) rawOf(i).push({ ...first, id: `Raw_${k}`, file: `Raw_${k}.csv`, bytes });
  };
  await refused(more(501, 1), 'The snapshot of 2024-03-10 lists 501 raw tables, and at most 500 can be read.');
  await refused(more(26, 64 * 1024 ** 2 + 1), 'The raw table Raw_25 is over 64 MiB, the most that can be read.');
  const inAll = (bytes) => (i) => {
    more(27, 64 * 1024 ** 2)(i);
    rawOf(i).at(-1).bytes -= rawOf(i).reduce((sum, t) => sum + t.bytes, 0) - bytes;
  };
  await refused(inAll(128 * 1024 ** 2 + 1), 'The raw tables of 2024-03-10 are over 128 MiB in all, the most that can be read.');
  const index = freshIndex();
  inAll(128 * 1024 ** 2)(index);
  const asksFor = new Error('a file was asked for');
  await assert.rejects(readPortfolioStudy(index, () => Promise.reject(asksFor)), asksFor, 'tables at the limit are read');
});

/** Read an index whose raw tables hold only the rows and columns given here, as [id, rows, how many columns]. */
function readSized(sizes, readTable) {
  const index = freshIndex();
  for (const t of rawOf(index)) t.rows = 0;
  for (const [id, rows, width] of sizes) {
    const columns = ['event_id', 'entered_dt', ...Array.from({ length: width - 2 }, (_, i) => `c${i}`)];
    const entry = rawOf(index).find((t) => t.id === id);
    if (entry) Object.assign(entry, { rows, columns });
    else rawOf(index).push({ ...rawOf(index)[0], id, file: `${id}.csv`, rows, columns });
  }
  return readPortfolioStudy(index, readTable);
}
const neverAsked = () => assert.fail('no file is asked for');
const asksFor = new Error('a file was asked for');
const stopWhenAsked = () => Promise.reject(asksFor);

test('a table with more than 5,000,000 values is refused before any file is asked for', async () => {
  const message = (n) => ({ name: 'Error', message: `The raw table Raw_AE has ${n} values (rows times columns), and at most 5000000 can be read.` });
  await assert.rejects(readSized([['Raw_AE', 500001, 10]], neverAsked), message(5000010));
  await assert.rejects(readSized([['Raw_AE', 5001, 1000]], neverAsked), message(5001000));
  await assert.rejects(readSized([['Raw_AE', 500000, 10]], stopWhenAsked), asksFor, 'one at the limit is read');
});

test('raw tables with more than 750,000 rows in all are refused before any file is asked for', async () => {
  // 10,000,000 values as well, so one row more is over both limits, and the rows are named
  const two = [['Raw_AE', 250000, 20], ['Raw_LB', 500000, 10]];
  await assert.rejects(readSized([...two, ['Raw_X', 1, 2]], neverAsked), {
    name: 'Error',
    message: 'The raw tables of 2024-03-10 have 750001 rows in all, and at most 750000 can be read.',
  });
  await assert.rejects(readSized(two, stopWhenAsked), asksFor, 'tables at the limit are read');
});

test('raw tables with more than 10,000,000 values in all are refused before any file is asked for', async () => {
  const two = [['Raw_AE', 5000, 1000], ['Raw_LB', 4999, 1000]];
  await assert.rejects(readSized([...two, ['Raw_X', 501, 2]], neverAsked), {
    name: 'Error',
    message: 'The raw tables of 2024-03-10 have 10000002 values (rows times columns) in all, and at most 10000000 can be read.',
  });
  await assert.rejects(readSized([...two, ['Raw_X', 500, 2]], stopWhenAsked), asksFor, 'tables at the limit are read');
});

test('a file that is not the one the index lists is refused in a sentence that names it', async () => {
  const path = `snapshots/${LAST}/1_raw/Raw_AE.csv`;
  const text = read(path);
  const refused = (message, change, given = text) => {
    const index = freshIndex();
    const entry = rawOf(index).find((t) => t.id === 'Raw_AE');
    Object.assign(entry, change);
    return assert.rejects(readPortfolioStudy(index, (p) => (p === path ? given : read(p))), { name: 'Error', message: `${path} ${message}.` });
  };
  const signed = (given) => ({ bytes: Buffer.byteLength(given), sha256: hashOf(given) });
  const size = Buffer.byteLength(text);
  await refused(`has ${size + 1} bytes, but the index says ${size}`, {}, `${text}\n`);
  await refused('does not match its sha256 in the index', {}, text.replace('Insomnia', 'Insomnib'));
  await refused('has 3 rows, but the index says 4', { rows: 4 });
  await refused('could not be read: it has more than the 2 rows the index lists', { rows: 2 });
  await refused('could not be read: its columns are not the ones the index lists', { columns: ['event_id', 'entered_dt'] });
  await refused('could not be read: its columns are not the ones the index lists', { columns: parseTable(text).columns.reverse() });
  await refused('was not given as text', {}, new Uint8Array(size));
  const cut = text.slice(0, -1);
  await refused('could not be read: it does not end with a whole line', signed(cut), cut);
  const lost = new Error('the server answered 404');
  await assert.rejects(readPortfolioStudy(freshIndex(), () => Promise.reject(lost)), lost, 'the caller\'s own error is passed on');
});

test('an event id of more than 16 parts is refused before its path is walked', async () => {
  const table = (id) => ({ Raw_X: `event_id,entered_dt\n${id},2024-01-02\n` });
  const steps = (n) => `study${'/step:1'.repeat(n)}`;
  // 400,000 parts would take many minutes if they were walked
  for (const n of [16, 400000]) {
    await assert.rejects(readChanged(table(steps(n))), {
      name: 'Error',
      message: `snapshots/${LAST}/1_raw/Raw_X.csv has the event id "${steps(n).slice(0, 80)}...", and one of more than 16 parts cannot be read.`,
    });
  }
  const deepest = await readChanged(table(steps(15)));
  assert.ok(deepest.events.some((e) => e.id === steps(15)), 'one of 16 parts is read');
});

test('a study with no usable start date is refused', async () => {
  const text = read(`snapshots/${LAST}/1_raw/Raw_STUDY.csv`);
  const header = text.slice(0, text.indexOf('\n') + 1);
  for (const changed of [header, text.replace('study,2024-01-01\n', 'study,\n'), text.replace('study,2024-01-01\n', 'study,2025-01-01\n')]) {
    assert.notEqual(changed, text);
    await assert.rejects(readChanged({ Raw_STUDY: changed }), /has no start date: the first row of Raw_STUDY/);
  }
});

test('parseTable reads what study.portfolio writes', () => {
  assert.deepEqual(parseTable('a,"b ""x"", y",c\n1,,""\n"l1\nl2, ""q""\r",é✓,NA\n'), {
    columns: ['a', 'b "x", y', 'c'],
    rows: [['1', null, ''], ['l1\nl2, "q"\r', 'é✓', 'NA']],
  });
  assert.deepEqual(parseTable('a\n\n""\n'), { columns: ['a'], rows: [[null], ['']] });
  assert.deepEqual(parseTable('a,b\n'), { columns: ['a', 'b'], rows: [] });
});

test('parseTable refuses anything else', () => {
  for (const [text, message] of [
    ['', /whole line/],
    ['a,b', /whole line/],
    ['a,b\n1,2', /whole line/],
    ['a,b\n1,', /whole line/],
    ['a,b\r\n1,2\r\n', /^the header is not plain CSV/],
    ['a,b\n1,2\n1\n', /^row 2 does not have one value for each of the 2 columns$/],
    ['a\n1,2\n', /^row 1 does not have one value for each of the 1 columns$/],
    ['a\nx"y\n', /^row 1 is not plain CSV/],
    ['a\n"x"y\n', /^row 1 is not plain CSV/],
    ['a\n"x\n', /^row 1 is not plain CSV/],
    ['a,a\n', /same name/],
    ['a,\n', /has no name/],
    ['a,""\n', /has no name/],
  ]) {
    assert.throws(() => parseTable(text), { message }, JSON.stringify(text));
  }
});

test('parseTable stops at the first column or value too many', () => {
  const tooMany = /^(its columns are not the ones the index lists|row 1 does not have one value for each of the 2 columns)$/;
  // the quote out of place is never reached
  for (const text of ['a,b,c,x"y\n', 'a,c,x"y\n', 'a,b\n1,2,3,x"y\n']) {
    assert.throws(() => parseTable(text, ['a', 'b']), { message: tooMany }, text);
  }
  assert.throws(() => parseTable('a\nx"y\n', ['a', 'b']), { message: tooMany });
  assert.deepEqual(parseTable('a,"b"\n1,2\n', ['a', 'b']), { columns: ['a', 'b'], rows: [['1', '2']] });
});

test('parseTable stops at the first row too many', () => {
  // the quote out of place is never reached
  for (const text of ['a,b\n1,2\n3,4\n5,x"y\n', 'a,b\n1,2\n3,4\nx"y\n', 'a,b\n1,2\n3,4\n5,6\nx"y\n']) {
    assert.throws(() => parseTable(text, ['a', 'b'], 2), { message: 'it has more than the 2 rows the index lists' }, text);
  }
  assert.throws(() => parseTable('a\n1\n', ['a'], 0), { message: 'it has more than the 0 rows the index lists' });
  assert.deepEqual(parseTable('a\n1\n', ['a'], 1).rows, [['1']]);
  assert.deepEqual(parseTable('a\n1\n', ['a'], 2).rows, [['1']], 'too few rows are the caller\'s to refuse');
});

test('sha256 gives the checksums Node gives', () => {
  for (const n of [0, 1, 3, 55, 56, 57, 63, 64, 65, 119, 120, 1000, 100003]) {
    const bytes = Uint8Array.from({ length: n }, (_, i) => (i * 31 + n) & 255);
    assert.equal(sha256(bytes), createHash('sha256').update(bytes).digest('hex'), `${n} bytes`);
  }
});
